import { describe, expect, it } from 'vitest';
import type { QuizState } from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import { as, host, openQuestion, run, view, viewer } from './builders';

describe('Quiz Board corrections', () => {
  it('undoes rulings one at a time, restoring exact scores including the zero floor', async () => {
    const { setup, state } = await openQuestion();
    const before = { ...state, scores: { red: 100, blue: 600, green: 0 } } as QuizState;
    let next = run(before, setup, [
      [as('r1'), 'buzz'],
      [as('b1'), 'buzz'],
      [host, 'rule', { kind: 'wrong' }],
      [host, 'rule', { kind: 'right' }],
    ]);
    expect(next.scores).toEqual({ red: 0, blue: 800, green: 0 });
    expect(next.picking).toBe('blue');
    next = run(next, setup, [[host, 'undo']]);
    expect(next.scores).toEqual({ red: 0, blue: 600, green: 0 });
    expect(next.picking).toBe('red');
    // The answer was shown: buzzers do not reopen.
    expect(next.question!.stage).toBe('rerule');
    expect(next.done).toEqual({});
    next = run(next, setup, [[host, 'undo']]);
    expect(next.scores).toEqual({ red: 100, blue: 600, green: 0 });
    expect(next.question!.rulings).toEqual([]);
    expect(next.question!.stage).toBe('rerule');
    expect(view(next, setup, viewer).question!.answering).toBe('red');
    // Re-rule among the teams in the order, or nobody got it.
    next = run(next, setup, [[host, 'rule', { kind: 'right', teamId: 'red' }]]);
    expect(next.scores.red).toBe(300);
    expect(next.question!.stage).toBe('closed');
  });

  it('closes a rerule question when every team in the order is marked wrong', async () => {
    const { setup, state } = await openQuestion();
    let next = run(state, setup, [
      [as('r1'), 'buzz'],
      [host, 'rule', { kind: 'right' }],
      [host, 'undo'],
      [host, 'rule', { kind: 'wrong' }],
    ]);
    expect(next.question!.stage).toBe('closed');
    expect(next.done['0:1:2']).toBe('nobody');
    next = run(next, setup, [[host, 'undo']]);
    expect(next.question!.stage).toBe('rerule');
  });

  it('can undo the last question from the board until the next square is shown', async () => {
    const { setup, state } = await openQuestion();
    let next = run(state, setup, [
      [as('g1'), 'buzz'],
      [host, 'rule', { kind: 'right' }],
      [host, 'continue'],
    ]);
    expect(next.phase).toBe('board');
    const undone = run(next, setup, [[host, 'undo']]);
    expect(undone.phase).toBe('question');
    expect(undone.scores.green).toBe(0);
    expect(undone.question!.stage).toBe('rerule');
    next = run(next, setup, [
      [host, 'preview', { category: 0, level: 1 }],
      [host, 'show'],
    ]);
    expect(() => run(next, setup, [[host, 'undo']])).toThrow('no ruling to undo');
  });

  it('adjusts any team by a multiple of 100, never below zero, and shows it', async () => {
    const { setup, state } = await openQuestion();
    let next = run(state, setup, [[host, 'adjust', { teamId: 'blue', delta: 300 }]]);
    expect(next.scores.blue).toBe(300);
    expect(view(next, setup, viewer).lastAdjustment).toEqual({
      teamId: 'blue',
      delta: 300,
      count: 1,
    });
    next = run(next, setup, [[host, 'adjust', { teamId: 'blue', delta: -500 }]]);
    expect(next.scores.blue).toBe(0);
    expect(next.adjustments[1]).toEqual({ teamId: 'blue', delta: -300 });
    for (const delta of [0, 150, 'x']) {
      expect(() =>
        run(next, setup, [
          [host, 'adjust', { teamId: 'blue', delta: 100 }],
          [host, 'adjust', { teamId: 'red', delta }],
        ]),
      ).toThrow();
    }
    expect(() =>
      run({ ...next, phase: 'done' }, setup, [[host, 'adjust', { teamId: 'red', delta: 100 }]]),
    ).toThrow('The game is over.');
  });
});
