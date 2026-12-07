import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { requireTournamentAdmin, mapParticipant } from './shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Admin adds a player without a device, by existing profile or by a new profile's name. */
export async function addParticipant(request: Request, spectatorCode: string) {
  const { client, night, authorized } = await requireTournamentAdmin(request, spectatorCode);
  if (authorized.status !== 'setup' && authorized.status !== 'active') {
    throw new HttpError(
      409,
      'INVALID_STATE_TRANSITION',
      'Participants cannot be added after the game night has ended.',
    );
  }
  const body = await readJson<{ displayName?: unknown; profileId?: unknown }>(request);
  let profileId: string | null = null;
  let displayName: string | null = null;
  if (body.profileId !== undefined) {
    if (typeof body.profileId !== 'string' || !UUID.test(body.profileId)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a valid profile.');
    }
    profileId = body.profileId;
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
  if (error) {
    if (error.message.includes('PROFILE_ALREADY_CHECKED_IN')) {
      throw new HttpError(
        409,
        'PROFILE_ALREADY_CHECKED_IN',
        'That profile is already in this tournament.',
      );
    }
    if (error.message.includes('PROFILE_NOT_FOUND')) {
      throw new HttpError(404, 'NOT_FOUND', 'That profile could not be found.');
    }
    if (error.message.includes('NIGHT_COMPLETED')) {
      throw new HttpError(409, 'NIGHT_COMPLETED', 'This tournament has already ended.');
    }
    throw error;
  }
  return jsonResponse({ participant: mapParticipant(participant) }, 201);
}
