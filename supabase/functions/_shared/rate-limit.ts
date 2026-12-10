// Rate limits counted per device (the X-Device-Id header) and per tournament, never per IP
// alone, so a whole party on one home network is not throttled as one client. The per-IP
// throttle on invalid join codes (check_join_code_failure_rate) is kept separately.
import { HttpError } from './errors.ts';

export interface RateRule {
  limit: number;
  windowSeconds: number;
}

export interface RatePolicy {
  device: RateRule;
  tournament?: RateRule;
}

/** Limits from the API contract. */
export const RATE_LIMITS = {
  profileSearch: {
    device: { limit: 30, windowSeconds: 300 },
    tournament: { limit: 1500, windowSeconds: 900 },
  },
  checkIn: {
    device: { limit: 6, windowSeconds: 300 },
    tournament: { limit: 150, windowSeconds: 900 },
  },
  adminPin: {
    device: { limit: 5, windowSeconds: 300 },
    tournament: { limit: 30, windowSeconds: 900 },
  },
  organiserPin: {
    device: { limit: 5, windowSeconds: 300 },
  },
  libraryPin: {
    device: { limit: 5, windowSeconds: 300 },
  },
} satisfies Record<string, RatePolicy>;

const DEVICE_ID = /^[A-Za-z0-9_-]{8,128}$/;

export function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

/**
 * The device key used for limits. A request without a well-formed device id falls back to
 * its IP address so that omitting the header never escapes the limit.
 */
export function deviceKey(request: Request): string {
  const deviceId = request.headers.get('x-device-id')?.trim() ?? '';
  return DEVICE_ID.test(deviceId) ? `device:${deviceId}` : `ip:${clientIp(request)}`;
}

/** Builds the bucket names checked for one request; exported for unit tests. */
export function rateBuckets(
  name: string,
  request: Request,
  gameNightId: string | null,
  policy: RatePolicy,
): Array<{ bucket: string; rule: RateRule }> {
  const scope = gameNightId ?? 'site';
  const buckets = [{ bucket: `${name}:${scope}:${deviceKey(request)}`, rule: policy.device }];
  if (policy.tournament && gameNightId) {
    buckets.push({ bucket: `${name}:${scope}:tournament`, rule: policy.tournament });
  }
  return buckets;
}

interface RpcClient {
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

const DEFAULT_MESSAGE = 'Too many attempts. Try again in a few minutes.';

async function checkBuckets(
  client: RpcClient,
  name: keyof typeof RATE_LIMITS,
  request: Request,
  gameNightId: string | null,
  peek: boolean,
): Promise<boolean> {
  const policy: RatePolicy = RATE_LIMITS[name];
  let allowed = true;
  for (const { bucket, rule } of rateBuckets(name, request, gameNightId, policy)) {
    const { data, error } = await client.rpc('check_rate_limit', {
      p_bucket: bucket,
      p_limit: rule.limit,
      p_window_seconds: rule.windowSeconds,
      p_peek: peek,
    });
    if (error) throw new Error(error.message);
    if (data !== true) allowed = false;
  }
  return allowed;
}

/** Counts one hit in every bucket of the policy and throws 429 if any is over its limit. */
export async function enforceRateLimit(
  client: RpcClient,
  name: keyof typeof RATE_LIMITS,
  request: Request,
  gameNightId: string | null,
  message = DEFAULT_MESSAGE,
): Promise<void> {
  if (!(await checkBuckets(client, name, request, gameNightId, false))) {
    throw new HttpError(429, 'RATE_LIMITED', message);
  }
}

/**
 * For secrets such as PINs, where only wrong attempts count: throws 429 if the limit has
 * already been reached, without counting this attempt.
 */
export async function assertAttemptsLeft(
  client: RpcClient,
  name: keyof typeof RATE_LIMITS,
  request: Request,
  gameNightId: string | null,
  message = DEFAULT_MESSAGE,
): Promise<void> {
  if (!(await checkBuckets(client, name, request, gameNightId, true))) {
    throw new HttpError(429, 'RATE_LIMITED', message);
  }
}

/** Counts one wrong attempt against every bucket of the policy. */
export async function recordFailedAttempt(
  client: RpcClient,
  name: keyof typeof RATE_LIMITS,
  request: Request,
  gameNightId: string | null,
): Promise<void> {
  await checkBuckets(client, name, request, gameNightId, false);
}
