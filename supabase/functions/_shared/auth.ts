// Credential resolution for every trust level in the API contract: organiser PIN, library
// session, tournament admin device, event host, player, and viewer.
//
// Rules: a credential that is sent but not valid is rejected with 401 and a code naming
// the credential, so the client can discard it; it is never silently downgraded to a
// weaker role. Tokens are compared only as SHA-256 hashes.
import { resolveOrganiserPin } from './organiser-pin.ts';
import type { SupabaseClient } from './client.ts';
import { constantTimeEqual, hashCapability } from './capabilities.ts';
import { HttpError, noteActorRole } from './errors.ts';
import { assertAttemptsLeft, recordFailedAttempt } from './rate-limit.ts';

export type TournamentStatus = 'setup' | 'active' | 'completed';

export interface TournamentRow {
  id: string;
  status: TournamentStatus;
  host_token_hash?: string | null;
}

export interface PlayerRow {
  id: string;
  game_night_id: string;
  profile_id: string;
  removed_at: string | null;
  [column: string]: unknown;
}

export type ViewerRole = 'admin' | 'player' | 'viewer';

export interface Viewer {
  role: ViewerRole;
  isAdmin: boolean;
  participantId: string | null;
  player: PlayerRow | null;
}

const TOKEN = /^[a-f0-9]{64}$/i;

function invalid(code: string, message: string): HttpError {
  return new HttpError(401, code, message);
}

/** The admin token from `Authorization: Bearer`, or null when the header is absent. */
export function readAdminToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!TOKEN.test(token)) {
    throw invalid('INVALID_ADMIN_TOKEN', 'This device is no longer an admin of the tournament.');
  }
  return token.toLowerCase();
}

/** The player token from `X-Player-Token`, or null when the header is absent. */
export function readPlayerToken(request: Request): string | null {
  const header = request.headers.get('x-player-token');
  if (header === null) return null;
  const token = header.trim();
  if (!TOKEN.test(token)) {
    throw invalid('INVALID_PLAYER_TOKEN', 'This device is no longer checked in as a player.');
  }
  return token.toLowerCase();
}

/** The library session token from `X-Library-Token`, or null when the header is absent. */
export function readLibraryToken(request: Request): string | null {
  const header = request.headers.get('x-library-token');
  if (header === null) return null;
  const token = header.trim();
  if (!TOKEN.test(token)) {
    throw invalid('INVALID_LIBRARY_TOKEN', 'The library session has ended. Enter the PIN again.');
  }
  return token.toLowerCase();
}

/**
 * True when the request carries a valid admin token for this tournament: a registered
 * admin device, or the host token of a tournament created before admin devices existed.
 * False when no admin token is sent. Throws 401 for a token that is not valid.
 */
export async function resolveAdmin(
  client: SupabaseClient,
  request: Request,
  night: TournamentRow,
): Promise<boolean> {
  const token = readAdminToken(request);
  if (!token) return false;
  const tokenHash = await hashCapability(token);
  const { data, error } = await client
    .from('admin_devices')
    .select('token_hash')
    .eq('game_night_id', night.id)
    .eq('token_hash', tokenHash)
    .maybeSingle();
  if (error) throw error;
  if (data) return true;

  let legacyHash = night.host_token_hash;
  if (legacyHash === undefined) {
    const { data: row, error: legacyError } = await client
      .from('game_nights')
      .select('host_token_hash')
      .eq('id', night.id)
      .maybeSingle();
    if (legacyError) throw legacyError;
    legacyHash = row?.host_token_hash ?? null;
  }
  if (legacyHash && constantTimeEqual(tokenHash, legacyHash)) return true;
  throw invalid('INVALID_ADMIN_TOKEN', 'This device is no longer an admin of the tournament.');
}

/**
 * The player this device is checked in as, or null when no player token is sent.
 * Throws 401 when the token is unknown (released, moved, undone) or the player was removed.
 */
export async function resolvePlayer(
  client: SupabaseClient,
  request: Request,
  night: TournamentRow,
): Promise<PlayerRow | null> {
  const token = readPlayerToken(request);
  if (!token) return null;
  const tokenHash = await hashCapability(token);
  const { data, error } = await client
    .from('participants')
    .select('*')
    .eq('game_night_id', night.id)
    .eq('player_token_hash', tokenHash)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw invalid('INVALID_PLAYER_TOKEN', 'This device is no longer checked in as a player.');
  }
  if (data.removed_at) {
    throw invalid('PLAYER_REMOVED', 'The admin removed this player from the tournament.');
  }
  return data as PlayerRow;
}

/** Resolves the caller's role in a tournament. Admin and player headers may be sent together. */
export async function resolveViewer(
  client: SupabaseClient,
  request: Request,
  night: TournamentRow,
): Promise<Viewer> {
  const [isAdmin, player] = await Promise.all([
    resolveAdmin(client, request, night),
    resolvePlayer(client, request, night),
  ]);
  const role: ViewerRole = isAdmin ? 'admin' : player ? 'player' : 'viewer';
  noteActorRole(request, role);
  return { role, isAdmin, participantId: player?.id ?? null, player };
}

/** Requires a valid admin token; also refuses completed tournaments unless allowed. */
export async function requireAdmin(
  client: SupabaseClient,
  request: Request,
  night: TournamentRow,
  options: { allowCompleted?: boolean } = {},
): Promise<Viewer> {
  const viewer = await resolveViewer(client, request, night);
  if (!viewer.isAdmin) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Only the tournament admin can do this.');
  }
  if (night.status === 'completed' && !options.allowCompleted) {
    throw new HttpError(409, 'NIGHT_COMPLETED', 'This tournament has already ended.');
  }
  return viewer;
}

/** Requires a valid player token. */
export async function requirePlayer(
  client: SupabaseClient,
  request: Request,
  night: TournamentRow,
): Promise<Viewer & { player: PlayerRow; participantId: string }> {
  const viewer = await resolveViewer(client, request, night);
  if (!viewer.player || !viewer.participantId) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Check in as a player first.');
  }
  return viewer as Viewer & { player: PlayerRow; participantId: string };
}

export type EventActorRole = 'host' | 'player' | 'viewer';

export interface EventHostFields {
  host_participant_id: string | null;
  status: string;
}

/**
 * The caller's role in one event. The admin hosts every event not handed to a player;
 * while a player hosts, the admin is only a player or viewer of that event. A host role
 * ends with the event. `playerIds` are the event's current players.
 */
export function resolveEventActor(
  viewer: Pick<Viewer, 'isAdmin' | 'participantId'>,
  event: EventHostFields,
  playerIds: readonly string[],
): EventActorRole {
  const ended = event.status === 'finished' || event.status === 'cancelled';
  if (!ended) {
    if (event.host_participant_id === null && viewer.isAdmin) return 'host';
    if (event.host_participant_id !== null && viewer.participantId === event.host_participant_id) {
      return 'host';
    }
  }
  if (viewer.participantId && playerIds.includes(viewer.participantId)) return 'player';
  return 'viewer';
}

/** The organiser PIN from server configuration (ORGANISER_PIN), read each time it is checked. */
export function configuredOrganiserPin() {
  return resolveOrganiserPin(Deno.env.get('ORGANISER_PIN'));
}

/** Whether the organiser PIN is still the default, 1234. Never reveals the PIN itself. */
export function organiserPinIsDefault(): boolean {
  return configuredOrganiserPin()?.isDefault ?? false;
}

/**
 * Checks the organiser PIN from the request body against server configuration, with the
 * same attempt limit as the admin PIN. Throws 403 ORGANISER_PIN_REQUIRED when wrong.
 */
export async function requireOrganiserPin(
  client: SupabaseClient,
  request: Request,
  pin: unknown,
): Promise<void> {
  const configured = configuredOrganiserPin();
  if (!configured) {
    throw new HttpError(
      503,
      'ORGANISER_PIN_NOT_CONFIGURED',
      'The organiser PIN on the server must be 4 to 12 digits. See the README.',
    );
  }
  await assertAttemptsLeft(
    client,
    'organiserPin',
    request,
    null,
    'Too many wrong organiser PIN attempts. Try again in a few minutes.',
  );
  const candidate = typeof pin === 'string' ? pin.trim() : '';
  // Compare digests so the comparison takes the same time whatever the lengths.
  const matches = constantTimeEqual(
    await hashCapability(candidate),
    await hashCapability(configured.pin),
  );
  if (!matches) {
    await recordFailedAttempt(client, 'organiserPin', request, null);
    throw new HttpError(403, 'ORGANISER_PIN_REQUIRED', 'The organiser PIN is missing or wrong.');
  }
  noteActorRole(request, 'organiser');
}

export interface LibrarySession {
  scope: string;
  expiresAt: string;
}

/**
 * The library session for `X-Library-Token`, or null when absent. Throws 401 when the
 * session is unknown or expired. Uses `library_sessions`, created with the library
 * increment (migration 012); not called before that migration exists.
 */
export async function resolveLibrarySession(
  client: SupabaseClient,
  request: Request,
): Promise<LibrarySession | null> {
  const token = readLibraryToken(request);
  if (!token) return null;
  const { data, error } = await client
    .from('library_sessions')
    .select('scope, expires_at')
    .eq('token_hash', await hashCapability(token))
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw invalid('INVALID_LIBRARY_TOKEN', 'The library session has ended. Enter the PIN again.');
  }
  noteActorRole(request, 'library');
  return { scope: data.scope, expiresAt: data.expires_at };
}

/** Whether a library session may open the library of one event type. */
export function libraryScopeAllows(session: LibrarySession, typeKey: string): boolean {
  return session.scope === '*' || session.scope === typeKey;
}
