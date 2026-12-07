// The score ledger: anyone in the tournament can read every entry behind the totals; only
// the admin can add an adjustment, and only while the tournament is active.
import { noteActorRole } from '../_shared/errors.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import {
  mapParticipant,
  requireTournamentAdmin,
  resolveNight,
  throwMappedDbError,
} from './shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTRY_COLUMNS = 'id, participant_id, source, event_id, delta, possible, reason, created_at';

const ADJUSTMENT_ERRORS: Record<string, [number, string]> = {
  NIGHT_COMPLETED: [409, 'This tournament has ended, so its scores can no longer change.'],
  NIGHT_NOT_ACTIVE: [409, 'Scores can be adjusted once the tournament has started.'],
  PARTICIPANT_NOT_FOUND: [404, 'That player is not in this tournament.'],
  IDEMPOTENCY_KEY_REUSED: [409, 'This request key was used for another operation.'],
  INVALID_DELTA: [400, 'Adjustments must be a non-zero whole number from -10,000 to 10,000.'],
  INVALID_REASON: [400, 'Give a reason of 1 to 120 characters.'],
};

export function mapScoreEntry(row: Record<string, unknown>) {
  return {
    id: row.id,
    participantId: row.participant_id,
    source: row.source,
    eventId: row.event_id ?? null,
    delta: row.delta,
    possible: row.possible ?? null,
    reason: row.reason ?? null,
    createdAt: row.created_at,
  };
}

/** GET /game-nights/{code}/scores */
export async function listScores(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  noteActorRole(request, 'viewer');
  const { data, error } = await client
    .from('score_entries')
    .select(ENTRY_COLUMNS)
    .eq('game_night_id', night.id)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return jsonResponse({ entries: (data ?? []).map(mapScoreEntry) });
}

/** POST /game-nights/{code}/scores/adjustments (admin) */
export async function addAdjustment(request: Request, spectatorCode: string) {
  const { client, night } = await requireTournamentAdmin(request, spectatorCode);
  const body = await readJson<{
    participantId?: unknown;
    delta?: unknown;
    reason?: unknown;
    idempotencyKey?: unknown;
  }>(request);
  if (typeof body.participantId !== 'string' || !UUID.test(body.participantId)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a player to adjust.');
  }
  if (
    typeof body.delta !== 'number' ||
    !Number.isInteger(body.delta) ||
    body.delta === 0 ||
    Math.abs(body.delta) > 10000
  ) {
    throw new HttpError(400, 'VALIDATION_ERROR', ADJUSTMENT_ERRORS.INVALID_DELTA[1]);
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 1 || reason.length > 120) {
    throw new HttpError(400, 'VALIDATION_ERROR', ADJUSTMENT_ERRORS.INVALID_REASON[1]);
  }
  if (
    typeof body.idempotencyKey !== 'string' ||
    body.idempotencyKey.length < 1 ||
    body.idempotencyKey.length > 128
  ) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'An idempotency key is required.');
  }

  const { data, error } = await client.rpc('adjust_score', {
    p_game_night_id: night.id,
    p_participant_id: body.participantId,
    p_delta: body.delta,
    p_reason: reason,
    p_idempotency_key: body.idempotencyKey,
  });
  if (error) throwMappedDbError(error, ADJUSTMENT_ERRORS);

  const result = data as { entryId: string; participantId: string };
  const [entry, participant] = await Promise.all([
    client.from('score_entries').select(ENTRY_COLUMNS).eq('id', result.entryId).single(),
    client.from('participants').select('*').eq('id', result.participantId).single(),
  ]);
  if (entry.error) throw entry.error;
  if (participant.error) throw participant.error;
  return jsonResponse(
    { entry: mapScoreEntry(entry.data), participant: mapParticipant(participant.data) },
    201,
  );
}
