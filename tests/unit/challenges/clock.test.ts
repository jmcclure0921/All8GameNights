// Clocks: start and Done, several at once, expiry that rules nothing, repeated wake-ups,
// Done after zero, and the earliest deadline.
import { describe, expect, it } from 'vitest';
import {
  act,
  as,
  give,
  host,
  plugin,
  poolEntry,
  refused,
  smallRoster,
  started,
  system,
  T0,
} from './builders';

const pool = () => [
  poolEntry('Sock Toss', { timeLimitSeconds: 30 }),
  poolEntry('Paper Plane Glide', { timeLimitSeconds: 90 }),
  poolEntry('Coin Spin Count'),
];

function game() {
  const { state, setup, roster } = started(pool(), { roster: smallRoster() });
  let next = give(state, setup, 'r1', 0);
  next = give(next, setup, 'r2', 1);
  next = give(next, setup, 'b1', 2);
  return { state: next, setup, roster };
}

describe('clocks', () => {
  it('does not start before play opens', () => {
    const { state, setup, roster } = started(pool(), { roster: smallRoster(), open: false });
    expect(refused(() => act(state, setup, roster, as('r1'), 'start'))).toBe(
      'Play has not opened yet.',
    );
  });

  it('runs a clock to its own limit, or the event default', () => {
    const { state, setup, roster } = game();
    const one = act(state, setup, roster, as('r1'), 'start', null, 1000);
    expect(one.challenges.r1.phase).toBe('running');
    expect(one.challenges.r1.clock?.deadline).toBe(T0 + 1000 + 30_000);
    const two = act(one, setup, roster, as('b1'), 'start', null, 2000);
    expect(two.challenges.b1.clock?.deadline).toBe(T0 + 2000 + 60_000);
    expect(plugin.wakeAt!(two)?.getTime()).toBe(T0 + 31_000);
    expect(two.usedItemIds).toHaveLength(2);
  });

  it('lets several clocks run at once', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r2'), 'start');
    next = act(next, setup, roster, as('b1'), 'start');
    expect(Object.values(next.challenges).filter((c) => c.phase === 'running')).toHaveLength(3);
  });

  it('stops on Done from the holder or a teammate, not an opponent', () => {
    const { state, setup, roster } = game();
    const running = act(state, setup, roster, as('r1'), 'start');
    expect(refused(() => act(running, setup, roster, as('b2'), 'done', { holder: 'r1' }))).toBe(
      'That is not yours to do.',
    );
    const stopped = act(running, setup, roster, as('r2'), 'done', { holder: 'r1' }, 12_000);
    expect(stopped.challenges.r1.phase).toBe('stopped');
    expect(stopped.challenges.r1.clock).toMatchObject({ elapsedMs: 12_000, timedOut: false });
    expect(stopped.challenges.r1.result).toBeNull();
  });

  it('stops a clock at its deadline as timed out, ruling nothing, however often woken', () => {
    const { state, setup, roster } = game();
    const running = act(state, setup, roster, as('r1'), 'start');
    const early = act(running, setup, roster, system, '@wake', null, 29_000);
    expect(early.challenges.r1.phase).toBe('running');
    const woken = act(running, setup, roster, system, '@wake', null, 30_000);
    expect(woken.challenges.r1).toMatchObject({
      phase: 'stopped',
      since: T0 + 30_000,
      clock: { elapsedMs: 30_000, timedOut: true },
      result: null,
    });
    expect(act(woken, setup, roster, system, '@wake', null, 40_000)).toEqual(woken);
    expect(plugin.wakeAt!(woken)).toBeNull();
  });

  it('applies expiry before any other action, with the deadline as the moment', () => {
    const { state, setup, roster } = game();
    const running = act(state, setup, roster, as('r1'), 'start');
    // Asleep until long after: the late Done changes nothing more.
    const late = act(running, setup, roster, as('r1'), 'done', null, 45_000);
    expect(late.challenges.r1).toMatchObject({
      phase: 'stopped',
      since: T0 + 30_000,
      clock: { elapsedMs: 30_000, timedOut: true },
    });
  });

  it('refuses the wake-up from anyone but the server', () => {
    const { state, setup, roster } = game();
    expect(refused(() => act(state, setup, roster, host, '@wake'))).toMatch(/server/);
  });

  it('keeps a person on one clock at a time', () => {
    const { state, setup, roster } = game();
    const running = act(state, setup, roster, as('r1'), 'start');
    // r1 holds one challenge, so try making r1 an opponent of b1's matched one.
    const matchedPool = [...setup.pool!, poolEntry('Mirror', { form: 'matched', sideSize: 1 })];
    const matchedSetup = { ...setup, pool: matchedPool };
    let next = give(running, matchedSetup, 'b2', 3);
    next = {
      ...next,
      challenges: {
        ...next.challenges,
        b2: { ...next.challenges.b2, oppTeam: 'red', opponents: ['r1'], readyAt: T0 },
      },
    };
    expect(
      refused(() => act(next, matchedSetup, roster, as('r1'), 'start', { holder: 'b2' })),
    ).toBe('R1 is on another clock.');
  });
});
