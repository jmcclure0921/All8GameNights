import { describe, expect, it } from 'vitest';
import {
  adjustmentProblem,
  breakdownFor,
  type ScoreEntry,
} from '../../src/features/scoring/scoring-api';

function entry(overrides: Partial<ScoreEntry>): ScoreEntry {
  return {
    id: Math.random().toString(36).slice(2),
    participantId: 'p1',
    source: 'admin',
    eventId: null,
    delta: 0,
    possible: null,
    reason: null,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('score breakdown', () => {
  it('groups event results with their corrections and lists adjustments with reasons', () => {
    const entries = [
      entry({ source: 'legacy', delta: 200 }),
      entry({ source: 'event', eventId: 'e1', delta: 30, possible: 50 }),
      entry({ source: 'event', eventId: 'e1', participantId: 'p2', delta: 50, possible: 50 }),
      entry({ source: 'admin', delta: -10, reason: 'Penalty' }),
      entry({ source: 'correction', eventId: 'e1', delta: 5 }),
      entry({ source: 'event', eventId: 'e2', delta: 0, possible: 20 }),
    ];
    expect(
      breakdownFor('p1', entries).map(({ label, points, detail }) => [label, points, detail]),
    ).toEqual([
      ['Earlier scoring', 200, null],
      ['Event 1', 35, 'Corrected by the admin'],
      ['Admin adjustment', -10, 'Penalty'],
      ['Event 2', 0, null],
    ]);
    const total = breakdownFor('p1', entries).reduce((sum, line) => sum + line.points, 0);
    expect(total).toBe(225);
    expect(breakdownFor('nobody', entries)).toEqual([]);
  });

  it('explains why an adjustment cannot be sent', () => {
    expect(adjustmentProblem(0, 'x')).toMatch(/not zero/);
    expect(adjustmentProblem(1.5, 'x')).toMatch(/whole number/);
    expect(adjustmentProblem(10001, 'x')).toMatch(/10,000/);
    expect(adjustmentProblem(-10000, 'Fine')).toBeNull();
    expect(adjustmentProblem(5, '  ')).toMatch(/reason/);
    expect(adjustmentProblem(5, 'x'.repeat(121))).toMatch(/120/);
  });
});
