// Check-in by scanning one code: profile search, check-in by device token hash (retries
// return the same check-in), move-to-this-phone requests, and "Not me".
import { requirePlayer, resolveAdmin } from '../_shared/auth.ts';
import { noteActorRole } from '../_shared/errors.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { lockTournament, transaction } from '../_shared/db.ts';
import { joinRunningEvent } from '../_shared/events/engine.ts';
import { joinFormingDraft } from './teams.ts';
import { mapParticipant, participantFunction, resolveNight, throwMappedDbError } from './shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_HASH = /^[a-f0-9]{64}$/;

const CHECK_IN_ERRORS: Record<string, [number, string]> = {
  PROFILE_ALREADY_CHECKED_IN: [
    409,
    'That profile is already checked in on another device. If it is you, ask to move it to this phone.',
  ],
  PROFILE_REMOVED: [409, 'The admin removed this profile from the tournament.'],
  NIGHT_COMPLETED: [409, 'This tournament has ended, so check-in is closed.'],
  DEVICE_ALREADY_CHECKED_IN: [
    409,
    'This device is already checked in as another player in this tournament.',
  ],
  PROFILE_NOT_FOUND: [404, 'That profile could not be found.'],
  PARTICIPANT_NOT_FOUND: [404, 'That player is not checked in to this tournament.'],
  NIGHT_NOT_FOUND: [404, 'This tournament could not be found.'],
  ALREADY_PLAYED: [409, 'You have already played, so only the admin can change your check-in.'],
};

export function validateDisplayName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A name is required.');
  }
  const displayName = value.trim();
  if (displayName.length < 1 || displayName.length > 40) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Names must contain 1 to 40 characters.');
  }
  return displayName;
}

function readWho(body: { profileId?: unknown; displayName?: unknown }) {
  if (body.profileId !== undefined && body.profileId !== null) {
    if (typeof body.profileId !== 'string' || !UUID.test(body.profileId)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a valid profile.');
    }
    return { profileId: body.profileId, displayName: null };
  }
  return { profileId: null, displayName: validateDisplayName(body.displayName) };
}

function readTokenHash(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN_HASH.test(value)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A device token hash is required.');
  }
  return value;
}

/** GET /game-nights/{code}/profiles?q= */
export async function searchProfiles(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  noteActorRole(request, 'viewer');
  const query = (new URL(request.url).searchParams.get('q') ?? '').trim();
  if (query.length < 2 || query.length > 40) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Type at least two letters to search.');
  }
  await enforceRateLimit(
    client,
    'profileSearch',
    request,
    night.id,
    'Too many searches. Wait a moment.',
  );
  const { data, error } = await client.rpc('search_profiles', {
    p_game_night_id: night.id,
    p_query: query,
  });
  if (error) throw error;
  return jsonResponse({
    profiles: (data ?? []).map((row: Record<string, unknown>) => ({
      id: row.id,
      displayName: row.display_name,
      tournamentsAttended: row.tournaments_attended,
      wins: row.wins,
      status: row.status,
    })),
  });
}

/** POST /game-nights/{code}/check-in */
export async function checkIn(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  // An admin device that checks in makes that player the admin's own player.
  const fromAdminDevice = await resolveAdmin(client, request, night);
  noteActorRole(request, fromAdminDevice ? 'admin' : 'viewer');
  const body = await readJson<{ profileId?: unknown; displayName?: unknown; tokenHash?: unknown }>(
    request,
  );
  const who = readWho(body);
  const tokenHash = readTokenHash(body.tokenHash);
  await enforceRateLimit(
    client,
    'checkIn',
    request,
    night.id,
    'Too many check-in attempts from this device. Wait a few minutes.',
  );
  const data = await transaction(async (tx) => {
    await lockTournament(tx, night.id);
    const row = await participantFunction(
      tx`select * from public.check_in_player(${night.id}::uuid, ${who.profileId}::uuid,
           ${who.displayName}::text, ${tokenHash}::text)`,
      CHECK_IN_ERRORS,
    );
    if (fromAdminDevice) {
      await tx`update public.game_nights set admin_participant_id = ${row.id as string}
               where id = ${night.id}`;
    }
    // In a running individual event that allows it, the player joins at once.
    await joinRunningEvent(tx, night.id, row.id as string);
    await joinFormingDraft(tx, night.id, row.id as string);
    return row;
  });
  return jsonResponse({ participant: mapParticipant(data) }, 201);
}

/** POST /game-nights/{code}/check-in/move */
export async function requestMove(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  noteActorRole(request, 'viewer');
  const body = await readJson<{ profileId?: unknown; tokenHash?: unknown }>(request);
  if (typeof body.profileId !== 'string' || !UUID.test(body.profileId)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a valid profile.');
  }
  const tokenHash = readTokenHash(body.tokenHash);
  await enforceRateLimit(
    client,
    'checkIn',
    request,
    night.id,
    'Too many check-in attempts from this device. Wait a few minutes.',
  );
  const { data, error } = await client.rpc('request_player_move', {
    p_game_night_id: night.id,
    p_profile_id: body.profileId,
    p_token_hash: tokenHash,
  });
  if (error) throwMappedDbError(error, CHECK_IN_ERRORS);
  const approved = data.player_token_hash === tokenHash;
  return jsonResponse({ status: approved ? 'approved' : 'pending', participantId: data.id });
}

/**
 * GET /game-nights/{code}/check-in/move?tokenHash= : whether this device's move request
 * is still waiting, was approved, or is no longer pending (denied or replaced). Only the
 * device knows the token behind the hash. (Not in the original contract; it lets the
 * waiting phone find out without presenting a token that is not valid yet.)
 */
export async function moveStatus(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  const tokenHash = readTokenHash(new URL(request.url).searchParams.get('tokenHash'));
  const { data, error } = await client
    .from('participants')
    .select('id, player_token_hash, pending_token_hash')
    .eq('game_night_id', night.id)
    .or(`player_token_hash.eq.${tokenHash},pending_token_hash.eq.${tokenHash}`)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return jsonResponse({ status: 'none', participantId: null });
  return jsonResponse({
    status: data.player_token_hash === tokenHash ? 'approved' : 'pending',
    participantId: data.id,
  });
}

/** POST /game-nights/{code}/check-in/undo (player) */
export async function undoCheckIn(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  const viewer = await requirePlayer(client, request, night);
  const { error } = await client.rpc('undo_check_in', {
    p_game_night_id: night.id,
    p_participant_id: viewer.participantId,
  });
  if (error) throwMappedDbError(error, CHECK_IN_ERRORS);
  return jsonResponse({ undone: true });
}
