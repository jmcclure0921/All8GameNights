import { getSupabaseConfig } from './config';
import type { ApiError } from './api-types';
import { credentials, getDeviceId } from './device';
import { serverClock } from './server-clock';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export type RejectedCredential = 'admin' | 'player' | 'library';

/** Thrown when the server refused a credential this device held; it has been discarded. */
export class CredentialRejectedError extends ApiRequestError {
  constructor(
    message: string,
    code: string,
    readonly credential: RejectedCredential,
    readonly tournamentCode: string | null,
  ) {
    super(message, code, 401);
    this.name = 'CredentialRejectedError';
  }
}

const REJECTION_CODES: Record<string, RejectedCredential> = {
  INVALID_ADMIN_TOKEN: 'admin',
  INVALID_PLAYER_TOKEN: 'player',
  PLAYER_REMOVED: 'player',
  INVALID_LIBRARY_TOKEN: 'library',
};

const EXPLANATIONS: Record<RejectedCredential, string> = {
  admin:
    'This device no longer has admin control of the tournament. Enter the admin PIN to get it back.',
  player:
    'This device is no longer checked in as a player (it may have been released, moved to another phone, or removed). You can check in again or keep watching.',
  library: 'The library session has ended. Enter the PIN again to continue.',
};

type RejectionListener = (event: CredentialRejectedError) => void;
const listeners = new Set<RejectionListener>();

/** Subscribes to discarded credentials so screens can explain and fall back. */
export function onCredentialRejected(listener: RejectionListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  /** The tournament's join code: attaches this device's stored admin and player tokens. */
  tournamentCode?: string;
  /** An explicit admin token; overrides the stored one. `null` sends none. */
  adminToken?: string | null;
  /** An explicit player token; overrides the stored one. `null` sends none. */
  playerToken?: string | null;
  /** Attach the stored library session token. */
  library?: boolean;
  /**
   * The request may be sent again if the server was cut off before answering (the Edge
   * Functions retire workers at their time limits, failing requests still in flight). Reads
   * always may; a write only when repeating it is harmless, e.g. it carries an idempotency key.
   */
  retryWhenCut?: boolean;
}

const CUT_OFF_RETRIES = 2;
const CUT_OFF_DELAY_MS = 300;

/**
 * No usable answer: the connection failed, or a server error came back without the
 * functions' own `{ error }` body (no body, or the serving layer's `{ code, message }` when
 * the worker had retired before or while handling the request).
 */
class CutOff extends Error {}

function fromServingLayer(result: unknown) {
  return !result || typeof result !== 'object' || !('error' in result);
}

async function fetchJson(
  url: string,
  init: RequestInit,
): Promise<{ response: Response; result: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new CutOff('The connection failed.');
  }
  const text = await response.text().catch(() => '');
  let result: unknown;
  try {
    result = JSON.parse(text) as unknown;
  } catch {
    result = undefined;
  }
  if (result !== undefined) {
    if (response.status >= 500 && fromServingLayer(result)) {
      throw new CutOff('The server stopped before answering.');
    }
    return { response, result };
  }
  {
    if (response.status >= 500) throw new CutOff('The server stopped before answering.');
    throw new ApiRequestError(
      'The server returned an unreadable response.',
      'INVALID_RESPONSE',
      response.status,
    );
  }
}

function discard(credential: RejectedCredential, tournamentCode: string | null) {
  if (credential === 'library') credentials.clearLibraryToken();
  else if (tournamentCode && credential === 'admin') credentials.clearAdminToken(tournamentCode);
  else if (tournamentCode && credential === 'player') credentials.clearPlayerToken(tournamentCode);
}

function readServerNow(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const record = result as { serverNow?: unknown; gameNight?: { serverNow?: unknown } };
  const value = record.serverNow ?? record.gameNight?.serverNow;
  return typeof value === 'string' ? value : null;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { url, publishableKey } = getSupabaseConfig();
  const headers = new Headers({
    apikey: publishableKey,
    'Content-Type': 'application/json',
    'X-Device-Id': getDeviceId(),
  });

  const code = options.tournamentCode ?? null;
  const adminToken =
    options.adminToken !== undefined
      ? options.adminToken
      : code
        ? credentials.getAdminToken(code)
        : null;
  const playerToken =
    options.playerToken !== undefined
      ? options.playerToken
      : code
        ? credentials.getPlayerToken(code)
        : null;
  if (adminToken) headers.set('Authorization', `Bearer ${adminToken}`);
  if (playerToken) headers.set('X-Player-Token', playerToken);
  if (options.library) {
    const libraryToken = credentials.getLibraryToken();
    if (libraryToken) headers.set('X-Library-Token', libraryToken);
  }

  const method = options.method ?? 'GET';
  const retries = method === 'GET' || options.retryWhenCut ? CUT_OFF_RETRIES : 0;
  let sentAt = Date.now();
  let answer: { response: Response; result: unknown } | null = null;
  for (let attempt = 0; answer === null; attempt += 1) {
    sentAt = Date.now();
    try {
      answer = await fetchJson(`${url}/functions/v1/${path}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (cause) {
      if (!(cause instanceof CutOff)) throw cause;
      if (attempt >= retries) {
        throw new ApiRequestError(
          'Could not reach the server. Check the Wi-Fi and try again.',
          'NETWORK_ERROR',
          0,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, CUT_OFF_DELAY_MS * (attempt + 1)));
    }
  }
  const receivedAt = Date.now();
  const { response, result } = answer;

  const serverNow = readServerNow(result);
  if (serverNow) serverClock.update({ serverNow, sentAt, receivedAt });

  if (!response.ok) {
    const apiError = result as ApiError;
    const errorCode = apiError.error?.code ?? 'REQUEST_FAILED';
    const rejected = response.status === 401 ? REJECTION_CODES[errorCode] : undefined;
    if (rejected) {
      discard(rejected, code);
      const error = new CredentialRejectedError(EXPLANATIONS[rejected], errorCode, rejected, code);
      for (const listener of listeners) listener(error);
      throw error;
    }
    throw new ApiRequestError(
      apiError.error?.message ?? 'The request could not be completed.',
      errorCode,
      response.status,
    );
  }

  return result as T;
}
