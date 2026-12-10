import { describe, expect, it } from 'vitest';
import type {
  QuizSetup,
  QuizView,
} from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import { as, host, onBoard, openQuestion, plugin, roster, run, view, viewer } from './builders';

const json = (value: unknown) => JSON.stringify(value);

/** Every question and answer text on the boards and the final. */
function secrets(setup: QuizSetup) {
  const squares = setup.rounds.flatMap((round) =>
    round.categories.flatMap((category) => category.squares),
  );
  return [...squares, setup.final.square].flatMap((square) =>
    square ? [square.question, square.answer] : [],
  );
}

describe('Quiz Board projections', () => {
  it('shows everyone the board, scores, and picking team, and only the host the questions and wager squares', async () => {
    const { setup, state } = await onBoard();
    const shared = view(state, setup, viewer);
    expect(shared.board).toEqual({
      categories: ['Rivers', 'Kitchen Science', 'Board Games'],
      values: [100, 200, 300, 400, 500],
      done: [Array(5).fill(null), Array(5).fill(null), Array(5).fill(null)],
    });
    expect(shared.teams.map((team) => [team.name, team.score])).toEqual([
      ['Red Kites', 0],
      ['Blue Herons', 0],
      ['Green Otters', 0],
    ]);
    expect(shared.picking).toBe('red');
    for (const text of secrets(setup)) expect(json(shared)).not.toContain(text);
    expect(shared.wager).toBeNull();
    expect(shared.host).toBeUndefined();
    expect(json(shared)).not.toContain('"wager":true');
    const mine = view(state, setup, as('r1'));
    expect(mine.myTeamId).toBe('red');
    for (const text of secrets(setup)) expect(json(mine)).not.toContain(text);
    const hosting = view(state, setup, host);
    expect(hosting.host!.boards[0].squares[0][4]).toMatchObject({ wager: true });
    expect(hosting.host!.boards[0].squares[0][0].answer).toBe(
      setup.rounds[0].categories[0].squares[0]!.answer,
    );
  });

  it('keeps a preview with the host', async () => {
    const { setup, state } = await onBoard();
    const previewed = run(state, setup, [[host, 'preview', { category: 0, level: 3 }]]);
    const square = setup.rounds[0].categories[0].squares[2]!;
    expect(json(view(previewed, setup, viewer))).not.toContain(square.question);
    expect(json(view(previewed, setup, as('b1')))).not.toContain(square.question);
    expect(view(previewed, setup, host).host!.preview).toMatchObject({
      question: square.question,
      answer: square.answer,
      value: 300,
      wager: false,
    });
  });

  it('shows an open question to all, its answer to the host until it closes, then to all', async () => {
    const { setup, state } = await openQuestion();
    const square = setup.rounds[0].categories[1].squares[1]!;
    const buzzed = run(state, setup, [
      [as('b1'), 'buzz'],
      [as('r2'), 'buzz'],
    ]);
    for (const actor of [viewer, as('b1'), as('g2')]) {
      const seen = view(buzzed, setup, actor);
      expect(seen.question).toMatchObject({
        text: square.question,
        category: 'Kitchen Science',
        value: 200,
        stage: 'open',
        answering: 'blue',
        answer: null,
      });
      expect(seen.question!.buzzes.map((entry) => entry.participantId)).toEqual(['b1', 'r2']);
      expect(json(seen)).not.toContain(square.answer);
    }
    expect(view(buzzed, setup, host).question!.answer).toBe(square.answer);
    const ruled = run(buzzed, setup, [[host, 'rule', { kind: 'wrong' }]]);
    expect(view(ruled, setup, viewer).question).toMatchObject({
      answering: 'red',
      wrong: ['blue'],
      answer: null,
    });
    const closed = run(ruled, setup, [[host, 'rule', { kind: 'right' }]]);
    expect(view(closed, setup, viewer).question!.answer).toBe(square.answer);
  });

  it('gives every onlooker the same public view, and players only their team on top of it', async () => {
    const { setup, state } = await openQuestion();
    const shared = view(state, setup, viewer);
    expect(view(state, setup, { role: 'viewer', participantId: 'someone' })).toEqual(shared);
    const { myTeamId, role, ...rest } = view(state, setup, as('g1')) as QuizView;
    expect(role).toBe('player');
    expect(myTeamId).toBe('green');
    expect({ ...rest, role: 'viewer' }).toEqual(shared);
  });

  it('marks teams without a working phone for the host', async () => {
    const { setup, state } = await onBoard();
    const people = roster({ g1: { hasDevice: false }, g2: { left: true } });
    expect(
      plugin.view(state, host, people, {
        config: plugin.defaultConfig,
        setup,
        now: new Date(),
        random: Math.random,
      }).host!.noPhone,
    ).toEqual(['green']);
    expect(
      view(state, setup, viewer, people).teams.find((team) => team.id === 'green')!.canBuzz,
    ).toBe(false);
  });

  it('broadcasts no text, answers, wagers, or files', async () => {
    const { setup, state } = await openQuestion();
    const live = json(plugin.broadcast!(state, roster()));
    for (const text of secrets(setup)) expect(live).not.toContain(text);
    expect(live).not.toContain('$file');
  });
});
