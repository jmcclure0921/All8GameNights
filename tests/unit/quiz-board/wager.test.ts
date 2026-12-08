import { describe, expect, it } from 'vitest';
import type { QuizState } from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import { as, ctx, host, onBoard, plugin, roster, run, view, viewer } from './builders';

const json = (value: unknown) => JSON.stringify(value);

async function wagerShown() {
  const { setup, state } = await onBoard();
  const scored = { ...state, scores: { red: 1200, blue: 300, green: 0 } } as QuizState;
  // The wager square is the first category's level 5.
  return {
    setup,
    state: run(scored, setup, [
      [host, 'preview', { category: 0, level: 5 }],
      [host, 'show'],
    ]),
  };
}

describe('Quiz Board wager squares', () => {
  it('shows the category without the question, keeps buzzers closed, and pre-selects the picking team', async () => {
    const { setup, state } = await wagerShown();
    const square = setup.rounds[0].categories[0].squares[4]!;
    expect(state.phase).toBe('wager');
    expect(state.wager).toMatchObject({ stage: 'category', teamId: 'red', stake: null });
    expect(state.usedItemIds).toEqual([]);
    const shared = view(state, setup, viewer);
    expect(shared.wager).toMatchObject({
      category: 'Rivers',
      teamId: 'red',
      text: null,
      answer: null,
    });
    expect(json(shared)).not.toContain(square.question);
    expect(
      plugin.reduce(state, { type: 'buzz', payload: null }, as('b1'), roster(), ctx(setup)),
    ).toBe(state);
  });

  it('limits the stake to 100 up to the larger of the score and the board’s top value', async () => {
    const { setup, state } = await wagerShown();
    const red = run(state, setup, [[host, 'wagerTeam', { teamId: 'red' }]]);
    expect(view(red, setup, viewer).wager!.range).toEqual({ min: 100, max: 1200 });
    const blue = run(state, setup, [[host, 'wagerTeam', { teamId: 'blue' }]]);
    expect(view(blue, setup, viewer).wager!.range).toEqual({ min: 100, max: 500 });
    for (const stake of [0, 50, 550, 600]) {
      expect(() => run(blue, setup, [[host, 'wagerStake', { stake }]])).toThrow('multiple of 100');
    }
    expect(run(blue, setup, [[host, 'wagerStake', { stake: 500 }]]).wager!.stake).toBe(500);
  });

  it('runs category, team, stake, question, result; only the wagering team’s score moves', async () => {
    const { setup, state } = await wagerShown();
    const square = setup.rounds[0].categories[0].squares[4]!;
    let next = run(state, setup, [
      [host, 'wagerTeam', { teamId: 'blue' }],
      [host, 'wagerStake', { stake: 500 }],
      [host, 'wagerShow'],
    ]);
    expect(next.usedItemIds).toEqual([square.itemId]);
    expect(view(next, setup, as('g1')).wager!.text).toBe(square.question);
    expect(view(next, setup, as('g1')).wager!.answer).toBeNull();
    next = run(next, setup, [[host, 'wagerRule', { kind: 'wrong' }]]);
    expect(next.scores).toEqual({ red: 1200, blue: 0, green: 0 });
    expect(next.wager!.ruling).toMatchObject({ kind: 'wrong', delta: -300 });
    expect(view(next, setup, viewer).wager!.answer).toBe(square.answer);
    next = run(next, setup, [[host, 'undo']]);
    expect(next.scores.blue).toBe(300);
    next = run(next, setup, [[host, 'wagerRule', { kind: 'right' }]]);
    expect(next.scores).toEqual({ red: 1200, blue: 800, green: 0 });
    expect(next.picking).toBe('blue');
    expect(next.stats.biggestStake).toEqual({ teamId: 'blue', stake: 500 });
    next = run(next, setup, [[host, 'continue']]);
    expect(next.phase).toBe('board');
    expect(next.done['0:0:5']).toBe('wager');
  });
});
