// Equipment: one unit never held twice, counts, freeing by hand, unavailable equipment.
import { describe, expect, it } from 'vitest';
import { act, as, give, host, poolEntry, refused, roster, started } from './builders';

const pool = () => [
  poolEntry('Race Game', { equipment: ['console'] }),
  poolEntry('Kart Lap', { equipment: ['console'] }),
  poolEntry('Duet', { equipment: ['console', 'mat'] }),
  poolEntry('Sock Toss'),
];

function game(count = 1) {
  const {
    state,
    setup,
    roster: theRoster,
  } = started(pool(), {
    roster: roster(),
    equipmentList: [
      { key: 'console', name: 'Games Console', count },
      { key: 'mat', name: 'Dance Mat', count: 1 },
    ],
  });
  let next = give(state, setup, 'r1', 0);
  next = give(next, setup, 'b1', 1);
  next = give(next, setup, 'g1', 2);
  next = give(next, setup, 'r2', 3);
  return { state: next, setup, roster: theRoster };
}

describe('equipment', () => {
  it('never lets two clocks hold one unit; the second is told who has it', () => {
    const { state, setup, roster } = game();
    const first = act(state, setup, roster, as('r1'), 'start');
    expect(first.equipment.console.holds).toEqual(['r1']);
    const view = first.challenges;
    expect(view.b1.phase).toBe('waiting');
    expect(refused(() => act(first, setup, roster, as('b1'), 'start'))).toBe(
      'The Games Console is in use by R1.',
    );
    // Equipment-free challenges run meanwhile.
    expect(act(first, setup, roster, as('r2'), 'start').challenges.r2.phase).toBe('running');
  });

  it('frees the unit on the result, so the next can start', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'done', null, 1000);
    expect(next.equipment.console.holds).toEqual(['r1']);
    next = act(next, setup, roster, as('r1'), 'outcome', { passed: true }, 2000);
    expect(next.equipment.console.holds).toEqual([]);
    expect(act(next, setup, roster, as('b1'), 'start', null, 3000).equipment.console.holds).toEqual(
      ['b1'],
    );
  });

  it('runs two with two units and makes a third wait', () => {
    const { state, setup, roster } = game(2);
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('b1'), 'start');
    expect(refused(() => act(next, setup, roster, as('g1'), 'start'))).toBe(
      'The Games Console is in use by R1 and B1.',
    );
  });

  it('claims everything needed or nothing', () => {
    const { state, setup, roster } = game(2);
    let next = act(state, setup, roster, host, 'setEquipment', { key: 'mat', count: 0 });
    expect(refused(() => act(next, setup, roster, as('g1'), 'start'))).toMatch(/cannot be played/);
    next = act(next, setup, roster, host, 'setEquipment', { key: 'mat', count: 1 });
    next = act(next, setup, roster, as('g1'), 'start');
    expect(next.equipment.console.holds).toEqual(['g1']);
    expect(next.equipment.mat.holds).toEqual(['g1']);
  });

  it('lets the host free a unit by hand; the result is still awaited and the unit reclaimed later', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'done', null, 1000);
    next = act(next, setup, roster, host, 'freeEquipment', { key: 'console', holder: 'r1' }, 2000);
    expect(next.challenges.r1.phase).toBe('stopped');
    expect(next.log.at(-1)).toMatchObject({ what: 'equipmentFreed', holder: 'r1' });
    next = act(next, setup, roster, as('b1'), 'start', null, 3000);
    expect(next.equipment.console.holds).toEqual(['b1']);
  });

  it('flags unstarted challenges when equipment is marked unavailable; held units stay', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, host, 'setEquipment', { key: 'console', count: 0 });
    expect(next.equipment.console.holds).toEqual(['r1']);
    const hostView = (next as unknown as { challenges: Record<string, unknown> }).challenges;
    expect(hostView.b1).toBeDefined();
    expect(refused(() => act(next, setup, roster, as('b1'), 'start'))).toMatch(
      /cannot be played: The Games Console is unavailable/,
    );
  });

  it('refuses counts out of range and unknown equipment', () => {
    const { state, setup, roster } = game();
    expect(() =>
      act(state, setup, roster, host, 'setEquipment', { key: 'console', count: 10 }),
    ).toThrow();
    expect(() =>
      act(state, setup, roster, host, 'setEquipment', { key: 'nope', count: 1 }),
    ).toThrow();
    expect(() =>
      act(state, setup, roster, as('r1'), 'setEquipment', { key: 'console', count: 2 }),
    ).toThrow('Only the host can do that.');
  });
});
