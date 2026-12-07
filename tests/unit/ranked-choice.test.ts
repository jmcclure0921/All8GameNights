import { describe, expect, it } from 'vitest';
import {
  instantRunoff,
  preferenceOrder,
  steadyRandom,
} from '../../supabase/functions/_shared/ranked-choice';

const first = () => 0;
const last = () => 0.999;

describe('instant-runoff counting', () => {
  it('elects an option with a majority of first choices in one round', () => {
    const count = instantRunoff(['a', 'b', 'c'], [['a'], ['a', 'b'], ['b']], first);
    expect(count.winner).toBe('a');
    expect(count.rounds).toEqual([{ counts: { a: 2, b: 1, c: 0 }, eliminated: null }]);
  });

  it('eliminates the fewest and moves those ballots to their next choice', () => {
    const ballots = [['a'], ['a'], ['b'], ['b'], ['c', 'b']];
    const count = instantRunoff(['a', 'b', 'c'], ballots, first);
    expect(count.rounds[0]).toEqual({ counts: { a: 2, b: 2, c: 1 }, eliminated: 'c' });
    expect(count.winner).toBe('b');
  });

  it('counts unranked options as zero and eliminates them first', () => {
    const count = instantRunoff(['a', 'b', 'z'], [['a'], ['b'], ['a']], first);
    expect(count.winner).toBe('a');
    const tie = instantRunoff(['a', 'b', 'z'], [['a'], ['b']], first);
    expect(tie.rounds[0].eliminated).toBe('z');
  });

  it('breaks ties for fewest and final ties with the random source', () => {
    expect(instantRunoff(['a', 'b'], [['a'], ['b']], first).winner).toBe('a');
    expect(instantRunoff(['a', 'b'], [['a'], ['b']], last).winner).toBe('b');
    const fewest = instantRunoff(['a', 'b', 'c'], [['a'], ['a'], ['b'], ['c']], last);
    expect(fewest.rounds[0].eliminated).toBe('c');
  });

  it('has no winner without ballots, or when ballots rank no option left', () => {
    expect(instantRunoff(['a'], [], first)).toEqual({
      winner: null,
      rounds: [{ counts: { a: 0 }, eliminated: null }],
    });
    expect(instantRunoff([], [['a']], first).winner).toBeNull();
  });

  it('orders options by preference for clashes with names already taken', () => {
    const ballots = [
      ['a', 'b'],
      ['a', 'b'],
      ['b', 'c'],
    ];
    expect(preferenceOrder(['a', 'b', 'c', 'd'], ballots, first)).toEqual(['a', 'b', 'c']);
  });

  it('gives a steady stand-in for chance for the live standing', () => {
    const one = steadyRandom('team-1');
    const two = steadyRandom('team-1');
    const values = [one(), one(), one()];
    expect([two(), two(), two()]).toEqual(values);
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
  });
});
