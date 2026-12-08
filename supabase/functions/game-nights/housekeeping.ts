// Fixing mistakes: corrections to a finished event's results, reopening a completed
// tournament, and deleting a tournament. Reopen and delete ask for the admin PIN again.
import { verifyPin } from '../_shared/capabilities.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { assertAttemptsLeft, recordFailedAttempt } from '../_shared/rate-limit.ts';
import { getSnapshot, requireTournamentAdmin, throwMappedDbError } from './shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOO_MANY = 'Too many wrong PINs. Wait a few minutes and try again.';

const CORRECTION_ERRORS: Record<string, [number, string]> = {
  NIGHT_NOT_ACTIVE: [
    409,
    'Results can be corrected while the tournament is running. Reopen it first.',
  ],
  EVENT_NOT_FOUND: [404, 'That event is not in this tournament.'],
  EVENT_NOT_FINISHED: [409, 'Only a finished event’s results can be corrected.'],
  INVALID_DELTA: [400, 'A correction is a non-zero whole number from -10,000 to 10,000.'],
  NOBODY_TO_CORRECT: [409, 'Nobody on that team received a result from this event.'],
  NOT_IN_EVENT: [409, 'That player did not receive a result from this event.'],
};

/**
 * POST /game-nights/{code}/events/{eventId}/corrections (admin) with
 * `{ participantId | teamId, delta, reason? }`. A team correction adds `delta` to each
 * member who received a result from the event; the event's own team result stays as it is.
 */
export async function addCorrection(request: Request, spectatorCode: string, eventId: string) {
  const { client, night } = await requireTournamentAdmin(request, spectatorCode);
  if (!UUID.test(eventId)) throw new HttpError(404, 'NOT_FOUND', 'That event was not found.');
  const body = await readJson<{
    participantId?: unknown;
    teamId?: unknown;
    delta?: unknown;
    reason?: unknown;
  }>(request);
  const participant = typeof body.participantId === 'string' ? body.participantId : null;
  const team = typeof body.teamId === 'string' ? body.teamId : null;
  if ((participant === null) === (team === null) || !UUID.test(participant ?? team ?? '')) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose one player or one team to correct.');
  }
  if (
    typeof body.delta !== 'number' ||
    !Number.isInteger(body.delta) ||
    body.delta === 0 ||
    Math.abs(body.delta) > 10000
  ) {
    throw new HttpError(400, 'VALIDATION_ERROR', CORRECTION_ERRORS.INVALID_DELTA[1]);
  }
  let reason: string | null = null;
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== 'string' || body.reason.trim().length > 120) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A reason is at most 120 characters.');
    }
    reason = body.reason.trim() || null;
  }

  let participantIds: string[];
  if (participant) {
    participantIds = [participant];
  } else {
    const { data, error } = await client
      .from('event_players')
      .select('participant_id')
      .eq('event_id', eventId)
      .eq('game_night_id', night.id)
      .eq('team_id', team)
      .eq('barred', false);
    if (error) throw error;
    participantIds = (data ?? []).map((row) => row.participant_id as string);
    if (participantIds.length === 0) {
      throw new HttpError(404, 'NOT_FOUND', 'That team did not play in this event.');
    }
  }

  const { data, error } = await client.rpc('add_event_correction', {
    p_game_night_id: night.id,
    p_event_id: eventId,
    p_participant_ids: participantIds,
    p_delta: body.delta,
    p_reason: reason,
  });
  if (error) throwMappedDbError(error, CORRECTION_ERRORS);
  return jsonResponse({ corrected: data as number }, 201);
}

/** Checks the admin PIN again before reopening or deleting, attempt-limited like a claim. */
async function confirmAdminPin(
  request: Request,
  client: Awaited<ReturnType<typeof requireTournamentAdmin>>['client'],
  gameNightId: string,
) {
  const body = await readJson<{ adminPin?: unknown }>(request);
  if (typeof body.adminPin !== 'string' || !/^\d{4,8}$/.test(body.adminPin)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Enter the admin PIN (4 to 8 digits).');
  }
  await assertAttemptsLeft(client, 'adminPin', request, gameNightId, TOO_MANY);
  const { data, error } = await client
    .from('game_nights')
    .select('admin_pin_hash')
    .eq('id', gameNightId)
    .single();
  if (error) throw error;
  if (!data.admin_pin_hash || !(await verifyPin(body.adminPin, data.admin_pin_hash))) {
    await recordFailedAttempt(client, 'adminPin', request, gameNightId);
    throw new HttpError(403, 'WRONG_PIN', 'That is not the admin PIN for this tournament.');
  }
}

/** POST /game-nights/{code}/reopen (admin) with `{ adminPin }`: completed → active. */
export async function reopenGameNight(request: Request, spectatorCode: string) {
  const { client, night, viewer } = await requireTournamentAdmin(request, spectatorCode, true);
  await confirmAdminPin(request, client, night.id);
  const { data, error } = await client.rpc('reopen_game_night', { p_game_night_id: night.id });
  if (error) {
    throwMappedDbError(error, {
      NIGHT_NOT_COMPLETED: [409, 'Only a completed tournament can be reopened.'],
    });
  }
  return jsonResponse(await getSnapshot(client, data, viewer));
}

/** POST /game-nights/{code}/delete (admin) with `{ adminPin }`: removes it for good. */
export async function deleteGameNight(request: Request, spectatorCode: string) {
  const { client, night } = await requireTournamentAdmin(request, spectatorCode, true);
  await confirmAdminPin(request, client, night.id);
  const { error } = await client.rpc('delete_game_night', { p_game_night_id: night.id });
  if (error) throw error;
  return jsonResponse({ deleted: true });
}
