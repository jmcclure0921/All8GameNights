// Scoring: the spec's examples, uneven teams, a player alone, late and away players,
// unplayed challenges, rounding, level teams, nothing recorded, and the cap on points.
import { describe, expect, it } from 'vitest';
import type { ChallengesState } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import type { Roster } from '../../../supabase/functions/_shared/events/types.ts';
import { act, ctxAt, give, host, player, plugin, poolEntry, SAMPLE, setupWith } from './builders';

const pool = SAMPLE.map((name) => poolEntry(name));
const setup = setupWith(pool);

function scored(theRoster: Roster, results: Record<string, boolean | null>) {
  let state: ChallengesState = {
    open: true,
    lastCall: false,
    deck: [],
    challenges: {},
    equipment: {},
    swaps: [],
    oppCount: {},
    usedItemIds: [],
    log: [],
  };
  let index = 0;
  for (const [id, passed] of Object.entries(results)) {
    state = give(state, setup, id, index);
    index += 1;
    if (passed !== null)
      state = act(state, setup, theRoster, host, 'setResult', { holder: id, passed });
  }
  return plugin.results(state, theRoster, ctxAt(setup));
}

const teams = (...ids: string[][]): Roster => ({
  players: ids.flatMap((members, team) => members.map((id) => player(id, `t${team}`))),
  teams: ids.map((_, team) => ({ id: `t${team}`, name: `Team ${team + 1}` })),
});

describe('results', () => {
  it('gives two who passed 150 and one who failed 100 in a team of three', () => {
    const results = scored(teams(['a', 'b', 'c'], ['x', 'y']), { a: true, b: true, c: false });
    expect(results.players.a).toEqual({ points: 150, possible: 200 });
    expect(results.players.b).toEqual({ points: 150, possible: 200 });
    expect(results.players.c).toEqual({ points: 100, possible: 200 });
    expect(results.teamLabels?.t0).toBe('2 of 3');
    expect(results.teams?.t0).toBe(67);
  });

  it('gives 200 to everyone on teams of different sizes that all pass', () => {
    const results = scored(teams(['a', 'b', 'c', 'd'], ['x', 'y', 'z']), {
      a: true,
      b: true,
      c: true,
      d: true,
      x: true,
      y: true,
      z: true,
    });
    for (const entry of Object.values(results.players)) expect(entry.points).toBe(200);
    expect((results.recap as { best: string[] }).best).toEqual(['t0', 't1']);
  });

  it('leaves a player with nothing possible without an entry, and alone has no bonus', () => {
    const results = scored(teams(['a'], ['x', 'y']), { a: true, x: null, y: null });
    expect(results.players.a).toEqual({ points: 100, possible: 100 });
    expect(results.players.x).toBeUndefined();
    expect(results.players.y).toBeUndefined();
  });

  it('counts only results; unplayed challenges are left out of everything', () => {
    const results = scored(teams(['a', 'b', 'c'], ['x']), { a: true, b: false, c: null, x: true });
    // c has no result: still gets the bonus share of teammates, but no pass points possible.
    expect(results.players.c).toEqual({ points: 50, possible: 100 });
    expect(results.teamLabels?.t0).toBe('1 of 2');
  });

  it('rounds to whole numbers, half up', () => {
    const results = scored(teams(['a', 'b', 'c', 'd'], ['x']), {
      a: true,
      b: true,
      c: false,
      d: false,
      x: true,
    });
    expect(results.players.c.points).toBe(67);
    expect(results.players.a.points).toBe(100 + 33);
  });

  it('applies the same rules to late joiners and players who left', () => {
    const theRoster = teams(['a', 'b'], ['x']);
    theRoster.players[1] = {
      ...theRoster.players[1],
      joinedLate: true,
      left: true,
      leftReason: 'away',
    };
    const results = scored(theRoster, { a: false, b: true, x: true });
    expect(results.players.a).toEqual({ points: 100, possible: 200 });
    expect(results.players.b).toEqual({ points: 100, possible: 200 });
  });

  it('ranks by share with level teams level, and reports nothing recorded as no best team', () => {
    const level = scored(teams(['a', 'b'], ['x', 'y'], ['p']), {
      a: true,
      b: false,
      x: false,
      y: true,
      p: false,
    });
    const recap = level.recap as { teams: { teamId: string; level: boolean }[]; best: string[] };
    expect(recap.best.sort()).toEqual(['t0', 't1']);
    expect(recap.teams.slice(0, 2).every((team) => team.level)).toBe(true);
    const none = scored(teams(['a'], ['x']), { a: null, x: null });
    expect((none.recap as { best: string[] }).best).toEqual([]);
    expect(none.players).toEqual({});
  });

  it('never gives more than the pass points plus the bonus', () => {
    for (let seed = 0; seed < 50; seed += 1) {
      const outcomes: Record<string, boolean | null> = {};
      ['a', 'b', 'c', 'x', 'y'].forEach((id, index) => {
        const pick = (seed * 7 + index * 3) % 3;
        outcomes[id] = pick === 0 ? true : pick === 1 ? false : null;
      });
      const results = scored(teams(['a', 'b', 'c'], ['x', 'y']), outcomes);
      for (const entry of Object.values(results.players)) {
        expect(entry.points).toBeLessThanOrEqual(200);
        expect(entry.points).toBeLessThanOrEqual(entry.possible ?? 0);
      }
    }
  });

  it('warns before finishing with those still to play named', () => {
    const theRoster = teams(['a', 'b'], ['x']);
    let state = plugin.init(theRoster, ctxAt(setup)) as ChallengesState;
    expect(plugin.finishWarning!(state, theRoster)).toMatch(/^Still to play: /);
    for (const id of ['a', 'b', 'x']) {
      state = act(state, setup, theRoster, host, 'setResult', { holder: id, passed: true });
    }
    expect(plugin.finishWarning!(state, theRoster)).toBeNull();
  });

  it('names the fastest pass in the recap', () => {
    const theRoster = teams(['a'], ['x']);
    let state = plugin.init(theRoster, ctxAt(setup)) as ChallengesState;
    state = act(state, setup, theRoster, host, 'openPlay');
    state = act(state, setup, theRoster, host, 'start', { holder: 'a' });
    state = act(state, setup, theRoster, host, 'start', { holder: 'x' });
    state = act(state, setup, theRoster, host, 'done', { holder: 'a' }, 9000);
    state = act(state, setup, theRoster, host, 'done', { holder: 'x' }, 4000);
    state = act(state, setup, theRoster, host, 'outcome', { holder: 'a', passed: true }, 10_000);
    state = act(state, setup, theRoster, host, 'outcome', { holder: 'x', passed: true }, 10_000);
    const recap = plugin.results(state, theRoster, ctxAt(setup)).recap as {
      fastest: { participantId: string; ms: number };
    };
    expect(recap.fastest).toMatchObject({ participantId: 'x', ms: 4000 });
  });
});
