import { describe, expect, it } from 'vitest';
import type { QuizState } from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import { EventError } from '../../../supabase/functions/_shared/events/types.ts';
import {
  as,
  ctx,
  fullSetup,
  host,
  onBoard,
  openQuestion,
  plugin,
  roster,
  run,
  start,
  viewer,
} from './builders';

function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(EventError);
    return (error as EventError).code;
  }
  throw new Error('expected a refusal');
}

describe('Quiz Board play', () => {
  it('opens on the buzzer check: each team buzzes once, and the host starts round 1', async () => {
    const setup = await fullSetup();
    let state = await start(setup);
    expect(state).toMatchObject({ phase: 'check', scores: { red: 0, blue: 0, green: 0 } });
    state = run(state, setup, [
      [as('b1'), 'buzz'],
      [as('b2'), 'buzz'],
      [as('r1'), 'buzz'],
    ]);
    expect(state.checkBuzzed).toEqual(['blue', 'red']);
    state = run(state, setup, [[host, 'startRound']]);
    expect(state.phase).toBe('board');
    expect(state.round).toBe(0);
    expect(['red', 'blue', 'green']).toContain(state.picking);
  });

  it('previews privately, closes without using the question, and shows to the room', async () => {
    const { setup, state } = await onBoard();
    const previewed = run(state, setup, [[host, 'preview', { category: 0, level: 1 }]]);
    expect(previewed.preview).toEqual({ round: 0, category: 0, level: 1 });
    const closed = run(previewed, setup, [[host, 'closePreview']]);
    expect(closed.preview).toBeNull();
    expect(closed.usedItemIds).toEqual([]);
    expect(closed.done).toEqual({});
    const shown = run(previewed, setup, [[host, 'show']]);
    expect(shown.phase).toBe('question');
    expect(shown.question).toMatchObject({ stage: 'shown', buzzes: [], rulings: [] });
    expect(shown.usedItemIds).toEqual([setup.rounds[0].categories[0].squares[0]!.itemId]);
    expect(refusal(() => run(state, setup, [[host, 'preview', { category: 9, level: 1 }]]))).toBe(
      'INVALID_ACTION',
    );
  });

  it('ignores buzzes while buzzers are closed, leaving the state unchanged', async () => {
    const { setup, state } = await onBoard();
    const shown = run(state, setup, [
      [host, 'preview', { category: 0, level: 1 }],
      [host, 'show'],
    ]);
    const pressed = plugin.reduce(
      shown,
      { type: 'buzz', payload: null },
      as('r1'),
      roster(),
      ctx(setup),
    );
    expect(pressed).toBe(shown);
  });

  it('orders teams by first buzz and ignores repeats and wrong teams', async () => {
    const { setup, state } = await openQuestion();
    const buzzed = run(state, setup, [
      [as('b2'), 'buzz'],
      [as('r1'), 'buzz'],
      [as('b1'), 'buzz'],
    ]);
    expect(buzzed.question!.buzzes).toEqual([
      { teamId: 'blue', participantId: 'b2', byHost: false },
      { teamId: 'red', participantId: 'r1', byHost: false },
    ]);
    expect(buzzed.stats.firstBuzzes).toEqual({ b2: 1 });
    const again = plugin.reduce(
      buzzed,
      { type: 'buzz', payload: null },
      as('b1'),
      roster(),
      ctx(setup),
    );
    expect(again).toBe(buzzed);
  });

  it('marks wrong (down to zero), moves to the next team, and right gains the value and closes', async () => {
    const { setup, state } = await openQuestion();
    const start = { ...state, scores: { red: 100, blue: 0, green: 0 } } as QuizState;
    let next = run(start, setup, [
      [as('r2'), 'buzz'],
      [as('g1'), 'buzz'],
      [host, 'rule', { kind: 'wrong' }],
    ]);
    expect(next.scores.red).toBe(0);
    expect(next.question!.rulings[0]).toMatchObject({ teamId: 'red', kind: 'wrong', delta: -100 });
    expect(next.question!.stage).toBe('open');
    // The wrong team cannot buzz again; teams that have not buzzed still can.
    expect(
      plugin.reduce(next, { type: 'buzz', payload: null }, as('r1'), roster(), ctx(setup)),
    ).toBe(next);
    next = run(next, setup, [
      [as('b1'), 'buzz'],
      [host, 'rule', { kind: 'right' }],
    ]);
    expect(next.scores).toEqual({ red: 0, blue: 0, green: 200 });
    expect(next.question!.stage).toBe('closed');
    expect(next.done['0:1:2']).toBe('right');
    expect(next.picking).toBe('green');
    expect(next.stats.steals).toEqual({ green: 1 });
    next = run(next, setup, [[host, 'continue']]);
    expect(next.phase).toBe('board');
    expect(next.question).toBeNull();
  });

  it('lets the host rule on any team in the order but not one outside it', async () => {
    const { setup, state } = await openQuestion();
    const buzzed = run(state, setup, [
      [as('r1'), 'buzz'],
      [as('b1'), 'buzz'],
    ]);
    const ruled = run(buzzed, setup, [[host, 'rule', { kind: 'right', teamId: 'blue' }]]);
    expect(ruled.scores.blue).toBe(200);
    expect(
      refusal(() => run(buzzed, setup, [[host, 'rule', { kind: 'right', teamId: 'green' }]])),
    ).toBe('INVALID_ACTION');
  });

  it('keeps the question open while teams that have not buzzed remain, and closes when every team is wrong', async () => {
    const { setup, state } = await openQuestion();
    let next = run(state, setup, [
      [as('r1'), 'buzz'],
      [host, 'rule', { kind: 'wrong' }],
    ]);
    expect(next.question!.stage).toBe('open');
    next = run(next, setup, [
      [as('b1'), 'buzz'],
      [host, 'rule', { kind: 'wrong' }],
      [as('g1'), 'buzz'],
      [host, 'rule', { kind: 'wrong' }],
    ]);
    expect(next.question!.stage).toBe('closed');
    expect(next.done['0:1:2']).toBe('nobody');
  });

  it('does not let a team with nobody present hold the question open', async () => {
    const { setup, state } = await openQuestion();
    const people = roster({ g1: { left: true }, g2: { left: true } });
    const next = run(
      state,
      setup,
      [
        [as('r1'), 'buzz'],
        [host, 'rule', { kind: 'wrong' }],
        [as('b1'), 'buzz'],
        [host, 'rule', { kind: 'wrong' }],
      ],
      people,
    );
    expect(next.question!.stage).toBe('closed');
  });

  it('adds a team without a working phone to the end of the order', async () => {
    const { setup, state } = await openQuestion();
    const next = run(state, setup, [
      [as('r1'), 'buzz'],
      [host, 'addTeam', { teamId: 'green' }],
    ]);
    expect(next.question!.buzzes[1]).toEqual({
      teamId: 'green',
      participantId: null,
      byHost: true,
    });
    expect(refusal(() => run(next, setup, [[host, 'addTeam', { teamId: 'green' }]]))).toBe(
      'INVALID_ACTION',
    );
  });

  it('closes with "nobody got it" without changing scores or the picking team', async () => {
    const { setup, state } = await openQuestion();
    const next = run(state, setup, [[host, 'nobody']]);
    expect(next.question!.stage).toBe('closed');
    expect(next.scores).toEqual({ red: 0, blue: 0, green: 0 });
    expect(next.picking).toBe('red');
    expect(next.done['0:1:2']).toBe('nobody');
  });

  it('refuses host actions from players, player actions from the host, and anything from viewers', async () => {
    const { setup, state } = await openQuestion();
    expect(refusal(() => run(state, setup, [[as('r1'), 'nobody']]))).toBe('ACTION_NOT_ALLOWED');
    expect(refusal(() => run(state, setup, [[host, 'buzz']]))).toBe('ACTION_NOT_ALLOWED');
    expect(refusal(() => run(state, setup, [[viewer, 'buzz']]))).toBe('ACTION_NOT_ALLOWED');
    expect(refusal(() => run(state, setup, [[host, 'continue']]))).toBe('INVALID_ACTION');
  });

  it('moves the picking team and mutes', async () => {
    const { setup, state } = await onBoard();
    const next = run(state, setup, [
      [host, 'setPicking', { teamId: 'blue' }],
      [host, 'mute', { muted: true }],
    ]);
    expect(next.picking).toBe('blue');
    expect(next.muted).toBe(true);
  });

  it('changes rounds: round change after the last square, lowest team picks, values double', async () => {
    const setup = await fullSetup(undefined, { rounds: 2, wager: null });
    let { state } = await onBoard(setup);
    state = { ...state, scores: { red: 500, blue: 100, green: 300 } };
    // Every square but one is done; playing the last moves to the round change.
    for (let category = 0; category < 3; category += 1) {
      for (let level = 1; level <= 5; level += 1) {
        if (category === 2 && level === 5) continue;
        state.done[`0:${category}:${level}`] = 'nobody';
      }
    }
    state = run(state, setup, [
      [host, 'preview', { category: 2, level: 5 }],
      [host, 'show'],
      [host, 'nobody'],
      [host, 'continue'],
    ]);
    expect(state).toMatchObject({ phase: 'roundChange', round: 1, picking: 'blue' });
    state = run(state, setup, [[host, 'continue']]);
    expect(state.phase).toBe('board');
    state = run(state, setup, [[host, 'previousRound', { confirm: true }]]);
    expect(state).toMatchObject({ phase: 'board', round: 0 });
    expect(refusal(() => run(state, setup, [[host, 'nextRound']]))).toBe('INVALID_ACTION');
    state = run(state, setup, [[host, 'nextRound', { confirm: true }]]);
    expect(state).toMatchObject({ phase: 'roundChange', round: 1 });
    state = run(state, setup, [[host, 'startRound']]);
    // The last round's board: skipping it leads to the final question.
    state = run(state, setup, [[host, 'nextRound', { confirm: true }]]);
    expect(state).toMatchObject({ phase: 'roundChange', round: 2 });
  });

  it('ends after the last round when the final question is off', async () => {
    const setup = await fullSetup(undefined, { rounds: 1, wager: null, final: false });
    const { state } = await onBoard(setup);
    expect(run(state, setup, [[host, 'nextRound', { confirm: true }]]).phase).toBe('done');
  });
});
