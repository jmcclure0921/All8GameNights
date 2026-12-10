// Swaps between teammates who have not started.
import { describe, expect, it } from 'vitest';
import { act, as, give, host, poolEntry, refused, roster, started } from './builders';

const pool = () => [
  poolEntry('Sock Toss'),
  poolEntry('Paper Plane Glide'),
  poolEntry('Mirror Match', { form: 'matched', sideSize: 2 }),
  poolEntry('Coin Spin Count'),
];

function game(open = true) {
  const { state, setup, roster: theRoster } = started(pool(), { roster: roster(), open });
  let next = give(state, setup, 'r1', 0);
  next = give(next, setup, 'r2', 1);
  next = give(next, setup, 'r3', 2);
  next = {
    ...next,
    challenges: {
      ...next.challenges,
      r3: { ...next.challenges.r3, oppTeam: 'blue', opponents: ['b1', 'b2'], partners: ['r1'] },
    },
  };
  return { state: next, setup, roster: theRoster };
}

describe('swaps', () => {
  it('exchanges on acceptance, before play opens too', () => {
    const { state, setup, roster } = game(false);
    let next = act(state, setup, roster, as('r1'), 'swapRequest', { to: 'r2' });
    expect(next.swaps).toEqual([{ from: 'r1', to: 'r2', at: expect.any(Number) }]);
    expect(
      refused(() => act(next, setup, roster, as('r3'), 'swapAnswer', { from: 'r1', accept: true })),
    ).toBe('That is not yours to do.');
    next = act(next, setup, roster, as('r2'), 'swapAnswer', { from: 'r1', accept: true });
    expect(next.challenges.r1.pos).toBe(1);
    expect(next.challenges.r2.pos).toBe(0);
    expect(next.swaps).toEqual([]);
  });

  it('ends on decline and on cancel, changing nothing', () => {
    const { state, setup, roster } = game();
    const asked = act(state, setup, roster, as('r1'), 'swapRequest', { to: 'r2' });
    const declined = act(asked, setup, roster, as('r2'), 'swapAnswer', {
      from: 'r1',
      accept: false,
    });
    expect(declined.swaps).toEqual([]);
    expect(declined.challenges.r1.pos).toBe(0);
    expect(act(asked, setup, roster, as('r1'), 'swapCancel').swaps).toEqual([]);
  });

  it('lapses when either starts, and refuses started players', () => {
    const { state, setup, roster } = game();
    const asked = act(state, setup, roster, as('r1'), 'swapRequest', { to: 'r2' });
    const begun = act(asked, setup, roster, as('r2'), 'start');
    expect(begun.swaps).toEqual([]);
    expect(refused(() => act(begun, setup, roster, as('r1'), 'swapRequest', { to: 'r2' }))).toBe(
      'Only challenges that have not started can be swapped.',
    );
  });

  it('allows a swap again after the host resets', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r2'), 'start');
    next = act(next, setup, roster, host, 'reset', { holder: 'r2' });
    next = act(next, setup, roster, as('r1'), 'swapRequest', { to: 'r2' });
    expect(next.swaps).toHaveLength(1);
  });

  it('keeps a matched challenge’s opponents and clears its partners', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r3'), 'swapRequest', { to: 'r2' });
    next = act(next, setup, roster, as('r2'), 'swapAnswer', { from: 'r3', accept: true });
    expect(next.challenges.r2).toMatchObject({
      pos: 2,
      oppTeam: 'blue',
      opponents: ['b1', 'b2'],
      partners: [],
    });
  });

  it('ends other requests involving either player when one is accepted', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r1'), 'swapRequest', { to: 'r2' });
    next = act(next, setup, roster, as('r3'), 'swapRequest', { to: 'r2' });
    next = act(next, setup, roster, as('r2'), 'swapAnswer', { from: 'r1', accept: true });
    expect(next.swaps).toEqual([]);
  });

  it('is only between teammates, and the host can swap directly', () => {
    const { state, setup, roster } = game();
    expect(refused(() => act(state, setup, roster, as('r1'), 'swapRequest', { to: 'b1' }))).toBe(
      'Swaps are between teammates.',
    );
    const next = act(state, setup, roster, host, 'swap', { a: 'r1', b: 'r2' });
    expect(next.challenges.r1.pos).toBe(1);
    expect(next.log.at(-1)).toMatchObject({ type: 'host', what: 'swapped' });
  });
});
