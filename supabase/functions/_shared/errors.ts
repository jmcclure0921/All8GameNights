// Error type shared by every handler, and the rejected-action log (FR-086).
// The log records only when, which tournament, a route template, a stable error code, and
// the caller's role: never names, tokens, PINs, join codes, or request payloads.

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export type ActorRole =
  'organiser' | 'library' | 'admin' | 'host' | 'player' | 'viewer' | 'unknown';

interface RequestContext {
  gameNightId: string | null;
  actorRole: ActorRole;
}

const contexts = new WeakMap<Request, RequestContext>();

function contextFor(request: Request): RequestContext {
  let context = contexts.get(request);
  if (!context) {
    context = { gameNightId: null, actorRole: 'unknown' };
    contexts.set(request, context);
  }
  return context;
}

/** Records which tournament a request concerns, for the rejected-action log. */
export function noteTournament(request: Request, gameNightId: string) {
  contextFor(request).gameNightId = gameNightId;
}

/** Records the strongest role the caller proved, for the rejected-action log. */
export function noteActorRole(request: Request, role: ActorRole) {
  contextFor(request).actorRole = role;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Turns a request path into a template safe to store: the join code and any identifiers
 * are replaced, so the log never holds a code that would let someone open a tournament.
 */
export function routeTemplate(method: string, pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  const start = parts.findIndex((part) =>
    ['game-nights', 'leaderboard', 'profiles', 'library'].includes(part),
  );
  const relevant = start === -1 ? parts : parts.slice(start);
  const templated = relevant.map((part, index) => {
    if (relevant[0] === 'game-nights' && index === 1) return ':code';
    if (UUID.test(part)) return ':id';
    if (/^\d+$/.test(part) || part.length > 40) return ':value';
    return part.replace(/[^a-z0-9_-]/gi, '');
  });
  return `${method.toUpperCase()} /${templated.join('/')}`.slice(0, 200);
}

interface RpcClient {
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ error: { message: string } | null }>;
}

/** Writes one rejected-action row. Never throws: logging must not change the response. */
export async function logRejectedAction(
  client: RpcClient,
  request: Request,
  code: string,
): Promise<void> {
  try {
    const context = contextFor(request);
    const { error } = await client.rpc('log_rejected_action', {
      p_game_night_id: context.gameNightId,
      p_route: routeTemplate(request.method, new URL(request.url).pathname),
      p_code: code,
      p_actor_role: context.actorRole,
    });
    if (error) console.error('Could not record a rejected action', error.message);
  } catch (cause) {
    console.error('Could not record a rejected action', cause);
  }
}
