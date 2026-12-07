// The admin's roster controls: add a player without a device, away and back (also by the
// player themselves), release a device, remove and restore, switch profile, and approve
// or deny a move to another phone.
import { resolveViewer } from '../_shared/auth.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import {
  mapParticipant,
  requireTournamentAdmin,
  resolveNight,
  throwMappedDbError,
} from './shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROSTER_ERRORS: Record<string, [number, string]> = {
  PROFILE_ALREADY_CHECKED_IN: [409, 'That profile is already in this tournament.'],
  PROFILE_NOT_FOUND: [404, 'That profile could not be found.'],
  PARTICIPANT_NOT_FOUND: [404, 'That player is not in this tournament.'],
  NIGHT_COMPLETED: [409, 'This tournament has already ended.'],
  NO_MOVE_REQUEST: [409, 'There is no pending move for this player.'],
  DEVICE_ALREADY_CHECKED_IN: [
    409,
    'The requesting device is already checked in as another player.',
  ],
};

function requireUuid(value: unknown, message: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new HttpError(400, 'VALIDATION_ERROR', message);
  }
  return value;
}

/** POST /game-nights/{code}/participants (admin): `{ profileId }` or `{ displayName }`. */
export async function addParticipant(request: Request, spectatorCode: string) {
  const { client, night } = await requireTournamentAdmin(request, spectatorCode);
  const body = await readJson<{ displayName?: unknown; profileId?: unknown }>(request);
  let profileId: string | null = null;
  let displayName: string | null = null;
  if (body.profileId !== undefined) {
    profileId = requireUuid(body.profileId, 'Choose a valid profile.');
  } else {
    if (typeof body.displayName !== 'string') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A participant name is required.');
    }
    displayName = body.displayName.trim();
    if (displayName.length < 1 || displayName.length > 40) {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Participant names must contain 1 to 40 characters.',
      );
    }
  }
  const { data: participant, error } = await client.rpc('admin_add_participant', {
    p_game_night_id: night.id,
    p_profile_id: profileId,
    p_display_name: displayName,
  });
  if (error) throwMappedDbError(error, ROSTER_ERRORS);
  return jsonResponse({ participant: mapParticipant(participant) }, 201);
}

async function applyRosterAction(
  client: Awaited<ReturnType<typeof resolveNight>>['client'],
  gameNightId: string,
  participantId: string,
  action: string,
  profileId: string | null = null,
) {
  const { data, error } = await client.rpc('update_roster_player', {
    p_game_night_id: gameNightId,
    p_participant_id: participantId,
    p_action: action,
    p_profile_id: profileId,
  });
  if (error) throwMappedDbError(error, ROSTER_ERRORS);
  return jsonResponse({ participant: mapParticipant(data) });
}

/** POST …/participants/{id}/away with `{ away }`: the admin, or that player. */
export async function setAway(request: Request, spectatorCode: string, participantId: string) {
  requireUuid(participantId, 'Choose a valid player.');
  const { client, night } = await resolveNight(request, spectatorCode);
  const viewer = await resolveViewer(client, request, night);
  if (!viewer.isAdmin && viewer.participantId !== participantId) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Only the admin or that player can do this.');
  }
  const body = await readJson<{ away?: unknown }>(request);
  if (typeof body.away !== 'boolean') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Say whether the player is away.');
  }
  return applyRosterAction(client, night.id, participantId, body.away ? 'away' : 'back');
}

/** POST …/participants/{id}/release | remove | restore | profile | move (admin). */
export async function adminRosterAction(
  request: Request,
  spectatorCode: string,
  participantId: string,
  action: 'release' | 'remove' | 'restore' | 'profile' | 'move',
) {
  requireUuid(participantId, 'Choose a valid player.');
  const { client, night } = await requireTournamentAdmin(request, spectatorCode);
  if (action === 'profile') {
    const body = await readJson<{ profileId?: unknown }>(request);
    const profileId = requireUuid(body.profileId, 'Choose a valid profile.');
    return applyRosterAction(client, night.id, participantId, 'profile', profileId);
  }
  if (action === 'move') {
    const body = await readJson<{ approve?: unknown }>(request);
    if (typeof body.approve !== 'boolean') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Approve or deny the move.');
    }
    const { data, error } = await client.rpc('resolve_player_move', {
      p_game_night_id: night.id,
      p_participant_id: participantId,
      p_approve: body.approve,
    });
    if (error) throwMappedDbError(error, ROSTER_ERRORS);
    return jsonResponse({ participant: mapParticipant(data) });
  }
  return applyRosterAction(client, night.id, participantId, action);
}
