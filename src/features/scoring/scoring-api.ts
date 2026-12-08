import { apiRequest } from '../../lib/api-client';
import type { Participant } from '../tournament/types';

export type ScoreSource = 'event' | 'correction' | 'admin' | 'legacy';

export interface ScoreEntry {
  id: string;
  participantId: string;
  source: ScoreSource;
  eventId: string | null;
  delta: number;
  possible: number | null;
  reason: string | null;
  createdAt: string;
}

export interface AdjustmentRequest {
  participantId: string;
  delta: number;
  reason: string;
  idempotencyKey: string;
}

export const scoringApi = {
  entries: (code: string) =>
    apiRequest<{ entries: ScoreEntry[] }>(`game-nights/${code}/scores`, { tournamentCode: code }),

  adjust: (code: string, request: AdjustmentRequest) =>
    apiRequest<{ entry: ScoreEntry; participant: Participant }>(
      `game-nights/${code}/scores/adjustments`,
      { method: 'POST', tournamentCode: code, body: request },
    ),

  /** Corrects a finished event's result for one player or every member of one team. */
  correct: (
    code: string,
    eventId: string,
    request: ({ participantId: string } | { teamId: string }) & { delta: number; reason?: string },
  ) =>
    apiRequest<{ corrected: number }>(`game-nights/${code}/events/${eventId}/corrections`, {
      method: 'POST',
      tournamentCode: code,
      body: request,
    }),
};

export const MAX_ADJUSTMENT = 10000;

/** Why an adjustment cannot be sent yet, or null when it can. */
export function adjustmentProblem(delta: number, reason: string): string | null {
  if (!Number.isInteger(delta) || delta === 0) return 'Enter a whole number of points, not zero.';
  if (Math.abs(delta) > MAX_ADJUSTMENT) return 'Adjust by at most 10,000 points at a time.';
  const trimmed = reason.trim();
  if (trimmed.length < 1) return 'Give a reason.';
  if (trimmed.length > 120) return 'Keep the reason to 120 characters.';
  return null;
}

export interface BreakdownLine {
  key: string;
  label: string;
  points: number;
  detail: string | null;
}

/**
 * One player's entries grouped for display: event results with their corrections, each
 * admin adjustment with its reason, and totals from before the ledger.
 */
export function breakdownFor(participantId: string, entries: ScoreEntry[]): BreakdownLine[] {
  const lines: BreakdownLine[] = [];
  const byEvent = new Map<string, BreakdownLine>();
  let eventNumber = 0;
  for (const entry of entries) {
    if (entry.participantId !== participantId) continue;
    if ((entry.source === 'event' || entry.source === 'correction') && entry.eventId) {
      let line = byEvent.get(entry.eventId);
      if (!line) {
        eventNumber += 1;
        line = {
          key: `event:${entry.eventId}`,
          label: `Event ${eventNumber}`,
          points: 0,
          detail: null,
        };
        byEvent.set(entry.eventId, line);
        lines.push(line);
      }
      line.points += entry.delta;
      if (entry.source === 'correction') line.detail = 'Corrected by the admin';
    } else if (entry.source === 'admin') {
      lines.push({
        key: entry.id,
        label: 'Admin adjustment',
        points: entry.delta,
        detail: entry.reason,
      });
    } else if (entry.source === 'legacy') {
      lines.push({ key: entry.id, label: 'Earlier scoring', points: entry.delta, detail: null });
    }
  }
  return lines;
}
