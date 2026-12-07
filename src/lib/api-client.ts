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

  const sentAt = Date.now();
  const response = await fetch(`${url}/functions/v1/${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const receivedAt = Date.now();

  const result: unknown = await response.json().catch(() => {
    throw new ApiRequestError(
      'The server returned an unreadable response.',
      'INVALID_RESPONSE',
      response.status,
    );
  });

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
