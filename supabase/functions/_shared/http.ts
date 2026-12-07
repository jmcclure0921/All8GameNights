import { HttpError } from './errors.ts';

export { HttpError };

const allowedHeaders = [
  'authorization',
  'apikey',
  'content-type',
  'x-idempotency-key',
  'x-device-id',
  'x-player-token',
  'x-library-token',
].join(', ');

/**
 * The app is reached by whatever LAN address the organiser's machine has, so by default
 * the request origin is reflected. No cookies are used: every credential travels in a
 * header that only the app's own origin can read from its storage. Setting ALLOWED_ORIGIN
 * to a comma-separated list restricts responses to those origins.
 */
export function corsHeaders(request?: Request): Record<string, string> {
  const configured = (Deno.env.get('ALLOWED_ORIGIN') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const requestOrigin = request?.headers.get('origin') ?? '';
  let allowOrigin: string;
  if (configured.length === 0 || configured.includes('*')) {
    allowOrigin = requestOrigin || '*';
  } else {
    allowOrigin = configured.includes(requestOrigin) ? requestOrigin : configured[0];
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': allowedHeaders,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
}

/** Sets the CORS headers for this request on a response built by a handler. */
export function withCors(response: Response, request: Request): Response {
  for (const [name, value] of Object.entries(corsHeaders(request))) {
    response.headers.set(name, value);
  }
  return response;
}

export function jsonResponse(body: unknown, status = 200, request?: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(request), 'Content-Type': 'application/json' },
  });
}

export function errorResponse(error: unknown, request?: Request): Response {
  if (error instanceof HttpError) {
    return jsonResponse(
      { error: { code: error.code, message: error.message, ...(error.details ?? {}) } },
      error.status,
      request,
    );
  }

  console.error('Unhandled function error', error);
  return jsonResponse(
    { error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } },
    500,
    request,
  );
}

export function optionsResponse(request?: Request): Response {
  return new Response('ok', { headers: corsHeaders(request) });
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A valid JSON request body is required.');
  }
}
