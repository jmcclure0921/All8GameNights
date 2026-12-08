// Lifecycle (closed opening, leaving, returning, sitting out) and state size.
import { describe, expect, it } from 'vitest';
import type { ChallengesState } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import type { Roster } from '../../../supabase/functions/_shared/events/types.ts';
import {
  act,
  as,
  ctxAt,
  give,
  host,
  player,
  plugin,
  poolEntry,
  refused,
  roster,
  SAMPLE,
  setupWith,
  started,
} from './builders';

describe('lifecycle', () => {
  it('opens closed: challenges visible and swaps allowed, no Start until the host opens play', () => {
    const {
      state,
      setup,
      roster: theRoster,
    } = started(
      SAMPLE.map((name) => poolEntry(name)),
      { open: false },
    );
    expect(state.open).toBe(false);
    expect(refused(() => act(state, setup, theRoster, as('r1'), 'start'))).toBe(
      'Play has not opened yet.',
    );
    expect(refused(() => act(state, setup, theRoster, as('r1'), 'openPlay'))).toBe(
      'Only the host can do that.',
    );
    const open = act(state, setup, theRoster, host, 'openPlay');
    expect(act(open, setup, theRoster, as('r1'), 'start').challenges.r1.phase).toBe('running');
  });

  it('keeps an away player’s challenge frozen, withdraws a removed player’s unplayed one', () => {
    const { state, setup, roster: theRoster } = started(SAMPLE.map((name) => poolEntry(name)));
    let next = act(state, setup, theRoster, as('b1'), 'start');
    next = act(next, setup, theRoster, host, 'setResult', { holder: 'b1', passed: true });
    const gone = (id: string, reason: 'away' | 'removed') => ({
      ...theRoster,
      players: theRoster.players.map((one) =>
        one.participantId === id ? { ...one, left: true, leftReason: reason } : one,
      ),
    });
    const away = plugin.removePlayer(next, 'r1', gone('r1', 'away'), ctxAt(setup));
    expect(away.challenges.r1.phase).toBe('waiting');
    const removed = plugin.removePlayer(next, 'r2', gone('r2', 'removed'), ctxAt(setup));
    expect(removed.challenges.r2.phase).toBe('withdrawn');
    const removedAfter = plugin.removePlayer(next, 'b1', gone('b1', 'removed'), ctxAt(setup));
    expect(removedAfter.challenges.b1.result?.passed).toBe(true);
    // A player who left can do nothing.
    expect(refused(() => act(away, setup, gone('r1', 'away'), as('r1'), 'start'))).toBe(
      'You are not in this event.',
    );
    // Back from away: the same challenge.
    const back = plugin.returnPlayer!(away, 'r1', theRoster, ctxAt(setup));
    expect(back.challenges.r1).toEqual(next.challenges.r1);
  });

  it('keeps a running clock running when its player is marked away', () => {
    const { state, setup, roster: theRoster } = started(SAMPLE.map((name) => poolEntry(name)));
    const running = act(state, setup, theRoster, as('r1'), 'start');
    const left = {
      ...theRoster,
      players: theRoster.players.map((one) =>
        one.participantId === 'r1' ? { ...one, left: true, leftReason: 'away' as const } : one,
      ),
    };
    expect(plugin.removePlayer(running, 'r1', left, ctxAt(setup)).challenges.r1.phase).toBe(
      'running',
    );
  });

  it('lets a late joiner sit this one out, and nobody else', () => {
    const base = roster();
    const late = player('late', 'blue', { joinedLate: true });
    const withLate = { ...base, players: [...base.players, late] };
    const { state, setup } = started(
      SAMPLE.map((name) => poolEntry(name)),
      { roster: base },
    );
    const joined = plugin.addPlayer(state, late, withLate, ctxAt(setup));
    expect(refused(() => act(joined, setup, withLate, as('r1'), 'sitOut'))).toMatch(/joined late/);
    const out = act(joined, setup, withLate, as('late'), 'sitOut');
    expect(out.challenges.late.phase).toBe('withdrawn');
    expect(plugin.finishWarning!(out, withLate)).not.toMatch(/LATE/);
  });
});

describe('state size', () => {
  /** Forty players in four teams of ten, with ids as long as real ones. */
  function forty(): Roster {
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    return {
      players: Array.from({ length: 40 }, (_, i) => player(uuid(i), uuid(100 + (i % 4)))),
      teams: [0, 1, 2, 3].map((i) => ({ id: uuid(100 + i), name: `Team ${i}` })),
    };
  }

  function played(side: number, attempts: number): ChallengesState {
    const theRoster = forty();
    const pool = Array.from({ length: 40 }, (_, i) =>
      poolEntry(`Challenge ${i}`, {
        form: 'matched',
        sideSize: side,
        attempts,
        passesNeeded: attempts,
        instructions: 'x'.repeat(300),
      }),
    );
    const setup = setupWith(pool);
    let state = plugin.init(theRoster, ctxAt(setup)) as ChallengesState;
    for (const [holder, challenge] of Object.entries(state.challenges)) {
      state = give(state, setup, holder, challenge.pos);
      state = {
        ...state,
        challenges: {
          ...state.challenges,
          [holder]: {
            ...state.challenges[holder],
            partners: Array.from({ length: side - 1 }, () => holder),
            opponents: challenge.opponents,
            phase: 'done',
            played: Array.from({ length: attempts }, () => ({
              passed: true,
              ms: 123_456,
              timedOut: false,
            })),
            result: { passed: true, ms: 1_234_567, timedOut: false, early: false, byHost: false },
          },
        },
      };
    }
    return state;
  }

  it('stays under 64 KB for the heavy and extreme cases', () => {
    const heavy = JSON.stringify(played(2, 3)).length;
    const extreme = JSON.stringify(played(8, 9)).length;
    expect(heavy).toBeLessThan(64 * 1024);
    expect(extreme).toBeLessThan(64 * 1024);
  });
});
