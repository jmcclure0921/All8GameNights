// Quiz Board's action dispatch: who may do what in which phase, rounds, score adjustments,
// mute, and undo across ordinary squares, wager squares, and the final question.
import type { Actor, EventAction, Roster } from '../types.ts';
import {
  finalAdvance,
  finalAnswer,
  finalCountdown,
  finalHostEntry,
  finalLock,
  finalNext,
  finalSettings,
  finalStart,
  finalWager,
  finalWake,
  undoFinal,
} from './final.ts';
import {
  addTeam,
  buzz,
  closePreview,
  continueQuestion,
  mediaQuestion,
  nobody,
  openBuzzers,
  preview,
  rule,
  setPicking,
  show,
  toNextRound,
  undoQuestion,
} from './question.ts';
import { type Ctx, invalidAction, notAllowed, playerTeam, requireTeam, teamIds } from './state.ts';
import type { QuizState } from './types.ts';
import { continueWager, undoWager, wagerRule, wagerShow, wagerStake, wagerTeam } from './wager.ts';

const PLAYER_ACTIONS = new Set(['buzz', 'finalWager', 'finalAnswer', 'finalLock']);
export const MAX_ADJUSTMENT = 100_000;

function requireConfirm(payload: unknown) {
  if ((payload as { confirm?: unknown } | null)?.confirm !== true) {
    invalidAction('Confirm to change rounds.');
  }
}

function startRound(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  if (state.phase === 'check') {
    const teams = teamIds(state, roster);
    const picking = teams.length
      ? teams[Math.min(teams.length - 1, Math.floor(ctx.random() * teams.length))]
      : null;
    return { ...state, phase: 'board', round: 0, picking };
  }
  if (state.phase === 'roundChange' && state.round < ctx.setup.rounds.length) {
    return { ...state, phase: 'board' };
  }
  return invalidAction('There is no round to start now.');
}

function nextRound(state: QuizState, payload: unknown, roster: Roster, ctx: Ctx): QuizState {
  requireConfirm(payload);
  if (state.phase === 'roundChange') return startRound(state, roster, ctx);
  if (state.phase !== 'board') invalidAction('Finish or close the current square first.');
  return toNextRound(state, roster, ctx);
}

function previousRound(state: QuizState, payload: unknown, ctx: Ctx): QuizState {
  requireConfirm(payload);
  if (state.phase !== 'board' && state.phase !== 'roundChange')
    invalidAction('Finish or close the current square first.');
  const target = Math.min(state.round, ctx.setup.rounds.length) - 1;
  if (target < 0) invalidAction('This is the first round.');
  return { ...state, phase: 'board', round: target, preview: null };
}

function adjust(state: QuizState, payload: unknown): QuizState {
  if (state.phase === 'done') invalidAction('The game is over.');
  const raw = (payload ?? {}) as { teamId?: unknown; delta?: unknown };
  const teamId = requireTeam(state, raw.teamId);
  const delta = raw.delta;
  if (
    typeof delta !== 'number' ||
    !Number.isInteger(delta) ||
    delta === 0 ||
    delta % 100 !== 0 ||
    Math.abs(delta) > MAX_ADJUSTMENT
  ) {
    invalidAction('Adjust by a positive or negative multiple of 100.');
  }
  const before = state.scores[teamId] ?? 0;
  const after = Math.max(0, before + delta);
  if (after === before) invalidAction('That team is already at zero.');
  return {
    ...state,
    scores: { ...state.scores, [teamId]: after },
    adjustments: [...state.adjustments, { teamId, delta: after - before }],
  };
}

function undo(state: QuizState): QuizState {
  if (state.phase === 'wager') return undoWager(state);
  if (state.phase === 'final') return undoFinal(state);
  return undoQuestion(state);
}

function hostAction(state: QuizState, action: EventAction, roster: Roster, ctx: Ctx): QuizState {
  const { payload } = action;
  switch (action.type) {
    case 'startRound':
      return startRound(state, roster, ctx);
    case 'preview':
      return preview(state, payload, ctx);
    case 'closePreview':
      return closePreview(state);
    case 'show':
      return show(state, ctx);
    case 'media':
      return mediaQuestion(state, payload, ctx.now);
    case 'openBuzzers':
      return openBuzzers(state);
    case 'addTeam':
      return addTeam(state, payload);
    case 'rule':
      return rule(state, payload, roster);
    case 'nobody':
      return nobody(state);
    case 'undo':
      return undo(state);
    case 'continue':
      if (state.phase === 'wager') return continueWager(state, roster, ctx);
      if (state.phase === 'roundChange') return startRound(state, roster, ctx);
      return continueQuestion(state, roster, ctx);
    case 'setPicking':
      return setPicking(state, payload);
    case 'adjust':
      return adjust(state, payload);
    case 'wagerTeam':
      return wagerTeam(state, payload);
    case 'wagerStake':
      return wagerStake(state, payload);
    case 'wagerShow':
      return wagerShow(state, ctx);
    case 'wagerRule':
      return wagerRule(state, payload);
    case 'nextRound':
      return nextRound(state, payload, roster, ctx);
    case 'previousRound':
      return previousRound(state, payload, ctx);
    case 'finalStart':
      return finalStart(state, roster, ctx);
    case 'finalSettings':
      return finalSettings(state, payload);
    case 'finalAdvance':
      return finalAdvance(state, roster, ctx);
    case 'finalCountdown':
      return finalCountdown(state, ctx);
    case 'finalHostEntry':
      return finalHostEntry(state, payload);
    case 'finalNext':
      return finalNext(state, payload);
    case 'mute': {
      const muted = (payload as { muted?: unknown } | null)?.muted;
      if (typeof muted !== 'boolean') invalidAction('Mute on or off.');
      return muted === state.muted ? state : { ...state, muted };
    }
    default:
      return invalidAction('Unknown action.');
  }
}

export function reduce(
  state: QuizState,
  action: EventAction,
  actor: Actor,
  roster: Roster,
  ctx: Ctx,
): QuizState {
  if (action.type === '@wake') {
    if (actor.role !== 'system') notAllowed('Not allowed.');
    return finalWake(state, roster, ctx);
  }
  if (PLAYER_ACTIONS.has(action.type)) {
    if (actor.role === 'host') notAllowed('The host does not play. Use the host controls.');
    const { participantId, teamId } = playerTeam(actor, roster);
    switch (action.type) {
      case 'buzz':
        return buzz(state, teamId, participantId);
      case 'finalWager':
        return finalWager(state, teamId, participantId, action.payload);
      case 'finalAnswer':
        return finalAnswer(state, teamId, participantId, action.payload);
      default:
        return finalLock(state, teamId, action.payload);
    }
  }
  if (actor.role !== 'host') notAllowed('Only the host can do that.');
  return hostAction(state, action, roster, ctx);
}
