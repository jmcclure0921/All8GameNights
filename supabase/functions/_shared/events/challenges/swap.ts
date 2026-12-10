// Swaps between teammates who have not started: asked for, accepted or declined, lapsing
// when either starts; the host can swap two unstarted teammates directly. A swapped matched
// challenge keeps its opponents and its new holder chooses partners again.
import { addLog, invalidAction, notAllowed, nowMs, present, teamOf } from './state.ts';
import type { ChallengesState, Ctx } from './types.ts';
import type { Roster } from '../types.ts';

function requireSwappable(state: ChallengesState, a: string, b: string, roster: Roster) {
  if (a === b) invalidAction('Choose a teammate.');
  const one = state.challenges[a];
  const two = state.challenges[b];
  if (!one || !two) invalidAction('Both players need a challenge to swap.');
  if (!teamOf(roster, a) || teamOf(roster, a) !== teamOf(roster, b)) {
    invalidAction('Swaps are between teammates.');
  }
  if (!present(roster, a) || !present(roster, b)) notAllowed('Both players must be in the event.');
  if (one.phase !== 'waiting' || two.phase !== 'waiting') {
    notAllowed('Only challenges that have not started can be swapped.');
  }
}

function exchange(state: ChallengesState, a: string, b: string): ChallengesState {
  const one = state.challenges[a];
  const two = state.challenges[b];
  const fresh = { partners: [] as string[], readyAt: null, undo: null };
  return {
    ...state,
    challenges: { ...state.challenges, [a]: { ...two, ...fresh }, [b]: { ...one, ...fresh } },
    swaps: state.swaps.filter((swap) => ![a, b].includes(swap.from) && ![a, b].includes(swap.to)),
  };
}

export function swapRequest(
  state: ChallengesState,
  from: string,
  payload: unknown,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const to = (payload as { to?: unknown } | null)?.to;
  if (typeof to !== 'string') invalidAction('Choose a teammate.');
  requireSwappable(state, from, to, roster);
  return {
    ...state,
    swaps: [...state.swaps.filter((swap) => swap.from !== from), { from, to, at: nowMs(ctx) }],
  };
}

export function swapCancel(state: ChallengesState, from: string): ChallengesState {
  if (!state.swaps.some((swap) => swap.from === from)) notAllowed('You have not asked to swap.');
  return { ...state, swaps: state.swaps.filter((swap) => swap.from !== from) };
}

export function swapAnswer(
  state: ChallengesState,
  to: string,
  payload: unknown,
  roster: Roster,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const { from, accept } = (payload ?? {}) as { from?: unknown; accept?: unknown };
  if (typeof from !== 'string' || typeof accept !== 'boolean') {
    invalidAction('Say whether you accept the swap.');
  }
  if (!state.swaps.some((swap) => swap.from === from && swap.to === to)) {
    notAllowed('That swap request has ended.');
  }
  if (!accept) {
    return {
      ...state,
      swaps: state.swaps.filter((swap) => !(swap.from === from && swap.to === to)),
    };
  }
  requireSwappable(state, from, to, roster);
  const next = exchange(state, from, to);
  return byHost
    ? addLog(next, ctx, { type: 'host', holder: from, what: 'swapped', detail: to })
    : next;
}

/** Host: swaps two unstarted teammates' challenges. */
export function hostSwap(
  state: ChallengesState,
  payload: unknown,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const { a, b } = (payload ?? {}) as { a?: unknown; b?: unknown };
  if (typeof a !== 'string' || typeof b !== 'string') invalidAction('Choose two teammates.');
  requireSwappable(state, a, b, roster);
  return addLog(exchange(state, a, b), ctx, {
    type: 'host',
    holder: a,
    what: 'swapped',
    detail: b,
  });
}
