// Wager squares: no buzzers. Category, then the team (the picking team pre-selected), its
// stake within limits, the question, and the result. Only the wagering team's score moves.
import type { Roster } from '../types.ts';
import { afterSquare } from './question.ts';
import { squareAt, topValue } from './setup.ts';
import { applyDelta, type Ctx, invalidAction, requireTeam, squareKey } from './state.ts';
import type { QuizState, WagerState } from './types.ts';

/** The stake a team may make: 100 up to the larger of its score and the board's top value. */
export function stakeRange(state: QuizState, teamId: string, round: number) {
  return { min: 100, max: Math.max(state.scores[teamId] ?? 0, topValue(round)) };
}

function current(state: QuizState, stages: WagerState['stage'][], message: string): WagerState {
  if (state.phase !== 'wager' || !state.wager || !stages.includes(state.wager.stage))
    invalidAction(message);
  return state.wager;
}

export function wagerTeam(state: QuizState, payload: unknown): QuizState {
  const wager = current(
    state,
    ['category', 'team', 'stake'],
    'The team is chosen before the question is shown.',
  );
  const teamId = requireTeam(state, (payload as { teamId?: unknown } | null)?.teamId);
  return { ...state, wager: { ...wager, teamId, stage: 'team', stake: null } };
}

export function wagerStake(state: QuizState, payload: unknown): QuizState {
  const wager = current(state, ['team', 'stake'], 'Confirm the team first.');
  const stake = (payload as { stake?: unknown } | null)?.stake;
  const { min, max } = stakeRange(state, wager.teamId as string, wager.ref.round);
  if (
    typeof stake !== 'number' ||
    !Number.isInteger(stake) ||
    stake % 100 !== 0 ||
    stake < min ||
    stake > max
  ) {
    invalidAction(`The stake must be a multiple of 100 from ${min} to ${max}.`);
  }
  return { ...state, wager: { ...wager, stake, stage: 'stake' } };
}

/** Shows the wager square's question: it is used from now on. */
export function wagerShow(state: QuizState, ctx: Ctx): QuizState {
  const wager = current(state, ['stake'], 'Enter the stake first.');
  const square = squareAt(ctx.setup, wager.ref);
  if (!square) invalidAction('That square is empty.');
  return {
    ...state,
    wager: { ...wager, stage: 'question' },
    usedItemIds: state.usedItemIds.includes(square.itemId)
      ? state.usedItemIds
      : [...state.usedItemIds, square.itemId],
  };
}

export function wagerRule(state: QuizState, payload: unknown): QuizState {
  const wager = current(state, ['question'], 'Show the question first.');
  const kind = (payload as { kind?: unknown } | null)?.kind;
  if (kind !== 'right' && kind !== 'wrong') invalidAction('Mark the answer right or wrong.');
  const teamId = wager.teamId as string;
  const stake = wager.stake as number;
  const { scores, applied } = applyDelta(state.scores, teamId, kind === 'right' ? stake : -stake);
  const biggest = state.stats.biggestStake;
  return {
    ...state,
    scores,
    picking: kind === 'right' ? teamId : state.picking,
    done: { ...state.done, [squareKey(wager.ref)]: 'wager' },
    wager: {
      ...wager,
      stage: 'result',
      ruling: { kind, delta: applied, pickingBefore: state.picking, biggestBefore: biggest },
    },
    stats:
      kind === 'right' && (!biggest || stake > biggest.stake)
        ? { ...state.stats, biggestStake: { teamId, stake } }
        : state.stats,
  };
}

/** Undoes the wager square's ruling while its result shows. */
export function undoWager(state: QuizState): QuizState {
  const wager = current(state, ['result'], 'There is no ruling to undo.');
  const ruling = wager.ruling as NonNullable<WagerState['ruling']>;
  const teamId = wager.teamId as string;
  const done = { ...state.done };
  delete done[squareKey(wager.ref)];
  return {
    ...state,
    scores: { ...state.scores, [teamId]: (state.scores[teamId] ?? 0) - ruling.delta },
    picking: ruling.pickingBefore,
    done,
    wager: { ...wager, stage: 'question', ruling: null },
    stats: { ...state.stats, biggestStake: ruling.biggestBefore ?? null },
  };
}

export function continueWager(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  current(state, ['result'], 'Rule on the answer first.');
  return afterSquare({ ...state, wager: null, lastQuestion: null }, roster, ctx);
}
