// Ordinary squares: the buzzer check, preview, show, buzzers, rulings with the zero floor,
// undo over the ruling log, Continue, the picking team, and media playback.
import type { Roster } from '../types.ts';
import { isWagerSquare, squareAt, squareValue } from './setup.ts';
import {
  applyDelta,
  type Ctx,
  invalidAction,
  lowestTeam,
  requireTeam,
  roundComplete,
  squareKey,
  teamsThatCanBuzz,
} from './state.ts';
import type { Playback, QuestionState, QuizState, Ruling, SquareRef } from './types.ts';

export function wrongTeams(question: QuestionState): string[] {
  return question.rulings
    .filter((ruling) => ruling.kind === 'wrong' && ruling.teamId)
    .map((ruling) => ruling.teamId as string);
}

/** The team whose turn it is: the first in the order not yet marked wrong. */
export function answeringTeam(question: QuestionState): string | null {
  if (question.stage !== 'open' && question.stage !== 'rerule') return null;
  const wrong = wrongTeams(question);
  return question.buzzes.find((buzz) => !wrong.includes(buzz.teamId))?.teamId ?? null;
}

export function valueOf(ref: SquareRef): number {
  return squareValue(ref.round, ref.level);
}

/** Playback for a question's sound or video; null for none or a picture. */
export function playbackFor(media: { kind: string } | undefined): Playback | null {
  return media && media.kind !== 'image' ? { playing: false, startedAt: null, offset: 0 } : null;
}

/** Play, pause, or restart on the server's clock, so every display stays in step. */
export function changePlayback(playback: Playback | null, op: unknown, now: Date): Playback {
  if (!playback) invalidAction('This question has no sound or video.');
  const at = now.toISOString();
  const elapsed =
    playback.playing && playback.startedAt
      ? (now.getTime() - Date.parse(playback.startedAt)) / 1000
      : 0;
  switch (op) {
    case 'play':
      return playback.playing
        ? playback
        : { playing: true, startedAt: at, offset: playback.offset };
    case 'pause':
      return playback.playing
        ? { playing: false, startedAt: null, offset: Math.max(0, playback.offset + elapsed) }
        : playback;
    case 'restart':
      return { playing: true, startedAt: at, offset: 0 };
    default:
      return invalidAction('Choose play, pause, or restart.');
  }
}

export function readRef(state: QuizState, payload: unknown, ctx: Ctx): SquareRef {
  const raw = (payload ?? {}) as { category?: unknown; level?: unknown };
  const ref = { round: state.round, category: raw.category as number, level: raw.level as number };
  if (
    !Number.isInteger(ref.category) ||
    !Number.isInteger(ref.level) ||
    !squareAt(ctx.setup, ref)
  ) {
    invalidAction('Choose a square on this board.');
  }
  return ref;
}

export function preview(state: QuizState, payload: unknown, ctx: Ctx): QuizState {
  if (state.phase !== 'board') invalidAction('Go back to the board first.');
  const ref = readRef(state, payload, ctx);
  if (squareKey(ref) in state.done) invalidAction('That square has been played.');
  return { ...state, preview: ref };
}

export function closePreview(state: QuizState): QuizState {
  if (!state.preview) invalidAction('No square is open.');
  return { ...state, preview: null };
}

/** Shows the previewed square to the room. A wager square starts its own sequence. */
export function show(state: QuizState, ctx: Ctx): QuizState {
  if (state.phase !== 'board' || !state.preview) invalidAction('Open a square first.');
  const ref = state.preview;
  const square = squareAt(ctx.setup, ref);
  if (!square) invalidAction('That square is empty.');
  const base = { ...state, preview: null, lastQuestion: null };
  if (isWagerSquare(ctx.setup, ref)) {
    return {
      ...base,
      phase: 'wager',
      wager: {
        ref,
        stage: 'category',
        teamId: state.picking,
        stake: null,
        ruling: null,
        media: playbackFor(square.media),
      },
    };
  }
  return {
    ...base,
    phase: 'question',
    question: { ref, stage: 'shown', buzzes: [], rulings: [], media: playbackFor(square.media) },
    usedItemIds: state.usedItemIds.includes(square.itemId)
      ? state.usedItemIds
      : [...state.usedItemIds, square.itemId],
  };
}

function current(state: QuizState): QuestionState {
  if (state.phase !== 'question' || !state.question) invalidAction('No question is showing.');
  return state.question;
}

export function openBuzzers(state: QuizState): QuizState {
  const question = current(state);
  if (question.stage !== 'shown')
    invalidAction('Buzzers can be opened once, after showing the question.');
  return { ...state, question: { ...question, stage: 'open' } };
}

/**
 * A buzz. Counts only on the buzzer check (once a team) or while buzzers are open (a team's
 * first buzz, unless it was marked wrong); anything else leaves the state unchanged.
 */
export function buzz(state: QuizState, teamId: string, participantId: string): QuizState {
  if (state.phase === 'check') {
    return state.checkBuzzed.includes(teamId)
      ? state
      : { ...state, checkBuzzed: [...state.checkBuzzed, teamId] };
  }
  const question = state.question;
  if (state.phase !== 'question' || !question || question.stage !== 'open') return state;
  if (question.buzzes.some((entry) => entry.teamId === teamId)) return state;
  if (wrongTeams(question).includes(teamId)) return state;
  const first = question.buzzes.length === 0;
  return {
    ...state,
    question: {
      ...question,
      buzzes: [...question.buzzes, { teamId, participantId, byHost: false }],
    },
    stats: first
      ? {
          ...state.stats,
          firstBuzzes: {
            ...state.stats.firstBuzzes,
            [participantId]: (state.stats.firstBuzzes[participantId] ?? 0) + 1,
          },
        }
      : state.stats,
  };
}

/** The host puts a team without a working phone at the end of the order. */
export function addTeam(state: QuizState, payload: unknown): QuizState {
  const question = current(state);
  if (question.stage !== 'open') invalidAction('Open buzzers first.');
  const teamId = requireTeam(state, (payload as { teamId?: unknown } | null)?.teamId);
  if (question.buzzes.some((entry) => entry.teamId === teamId))
    invalidAction('That team is already in the order.');
  if (wrongTeams(question).includes(teamId))
    invalidAction('That team was marked wrong on this question.');
  return {
    ...state,
    question: {
      ...question,
      buzzes: [...question.buzzes, { teamId, participantId: null, byHost: true }],
    },
  };
}

/** Closes the question when no team is left that could still answer. */
function closeIfNobodyLeft(state: QuizState, roster: Roster): QuizState {
  const question = state.question as QuestionState;
  if (question.stage !== 'open' && question.stage !== 'rerule') return state;
  const wrong = wrongTeams(question);
  const inOrder = question.buzzes.map((entry) => entry.teamId);
  const candidates =
    question.stage === 'open'
      ? new Set([...teamsThatCanBuzz(roster), ...inOrder])
      : new Set(inOrder);
  const left = [...candidates].filter((id) => id in state.scores && !wrong.includes(id));
  if (left.length > 0) return state;
  return {
    ...state,
    question: { ...question, stage: 'closed' },
    done: { ...state.done, [squareKey(question.ref)]: 'nobody' },
  };
}

export function rule(state: QuizState, payload: unknown, roster: Roster): QuizState {
  const question = current(state);
  if (question.stage !== 'open' && question.stage !== 'rerule')
    invalidAction('There is nothing to rule on now.');
  const raw = (payload ?? {}) as { kind?: unknown; teamId?: unknown };
  if (raw.kind !== 'right' && raw.kind !== 'wrong')
    invalidAction('Mark the answer right or wrong.');
  const teamId =
    raw.teamId === undefined || raw.teamId === null ? answeringTeam(question) : raw.teamId;
  if (typeof teamId !== 'string' || !question.buzzes.some((entry) => entry.teamId === teamId)) {
    invalidAction('Choose a team in the buzz order.');
  }
  if (wrongTeams(question).includes(teamId)) invalidAction('That team was already marked wrong.');
  const value = valueOf(question.ref);
  const { scores, applied } = applyDelta(
    state.scores,
    teamId,
    raw.kind === 'right' ? value : -value,
  );
  const steal = raw.kind === 'right' && wrongTeams(question).length > 0;
  const ruling: Ruling = {
    teamId,
    kind: raw.kind,
    delta: applied,
    pickingBefore: state.picking,
    ...(steal ? { steal } : {}),
  };
  const next: QuizState = {
    ...state,
    scores,
    question: { ...question, rulings: [...question.rulings, ruling] },
  };
  if (raw.kind === 'right') {
    return {
      ...next,
      picking: teamId,
      question: { ...(next.question as QuestionState), stage: 'closed' },
      done: { ...state.done, [squareKey(question.ref)]: 'right' },
      stats: steal
        ? {
            ...state.stats,
            steals: { ...state.stats.steals, [teamId]: (state.stats.steals[teamId] ?? 0) + 1 },
          }
        : state.stats,
    };
  }
  return closeIfNobodyLeft(next, roster);
}

export function nobody(state: QuizState): QuizState {
  const question = current(state);
  if (question.stage === 'closed') invalidAction('This question has closed.');
  return {
    ...state,
    question: {
      ...question,
      stage: 'closed',
      rulings: [
        ...question.rulings,
        { teamId: null, kind: 'nobody', delta: 0, pickingBefore: state.picking },
      ],
    },
    done: { ...state.done, [squareKey(question.ref)]: 'nobody' },
  };
}

/** Re-checks an open question after a player left: a team with nobody left cannot hold it open. */
export function settleAfterLeaving(state: QuizState, roster: Roster): QuizState {
  if (state.phase !== 'question' || !state.question) return state;
  return closeIfNobodyLeft(state, roster);
}

/**
 * Undoes the most recent ruling on the current question, or on the last one until the next
 * square is shown. Scores go back by exactly what was applied. A question whose answer was
 * shown never reopens buzzers: it goes to `rerule`.
 */
export function undoQuestion(state: QuizState): QuizState {
  let base = state;
  if (
    state.phase !== 'question' &&
    state.lastQuestion &&
    ['board', 'roundChange', 'done'].includes(state.phase)
  ) {
    base = {
      ...state,
      phase: 'question',
      round: state.lastQuestion.ref.round,
      question: state.lastQuestion,
      lastQuestion: null,
      preview: null,
    };
  }
  const question = base.question;
  if (base.phase !== 'question' || !question || question.rulings.length === 0) {
    invalidAction('There is no ruling to undo.');
  }
  const ruling = question.rulings[question.rulings.length - 1];
  let scores = base.scores;
  if (ruling.teamId && ruling.delta !== 0) {
    scores = { ...scores, [ruling.teamId]: (scores[ruling.teamId] ?? 0) - ruling.delta };
  }
  const done = { ...base.done };
  delete done[squareKey(question.ref)];
  const stats =
    ruling.steal && ruling.teamId
      ? {
          ...base.stats,
          steals: {
            ...base.stats.steals,
            [ruling.teamId]: Math.max(0, (base.stats.steals[ruling.teamId] ?? 0) - 1),
          },
        }
      : base.stats;
  return {
    ...base,
    scores,
    done,
    stats,
    picking: ruling.pickingBefore !== undefined ? ruling.pickingBefore : base.picking,
    question: {
      ...question,
      rulings: question.rulings.slice(0, -1),
      stage: question.stage === 'closed' || question.stage === 'rerule' ? 'rerule' : question.stage,
    },
  };
}

/** After a square: back to the board, or on to the next round, the final, or the end. */
export function afterSquare(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  if (!roundComplete(state, ctx.setup, state.round)) return { ...state, phase: 'board' };
  return toNextRound(state, roster, ctx);
}

export function toNextRound(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  const next = state.round + 1;
  const base = { ...state, preview: null };
  if (next < ctx.setup.rounds.length) {
    return { ...base, phase: 'roundChange', round: next, picking: lowestTeam(state, roster) };
  }
  if (ctx.setup.final.on && ctx.setup.final.square) {
    return { ...base, phase: 'roundChange', round: ctx.setup.rounds.length };
  }
  return { ...base, phase: 'done' };
}

export function continueQuestion(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  const question = current(state);
  if (question.stage !== 'closed') invalidAction('Rule on the question first.');
  return afterSquare({ ...state, question: null, lastQuestion: question }, roster, ctx);
}

export function setPicking(state: QuizState, payload: unknown): QuizState {
  if (state.phase !== 'board' && state.phase !== 'roundChange')
    invalidAction('The picking team is set on the board.');
  return {
    ...state,
    picking: requireTeam(state, (payload as { teamId?: unknown } | null)?.teamId),
  };
}

export function mediaQuestion(state: QuizState, payload: unknown, now: Date): QuizState {
  const op = (payload as { op?: unknown } | null)?.op;
  if (state.phase === 'question' && state.question) {
    return {
      ...state,
      question: { ...state.question, media: changePlayback(state.question.media, op, now) },
    };
  }
  if (
    state.phase === 'wager' &&
    state.wager &&
    (state.wager.stage === 'question' || state.wager.stage === 'result')
  ) {
    return {
      ...state,
      wager: { ...state.wager, media: changePlayback(state.wager.media, op, now) },
    };
  }
  if (
    state.phase === 'final' &&
    state.final &&
    ['answers', 'reveal', 'done'].includes(state.final.stage)
  ) {
    return {
      ...state,
      final: { ...state.final, media: changePlayback(state.final.media, op, now) },
    };
  }
  return invalidAction('No sound or video is showing.');
}
