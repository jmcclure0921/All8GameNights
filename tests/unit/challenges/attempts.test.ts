// Attempts: a solo outcome, undo within fifteen seconds, several attempts, and ending early.
import { describe, expect, it } from 'vitest';
import { act, as, give, host, poolEntry, refused, smallRoster, started } from './builders';

const pool = () => [
  poolEntry('Sock Toss', { timeLimitSeconds: 30 }),
  poolEntry('Three Tries', { attempts: 3, passesNeeded: 1, equipment: ['hoops'] }),
  poolEntry('All Three', { attempts: 3, passesNeeded: 3 }),
];
const hoops = [{ key: 'hoops', name: 'Hoops', count: 1 }];

function game(pos: number) {
  const { state, setup, roster } = started(pool(), {
    roster: smallRoster(),
    equipmentList: hoops,
  });
  return { state: give(state, setup, 'r1', pos), setup, roster };
}

describe('one attempt', () => {
  it('records the holder’s pass after the clock stops, with the time and team share', () => {
    const { state, setup, roster } = game(0);
    let next = act(state, setup, roster, as('r1'), 'start');
    expect(refused(() => act(next, setup, roster, as('r1'), 'outcome', { passed: true }))).toBe(
      'Stop the clock first.',
    );
    next = act(next, setup, roster, as('r2'), 'done', { holder: 'r1' }, 20_000);
    expect(
      refused(() => act(next, setup, roster, as('r2'), 'outcome', { passed: true, holder: 'r1' })),
    ).toBe('That is not yours to do.');
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: true }, 21_000);
    expect(next.challenges.r1.result).toEqual({
      passed: true,
      ms: 20_000,
      timedOut: false,
      early: false,
      byHost: false,
    });
    expect(next.log.at(-1)).toMatchObject({ type: 'result', holder: 'r1', what: 'pass' });
  });

  it('keeps "time ran out" with a result recorded after zero', () => {
    const { state, setup, roster } = game(0);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: false }, 35_000);
    expect(next.challenges.r1.result).toMatchObject({ passed: false, ms: 30_000, timedOut: true });
  });

  it('undoes a Start, Done, or outcome within fifteen seconds only, by its author', () => {
    const { state, setup, roster } = game(1);
    const running = act(state, setup, roster, as('r1'), 'start', null, 0);
    expect(running.equipment.hoops.holds).toEqual(['r1']);
    const undone = act(running, setup, roster, as('r1'), 'undo', null, 15_000);
    expect(undone.challenges.r1.phase).toBe('waiting');
    expect(undone.equipment.hoops.holds).toEqual([]);
    expect(refused(() => act(running, setup, roster, as('r1'), 'undo', null, 15_001))).toBe(
      'Too late to undo. Ask the host.',
    );
    const stopped = act(running, setup, roster, as('r2'), 'done', { holder: 'r1' }, 5000);
    expect(refused(() => act(stopped, setup, roster, as('r1'), 'undo', null, 6000))).toMatch(
      /not yours|Too late/,
    );
    const resumed = act(stopped, setup, roster, as('r2'), 'undo', { holder: 'r1' }, 6000);
    expect(resumed.challenges.r1.phase).toBe('running');
    expect(resumed.challenges.r1.clock?.deadline).toBe(running.challenges.r1.clock?.deadline);
  });

  it('gives an undone result its equipment back', () => {
    const { state, setup, roster } = game(2);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'done', null, 1000);
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: false }, 2000);
    expect(next.challenges.r1.result?.passed).toBe(false);
    const back = act(next, setup, roster, as('r1'), 'undo', null, 3000);
    expect(back.challenges.r1.phase).toBe('stopped');
    expect(back.challenges.r1.result).toBeNull();
  });
});

describe('several attempts', () => {
  it('holds the equipment between attempts and passes on the second of three', () => {
    const { state, setup, roster } = game(1);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'done', null, 10_000);
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: false }, 11_000);
    expect(next.challenges.r1.phase).toBe('between');
    expect(next.challenges.r1.played).toHaveLength(1);
    expect(next.equipment.hoops.holds).toEqual(['r1']);
    next = act(next, setup, roster, as('r1'), 'start', null, 20_000);
    expect(next.challenges.r1.clock?.deadline).toBe(next.challenges.r1.since + 60_000);
    next = act(next, setup, roster, as('r1'), 'done', null, 25_000);
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: true }, 26_000);
    expect(next.challenges.r1.result).toMatchObject({ passed: true, ms: 15_000 });
    expect(next.equipment.hoops.holds).toEqual([]);
  });

  it('fails as soon as the passes needed cannot be reached', () => {
    const { state, setup, roster } = game(2);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'done', null, 1000);
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: false }, 2000);
    expect(next.challenges.r1.result?.passed).toBe(false);
    expect(next.challenges.r1.played).toHaveLength(1);
  });

  it('ends early as a pass or a fail, stopping the clock and freeing equipment', () => {
    const { state, setup, roster } = game(1);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'end', { passed: true }, 4000);
    expect(next.challenges.r1.result).toMatchObject({ passed: true, early: true, ms: 4000 });
    expect(next.challenges.r1.played).toEqual([{ passed: null, ms: 4000, timedOut: false }]);
    expect(next.equipment.hoops.holds).toEqual([]);
    const back = act(next, setup, roster, as('r1'), 'undo', null, 5000);
    expect(back.challenges.r1.phase).toBe('running');
    expect(back.equipment.hoops.holds).toEqual(['r1']);
    expect(refused(() => act(state, setup, roster, as('r1'), 'end', { passed: true }))).toBe(
      'Only a started challenge can be ended.',
    );
  });

  it('lets the host end any challenge at once', () => {
    const { state, setup, roster } = game(1);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, host, 'end', { holder: 'r1', passed: false }, 3000);
    expect(next.challenges.r1.result).toMatchObject({ passed: false, early: true, byHost: true });
  });
});
