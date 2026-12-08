import { describe, expect, it } from 'vitest';
import type { QuizState } from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import type { Roster } from '../../../supabase/functions/_shared/events/types.ts';
import { ctx, fullSetup, player, plugin, roster, start } from './builders';

function fourTeams(): Roster {
  const base = roster({ g2: { left: true, leftReason: 'away' } });
  return {
    players: [...base.players, player('y1', 'yellow', { joinedLate: true })],
    teams: [...base.teams, { id: 'yellow', name: 'Yellow Finches' }],
  };
}

async function finished(scores: Record<string, number>) {
  const setup = await fullSetup(undefined, { rounds: 1 });
  const people = fourTeams();
  const state = { ...(await start(setup, people)), phase: 'done', scores } as QuizState;
  return { setup, state, people };
}

describe('Quiz Board results', () => {
  it('gives every member, late or gone, their team’s place points; points possible is first place', async () => {
    const { setup, state, people } = await finished({
      red: 900,
      blue: 400,
      green: 600,
      yellow: 100,
    });
    const results = plugin.results(state, people, ctx(setup));
    expect(results.unresolved).toBeUndefined();
    expect(results.players).toEqual({
      r1: { points: 150, possible: 150 },
      r2: { points: 150, possible: 150 },
      g1: { points: 100, possible: 150 },
      g2: { points: 100, possible: 150 },
      b1: { points: 50, possible: 150 },
      b2: { points: 50, possible: 150 },
      y1: { points: 0, possible: 150 },
    });
    expect(results.teams).toEqual({ red: 900, blue: 400, green: 600, yellow: 100 });
  });

  it('sends ties on a scoring place to the tie-breaker, but not ties below third or on zero', async () => {
    const level = await finished({ red: 900, blue: 400, green: 400, yellow: 100 });
    expect(plugin.results(level.state, level.people, ctx(level.setup)).unresolved).toEqual([
      { place: 2, ids: ['blue', 'green'] },
    ]);
    const low = await finished({ red: 900, blue: 600, green: 300, yellow: 100 });
    const five: Roster = {
      players: [...low.people.players, player('p1', 'purple')],
      teams: [...low.people.teams, { id: 'purple', name: 'Purple Moths' }],
    };
    const below = { ...low.state, scores: { ...low.state.scores, purple: 100 } };
    expect(plugin.results(below, five, ctx(low.setup)).unresolved).toBeUndefined();
    const zero = await finished({ red: 0, blue: 0, green: 0, yellow: 0 });
    const nobody = plugin.results(zero.state, zero.people, ctx(zero.setup));
    expect(nobody.unresolved).toBeUndefined();
    expect(Object.values(nobody.players).every((entry) => entry.points === 0)).toBe(true);
  });

  it('applies a tie-break order, and skips the next place when the tie stands', async () => {
    const { setup, state, people } = await finished({
      red: 900,
      blue: 400,
      green: 400,
      yellow: 100,
    });
    const broken = plugin.results(state, people, ctx(setup), [
      { ids: ['blue', 'green'], order: [['green'], ['blue']] },
    ]);
    expect(broken.players.g1.points).toBe(100);
    expect(broken.players.b1.points).toBe(50);
    expect(broken.players.y1.points).toBe(0);
    const stood = plugin.results(state, people, ctx(setup), [
      { ids: ['green', 'blue'], order: [['blue', 'green']] },
    ]);
    expect(stood.players.g1.points).toBe(100);
    expect(stood.players.b1.points).toBe(100);
    expect(stood.players.y1.points).toBe(0);
  });

  it('gives a team on zero nothing, whatever its place', async () => {
    const { setup, state, people } = await finished({ red: 900, blue: 0, green: 0, yellow: 0 });
    const results = plugin.results(state, people, ctx(setup));
    expect(results.unresolved).toBeUndefined();
    expect(results.players.b1.points).toBe(0);
  });

  it('reports the questions shown and a recap', async () => {
    const { setup, state, people } = await finished({
      red: 900,
      blue: 400,
      green: 600,
      yellow: 100,
    });
    const played = {
      ...state,
      usedItemIds: ['one', 'two'],
      stats: {
        firstBuzzes: { r1: 3, b2: 1 },
        steals: { green: 2, blue: 1 },
        biggestStake: { teamId: 'red', stake: 800 },
      },
    };
    const results = plugin.results(played, people, ctx(setup));
    expect(results.usedItemIds).toEqual(['one', 'two']);
    expect(results.recap).toEqual({
      winners: ['red'],
      fastest: { participantId: 'r1', count: 3 },
      mostSteals: { teamIds: ['green'], count: 2 },
      biggestStake: { teamId: 'red', stake: 800 },
    });
    expect(plugin.finishWarning!(played, people)).toBeNull();
    expect(plugin.finishWarning!({ ...played, phase: 'board' }, people)).toContain('still to play');
  });
});
