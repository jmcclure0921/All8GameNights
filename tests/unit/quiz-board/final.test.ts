import { describe, expect, it } from 'vitest';
import type {
  EntryMode,
  QuizState,
} from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import {
  as,
  ctx,
  fullSetup,
  host,
  onBoard,
  plugin,
  roster,
  run,
  system,
  view,
  viewer,
  NOW,
} from './builders';

const json = (value: unknown) => JSON.stringify(value);

async function finalReady(wagersOn: EntryMode = 'phones', answersOn: EntryMode = 'phones') {
  const setup = await fullSetup(undefined, { rounds: 1, wager: null });
  setup.final.wagersOn = wagersOn;
  setup.final.answersOn = answersOn;
  const { state } = await onBoard(setup);
  const scored = { ...state, scores: { red: 1000, blue: 200, green: 600 } } as QuizState;
  return { setup, state: run(scored, setup, [[host, 'finalStart']]) };
}

describe('Quiz Board final question', () => {
  it('starts on its settings, with the guaranteed stake at the last board’s top value', async () => {
    const { setup, state } = await finalReady();
    expect(state.final).toMatchObject({ stage: 'settings', guaranteedStake: 500 });
    const changed = run(state, setup, [
      [host, 'finalSettings', { guaranteedStake: 800, answersOn: 'inPerson' }],
    ]);
    expect(changed.final).toMatchObject({ guaranteedStake: 800, answersOn: 'inPerson' });
    const shown = run(changed, setup, [[host, 'finalAdvance']]);
    expect(view(shown, setup, viewer).final!.category).toBe('Last Word');
    expect(() => run(shown, setup, [[host, 'finalSettings', { guaranteedStake: 0 }]])).toThrow(
      'fixed',
    );
  });

  it('keeps wagers and typed answers to the team and the host until revealed (phones, phones)', async () => {
    const { setup, state } = await finalReady();
    let next = run(state, setup, [
      [host, 'finalAdvance'],
      [as('r1'), 'finalWager', { wager: 700 }],
      [as('r2'), 'finalWager', { wager: 900 }],
      [as('b1'), 'finalWager', { wager: 500 }],
      [as('b2'), 'finalLock', { what: 'wager', locked: true }],
    ]);
    expect(next.final!.entries.red).toMatchObject({ wager: 900, lastEditedBy: 'r2' });
    expect(view(next, setup, as('r1')).final!.entries).toEqual({ red: next.final!.entries.red });
    expect(json(view(next, setup, as('b1')).final)).not.toContain('900');
    expect(json(view(next, setup, viewer).final)).not.toContain('900');
    expect(view(next, setup, viewer).final!.teams.blue).toMatchObject({
      wagerEntered: true,
      wagerLocked: true,
    });
    expect(view(next, setup, host).final!.entries!.red.wager).toBe(900);
    // Limits: up to the larger of the score and the guaranteed stake; locked is frozen.
    expect(() => run(next, setup, [[as('g1'), 'finalWager', { wager: 700 }]])).toThrow('0 to 600');
    expect(() => run(next, setup, [[as('b1'), 'finalWager', { wager: 100 }]])).toThrow('locked');
    expect(() =>
      run(next, setup, [[as('g1'), 'finalLock', { what: 'wager', locked: true }]]),
    ).toThrow('first');
    // The question: used from now; answers typed, an empty one cannot lock.
    next = run(next, setup, [
      [host, 'finalAdvance'],
      [as('r1'), 'finalAnswer', { answer: '  Our   answer ' }],
      [as('r1'), 'finalLock', { what: 'answer', locked: true }],
      [as('g2'), 'finalAnswer', { answer: 'A guess' }],
    ]);
    expect(next.usedItemIds).toEqual([setup.final.square!.itemId]);
    expect(next.final!.entries.red.answer).toBe('Our answer');
    expect(() =>
      run(next, setup, [[as('b1'), 'finalLock', { what: 'answer', locked: true }]]),
    ).toThrow('first');
    expect(json(view(next, setup, viewer))).not.toContain('A guess');
    expect(json(view(next, setup, viewer))).not.toContain(setup.final.square!.answer);
    expect(plugin.attention!(next, roster())).toMatchObject({ teamIds: ['blue', 'green'] });
  });

  it('closes a phone step when the last 20 seconds run out', async () => {
    const { setup, state } = await finalReady();
    let next = run(state, setup, [
      [host, 'finalAdvance'],
      [host, 'finalCountdown'],
    ]);
    const deadline = new Date(NOW.getTime() + 20_000);
    expect(plugin.wakeAt!(next)).toEqual(deadline);
    const early = plugin.reduce(
      next,
      { type: '@wake', payload: null },
      system,
      roster(),
      ctx(setup, new Date(deadline.getTime() - 1)),
    );
    expect(early).toBe(next);
    next = run(next, setup, [[system, '@wake', undefined, deadline]]);
    expect(next.final!.stage).toBe('answers');
    expect(plugin.wakeAt!(next)).toBeNull();
  });

  it('reveals from the lowest score up: answer, ruling, then wager and score; undo before the next team', async () => {
    const { setup, state } = await finalReady();
    let next = run(state, setup, [
      [host, 'finalAdvance'],
      [as('r1'), 'finalWager', { wager: 1000 }],
      [as('b1'), 'finalWager', { wager: 200 }],
      [host, 'finalAdvance'],
      [as('r1'), 'finalAnswer', { answer: 'Right one' }],
      [as('b1'), 'finalAnswer', { answer: 'Blue try' }],
      [host, 'finalAdvance'],
    ]);
    expect(next.final!.order).toEqual(['blue', 'green', 'red']);
    expect(view(next, setup, viewer).final!.revealed).toEqual({
      blue: { answer: 'Blue try', ruling: null, wager: null, delta: null },
    });
    next = run(next, setup, [[host, 'finalNext', { kind: 'right' }]]);
    expect(view(next, setup, viewer).final!.revealed.blue).toMatchObject({
      ruling: 'right',
      wager: null,
    });
    next = run(next, setup, [[host, 'finalNext']]);
    expect(next.scores.blue).toBe(400);
    expect(view(next, setup, viewer).final!.revealed.blue).toEqual({
      answer: 'Blue try',
      ruling: 'right',
      wager: 200,
      delta: 200,
    });
    next = run(next, setup, [[host, 'undo']]);
    expect(next.scores.blue).toBe(200);
    expect(next.final!.step).toBe('answer');
    next = run(next, setup, [
      [host, 'finalNext', { kind: 'wrong' }],
      [host, 'finalNext'],
      [host, 'finalNext'],
    ]);
    expect(next.scores.blue).toBe(0);
    // Green typed nothing: it cannot be marked right, and its missing wager is zero.
    expect(() => run(next, setup, [[host, 'finalNext', { kind: 'right' }]])).toThrow('no answer');
    next = run(next, setup, [
      [host, 'finalNext', { kind: 'wrong' }],
      [host, 'finalNext'],
      [host, 'finalNext'],
    ]);
    expect(next.scores.green).toBe(600);
    expect(() => run(next, setup, [[host, 'undo']])).toThrow('no ruling');
    next = run(next, setup, [
      [host, 'finalNext', { kind: 'right' }],
      [host, 'finalNext'],
      [host, 'finalNext'],
    ]);
    expect(next.scores.red).toBe(2000);
    expect(next.phase).toBe('done');
    expect(view(next, setup, viewer).recap).toMatchObject({
      winners: ['red'],
      biggestStake: { teamId: 'red', stake: 1000 },
    });
  });

  for (const [wagersOn, answersOn] of [
    ['inPerson', 'inPerson'],
    ['inPerson', 'phones'],
    ['phones', 'inPerson'],
  ] as [EntryMode, EntryMode][]) {
    it(`takes wagers ${wagersOn === 'phones' ? 'on phones' : 'in person'} and answers ${answersOn === 'phones' ? 'on phones' : 'in person'}`, async () => {
      const { setup, state } = await finalReady(wagersOn, answersOn);
      let next = run(state, setup, [[host, 'finalAdvance']]);
      if (wagersOn === 'inPerson') {
        expect(() => run(next, setup, [[as('r1'), 'finalWager', { wager: 100 }]])).toThrow(
          'written down',
        );
        expect(() => run(next, setup, [[host, 'finalCountdown']])).toThrow();
        expect(plugin.attention!(next, roster())).toBeNull();
      } else {
        next = run(next, setup, [[as('r1'), 'finalWager', { wager: 300 }]]);
      }
      next = run(next, setup, [[host, 'finalAdvance']]);
      if (answersOn === 'inPerson') {
        expect(() => run(next, setup, [[as('r1'), 'finalAnswer', { answer: 'x' }]])).toThrow(
          'written down',
        );
      } else {
        next = run(next, setup, [[as('r1'), 'finalAnswer', { answer: 'Typed' }]]);
      }
      next = run(next, setup, [[host, 'finalAdvance']]);
      // Red reveals last; in person the host enters its wager at the reveal.
      for (let team = 0; team < 2; team += 1) {
        next = run(next, setup, [
          [host, 'finalNext', { kind: 'wrong' }],
          [host, 'finalNext'],
          [host, 'finalNext'],
        ]);
      }
      if (wagersOn === 'inPerson')
        next = run(next, setup, [[host, 'finalHostEntry', { teamId: 'red', wager: 400 }]]);
      next = run(next, setup, [
        [host, 'finalNext', { kind: 'right' }],
        [host, 'finalNext'],
      ]);
      expect(next.scores.red).toBe(1000 + (wagersOn === 'inPerson' ? 400 : 300));
      expect(view(next, setup, viewer).final!.revealed.red.answer).toBe(
        answersOn === 'phones' ? 'Typed' : null,
      );
    });
  }

  it('lets the host enter for a team without a phone, and is refused before the last round', async () => {
    const { setup, state } = await finalReady();
    const next = run(state, setup, [
      [host, 'finalAdvance'],
      [host, 'finalHostEntry', { teamId: 'green', wager: 600 }],
      [host, 'finalAdvance'],
      [host, 'finalHostEntry', { teamId: 'green', answer: 'Said aloud' }],
    ]);
    expect(next.final!.entries.green).toMatchObject({
      wager: 600,
      answer: 'Said aloud',
      lastEditedBy: 'host',
    });
    const twoRounds = await fullSetup(undefined, { rounds: 2 });
    const { state: early } = await onBoard(twoRounds);
    expect(() => run(early, twoRounds, [[host, 'finalStart']])).toThrow('after the last round');
  });
});
