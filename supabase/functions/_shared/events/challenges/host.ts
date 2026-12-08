// Host-only overrides that are not a player's action done for them: open play, last call,
// replacing a challenge, and sitting out (also a late joiner's own choice).
import { dealTo } from './deal.ts';
import {
  addLog,
  invalidAction,
  notAllowed,
  nowMs,
  present,
  rosterPlayer,
  withChallenge,
} from './state.ts';
import type { ChallengesState, Ctx } from './types.ts';
import type { Roster } from '../types.ts';

export function openPlay(state: ChallengesState): ChallengesState {
  if (state.open) notAllowed('Play is already open.');
  return { ...state, open: true };
}

export function lastCall(state: ChallengesState, payload: unknown): ChallengesState {
  const on = (payload as { on?: unknown } | null)?.on ?? true;
  if (typeof on !== 'boolean') invalidAction('Say whether last call is on.');
  if (!state.open) notAllowed('Play has not opened yet.');
  return { ...state, lastCall: on };
}

/** Deals the next playable challenge in place of an unstarted or withdrawn one, or a first. */
export function replace(
  state: ChallengesState,
  holder: unknown,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  if (typeof holder !== 'string' || !rosterPlayer(roster, holder)?.teamId) {
    invalidAction('Choose a player on a team.');
  }
  const current = state.challenges[holder];
  if (current && current.phase !== 'waiting' && current.phase !== 'withdrawn') {
    notAllowed('Only a challenge that has not started can be replaced.');
  }
  let next = state;
  if (current) {
    const oppCount = { ...state.oppCount };
    for (const id of current.opponents) oppCount[id] = Math.max(0, (oppCount[id] ?? 0) - 1);
    next = { ...next, oppCount };
  }
  const dealt = dealTo(next, holder, roster, ctx, current?.pos ?? null);
  if (dealt === next) {
    notAllowed('No other challenge can be dealt to this player.');
  }
  return addLog(
    { ...dealt, swaps: dealt.swaps.filter((swap) => swap.from !== holder && swap.to !== holder) },
    ctx,
    { type: 'host', holder, what: 'replaced' },
  );
}

/** A late joiner (or the host for anyone) takes no part: the challenge is withdrawn. */
export function sitOut(
  state: ChallengesState,
  holder: string,
  roster: Roster,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const challenge = state.challenges[holder];
  if (!byHost && !rosterPlayer(roster, holder)?.joinedLate) {
    notAllowed('Only a player who joined late can sit this one out.');
  }
  if (challenge.phase !== 'waiting') notAllowed('Only a challenge that has not started.');
  if (!byHost && !present(roster, holder)) notAllowed('You are not in this event.');
  const oppCount = { ...state.oppCount };
  for (const id of challenge.opponents) oppCount[id] = Math.max(0, (oppCount[id] ?? 0) - 1);
  const next = withChallenge(
    {
      ...state,
      oppCount,
      swaps: state.swaps.filter((swap) => swap.from !== holder && swap.to !== holder),
    },
    holder,
    { ...challenge, phase: 'withdrawn', since: nowMs(ctx), readyAt: null, undo: null },
  );
  return byHost ? addLog(next, ctx, { type: 'host', holder, what: 'withdrawn' }) : next;
}
