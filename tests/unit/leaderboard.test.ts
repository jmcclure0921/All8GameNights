import { describe, expect, it } from 'vitest';
import {
  deriveWinners,
  shareText,
  sortLeaderboardEntries,
} from '../../src/features/history/leaderboard-utils';

describe('historical leaderboard results', () => {
  it('orders events newest first and includes all highest-score ties', () => {
    const oldNight = { gameNightId: 'old', date: '2026-01-01', participants: [], winners: [] };
    const newNight = { gameNightId: 'new', date: '2026-02-01', participants: [], winners: [] };
    expect(
      sortLeaderboardEntries([oldNight, newNight]).map(({ gameNightId }) => gameNightId),
    ).toEqual(['new', 'old']);
    expect(
      deriveWinners([
        { displayName: 'A', score: 10 },
        { displayName: 'B', score: 10 },
        { displayName: 'C', score: 9 },
      ]).map(({ displayName }) => displayName),
    ).toEqual(['A', 'B']);
  });

  it('has no winner when nobody scored', () => {
    expect(
      deriveWinners([
        { displayName: 'A', score: 0 },
        { displayName: 'B', score: 0 },
      ]),
    ).toEqual([]);
  });

  it('writes points as a share of what was possible', () => {
    expect(shareText(310, 420)).toBe('310 of 420 (74%)');
    expect(shareText(5, 0)).toBe('5 points');
  });
});
