// POST /game-nights/{code}/complete (admin) with optional `{ ties: 'joint' | 'tiebreak' }`.
// Players level on the top score need that choice: without it the answer is 409
// TIE_UNDECIDED with the tied players. A tie-breaker leaves the tournament running until
// it reports.
import { transaction } from '../_shared/db.ts';
import { completeTournament } from '../_shared/events/ties.ts';
import { HttpError, jsonResponse } from '../_shared/http.ts';
import { getSnapshot, requireTournamentAdmin } from './shared.ts';

export async function completeGameNight(request: Request, spectatorCode: string) {
  const { client, night, viewer } = await requireTournamentAdmin(request, spectatorCode, true);
  const text = await request.text();
  let ties: 'joint' | 'tiebreak' | null = null;
  if (text.trim()) {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A valid JSON request body is required.');
    }
    const value = (body as { ties?: unknown } | null)?.ties;
    if (value !== undefined && value !== null && value !== 'joint' && value !== 'tiebreak') {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Choose joint winners or a tie-breaker.');
    }
    ties = (value as 'joint' | 'tiebreak' | undefined) ?? null;
  }
  const outcome = await transaction((tx) => completeTournament(tx, night.id, ties));
  const { data: fresh, error } = await client
    .from('game_nights')
    .select('*')
    .eq('id', night.id)
    .single();
  if (error) throw error;
  return jsonResponse({
    ...(await getSnapshot(client, fresh, viewer)),
    ...(outcome.eventId ? { tiebreakEventId: outcome.eventId } : {}),
  });
}
