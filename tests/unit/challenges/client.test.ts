// Challenges' screen helpers, fed real projections from the server rules: the next-step
// sentence, what a player may tap, the status words, and the time formats.
import { describe, expect, it } from 'vitest';
import { nextStep } from '../../../src/events/challenges/nextStep';
import {
  allChallenges,
  formatLeft,
  formatTime,
  playerCan,
  statusOf,
} from '../../../src/events/challenges/shared';
import type { ChallengesView } from '../../../src/events/challenges/types';
import type { ChallengesState } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import type { Roster } from '../../../supabase/functions/_shared/events/types.ts';
import {
  act,
  as,
  ctxAt,
  give,
  plugin,
  poolEntry,
  smallRoster,
  started,
  T0,
  viewer,
} from './builders';

function game() {
  const pool = [
    poolEntry('Stack Five Cups', { timeLimitSeconds: 30 }),
    poolEntry('Paper Plane Glide'),
    poolEntry('Coin Spin Count'),
    poolEntry('Sock Toss'),
  ];
  const { state, setup, roster } = started(pool, { roster: smallRoster() });
  let next = give(state, setup, 'r1', 0);
  next = give(next, setup, 'r2', 1);
  next = give(next, setup, 'b1', 2);
  next = give(next, setup, 'b2', 3);
  return { state: next, setup, roster };
}

function seen(state: ChallengesState, setup: ReturnType<typeof game>['setup'], roster: Roster) {
  return plugin.view(state, viewer, roster, ctxAt(setup)) as unknown as ChallengesView;
}

const own = (view: ChallengesView, id: string) =>
  allChallenges(view).find((challenge) => challenge.holder === id)!;

describe('challenges screens', () => {
  it('tells a player to start, then to tap Done, then to record a result', () => {
    const { state, setup, roster } = game();
    expect(nextStep(seen(state, setup, roster), 'r1', T0)).toBe(
      'Your challenge is free to play: tap Start.',
    );
    const running = act(state, setup, roster, as('r1'), 'start', null, 1000);
    const view = seen(running, setup, roster);
    expect(nextStep(view, 'r1', T0 + 2000)).toBe(
      'Your clock is running. Tap Done when you finish.',
    );
    expect(nextStep(view, 'r1', T0 + 40_000)).toBe(
      'Time ran out. Tap Done, then record how it went.',
    );
    expect(statusOf(own(view, 'r1'), T0 + 2000).word).toBe('Running');
    expect(statusOf(own(view, 'r1'), T0 + 40_000)).toMatchObject({ word: 'Time ran out' });

    const stopped = act(running, setup, roster, as('r1'), 'done', { holder: 'r1' }, 20_000);
    expect(nextStep(seen(stopped, setup, roster), 'r1', T0 + 20_000)).toBe(
      'Say whether you passed.',
    );
    const passed = act(stopped, setup, roster, as('r1'), 'outcome', { passed: true }, 21_000);
    const after = seen(passed, setup, roster);
    expect(nextStep(after, 'r1', T0 + 21_000)).toBe('You passed. Cheer on the others.');
    expect(statusOf(own(after, 'r1'), T0 + 21_000)).toEqual({
      word: 'Passed',
      symbol: '✓',
      tone: 'passed',
    });
  });

  it('offers only the taps the server would accept', () => {
    const { state, setup, roster } = game();
    const view = seen(state, setup, roster);
    expect(playerCan(view, own(view, 'r1'), 'r1', T0).start).toBe(true);
    expect(playerCan(view, own(view, 'r1'), 'r2', T0).start).toBe(false);
    expect(playerCan(view, own(view, 'r1'), 'b1', T0).start).toBe(false);

    const running = act(state, setup, roster, as('r1'), 'start', null, 1000);
    const live = seen(running, setup, roster);
    const can = (id: string) => playerCan(live, own(live, 'r1'), id, T0 + 2000);
    expect(can('r1').done).toBe(true);
    expect(can('r2').done).toBe(true);
    expect(can('b1').done).toBe(false);
    expect(can('r2').outcome).toBe(false);
  });

  it('shows clocks in whole seconds and times to a tenth under a minute', () => {
    expect(formatLeft(45_001)).toBe('0:46');
    expect(formatLeft(0)).toBe('0:00');
    expect(formatLeft(-5)).toBe('0:00');
    expect(formatTime(12_345)).toBe('12.3 s');
    expect(formatTime(65_000)).toBe('1:05');
  });
});
