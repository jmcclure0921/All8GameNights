// Clocks: start, Done, the host's pause, resume, reset and time limit, and expiry. A running
// clock is a stored deadline; reaching it stops the attempt as timed out and rules nothing.
import { claim, release } from './equipment.ts';
import {
  addLog,
  blockMessage,
  invalidAction,
  notAllowed,
  nowMs,
  snapshot,
  startBlock,
  withChallenge,
} from './state.ts';
import type { ChallengesState, Ctx } from './types.ts';
import type { Roster } from '../types.ts';

/** Who did something: a player (who may undo it) or the host as an override. */
export interface By {
  id: string | null;
  host: boolean;
}

/** Every running clock whose deadline has passed is stopped as timed out. */
export function expire(state: ChallengesState, now: number): ChallengesState {
  let next = state;
  for (const [holder, challenge] of Object.entries(state.challenges)) {
    const deadline = challenge.clock?.deadline ?? null;
    if (challenge.phase !== 'running' || deadline === null || deadline > now) continue;
    next = withChallenge(next, holder, {
      ...challenge,
      phase: 'stopped',
      since: deadline,
      clock: { deadline: null, leftMs: null, elapsedMs: challenge.timeLimitMs, timedOut: true },
    });
  }
  return next;
}

/** The earliest deadline among running clocks, or null. */
export function earliestDeadline(state: ChallengesState): number | null {
  let earliest: number | null = null;
  for (const challenge of Object.values(state.challenges)) {
    const deadline = challenge.clock?.deadline ?? null;
    if (challenge.phase !== 'running' || deadline === null) continue;
    if (earliest === null || deadline < earliest) earliest = deadline;
  }
  return earliest;
}

export function start(
  state: ChallengesState,
  holder: string,
  roster: Roster,
  ctx: Ctx,
  by: By,
): ChallengesState {
  let challenge = state.challenges[holder];
  if (challenge.phase !== 'waiting' && challenge.phase !== 'between') {
    notAllowed('This challenge is not waiting to start.');
  }
  const now = nowMs(ctx);
  let next = state;
  // The host starting a matched challenge with full sides marks it ready too.
  if (
    by.host &&
    challenge.side > 0 &&
    challenge.phase === 'waiting' &&
    challenge.readyAt === null &&
    challenge.partners.length === challenge.side - 1 &&
    challenge.opponents.length === challenge.side
  ) {
    challenge = { ...challenge, readyAt: now };
    next = withChallenge(next, holder, challenge);
  }
  const block = startBlock(next, holder, roster);
  if (block) notAllowed(blockMessage(block, next, roster));
  const prev = snapshot(state, holder);
  next = claim(next, holder, roster);
  next = withChallenge(next, holder, {
    ...challenge,
    phase: 'running',
    since: now,
    clock: {
      deadline: now + challenge.timeLimitMs,
      leftMs: null,
      elapsedMs: null,
      timedOut: false,
    },
    answers: {},
    endPass: null,
    undo: by.host || !by.id ? null : { by: by.id, at: now, kind: 'start', prev },
  });
  next = {
    ...next,
    swaps: next.swaps.filter((swap) => swap.from !== holder && swap.to !== holder),
    usedItemIds: next.usedItemIds.includes(challenge.itemId)
      ? next.usedItemIds
      : [...next.usedItemIds, challenge.itemId],
  };
  return by.host ? addLog(next, ctx, { type: 'host', holder, what: 'started' }) : next;
}

export function done(state: ChallengesState, holder: string, ctx: Ctx, by: By): ChallengesState {
  const challenge = state.challenges[holder];
  // Time ran out just before: it stays run out and nothing more changes.
  if (challenge.phase === 'stopped' && challenge.clock?.timedOut) return state;
  if (challenge.phase === 'paused') notAllowed('The clock is paused.');
  if (challenge.phase !== 'running' || challenge.clock?.deadline == null) {
    notAllowed('The clock is not running.');
  }
  const now = nowMs(ctx);
  const left = Math.max(0, challenge.clock.deadline - now);
  const next = withChallenge(state, holder, {
    ...challenge,
    phase: 'stopped',
    since: now,
    clock: {
      deadline: null,
      leftMs: null,
      elapsedMs: challenge.timeLimitMs - left,
      timedOut: left === 0,
    },
    undo:
      by.host || !by.id
        ? null
        : { by: by.id, at: now, kind: 'done', prev: snapshot(state, holder) },
  });
  return by.host ? addLog(next, ctx, { type: 'host', holder, what: 'stopped' }) : next;
}

export function pause(state: ChallengesState, holder: string, ctx: Ctx): ChallengesState {
  const challenge = state.challenges[holder];
  if (challenge.phase !== 'running' || challenge.clock?.deadline == null) {
    notAllowed('The clock is not running.');
  }
  const now = nowMs(ctx);
  const next = withChallenge(state, holder, {
    ...challenge,
    phase: 'paused',
    since: now,
    clock: {
      deadline: null,
      leftMs: Math.max(0, challenge.clock.deadline - now),
      elapsedMs: null,
      timedOut: false,
    },
    undo: null,
  });
  return addLog(next, ctx, { type: 'host', holder, what: 'paused' });
}

export function resume(state: ChallengesState, holder: string, ctx: Ctx): ChallengesState {
  const challenge = state.challenges[holder];
  if (challenge.phase !== 'paused' || challenge.clock?.leftMs == null) {
    notAllowed('The clock is not paused.');
  }
  const now = nowMs(ctx);
  const next = withChallenge(state, holder, {
    ...challenge,
    phase: 'running',
    since: now,
    clock: {
      deadline: now + challenge.clock.leftMs,
      leftMs: null,
      elapsedMs: null,
      timedOut: false,
    },
    undo: null,
  });
  return addLog(next, ctx, { type: 'host', holder, what: 'resumed' });
}

export function reset(state: ChallengesState, holder: string, ctx: Ctx): ChallengesState {
  const challenge = state.challenges[holder];
  if (challenge.phase === 'waiting' || challenge.phase === 'withdrawn') {
    notAllowed('This challenge has not started.');
  }
  const next = withChallenge(release(state, holder), holder, {
    ...challenge,
    phase: 'waiting',
    since: nowMs(ctx),
    clock: null,
    played: [],
    result: null,
    readyAt: null,
    answers: {},
    endPass: null,
    undo: null,
  });
  return addLog(next, ctx, { type: 'host', holder, what: 'reset' });
}

export function setTimeLimit(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  ctx: Ctx,
): ChallengesState {
  const challenge = state.challenges[holder];
  const seconds = (payload as { seconds?: unknown } | null)?.seconds;
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 5 || seconds > 3600) {
    invalidAction('A time limit is 5 to 3600 seconds.');
  }
  if (challenge.phase !== 'waiting') notAllowed('The time limit can change only before the start.');
  const next = withChallenge(state, holder, { ...challenge, timeLimitMs: seconds * 1000 });
  return addLog(next, ctx, { type: 'host', holder, what: 'timeLimit', detail: `${seconds}` });
}
