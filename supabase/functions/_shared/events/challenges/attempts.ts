// Attempts and results: an attempt's outcome (the holder's for a solo challenge, agreed
// answers for a matched one), deciding the challenge, ending early, the host's result, and
// undo by snapshot within fifteen seconds of server time.
import { expire, type By } from './clock.ts';
import { claimWhatIsFree, release } from './equipment.ts';
import {
  addLog,
  invalidAction,
  notAllowed,
  nowMs,
  snapshot,
  STARTED,
  UNDO_MS,
  withChallenge,
} from './state.ts';
import type { Attempt, Challenge, ChallengesState, Ctx, Snapshot, Winner } from './types.ts';

const WINNERS: Winner[] = ['holder', 'opponents', 'draw'];

export function passesOf(challenge: Pick<Challenge, 'played'>): number {
  return challenge.played.filter((attempt) => attempt.passed === true).length;
}

/** The current attempt's time so far, or null when no attempt is under way. */
function currentAttempt(challenge: Challenge, now: number): Attempt | null {
  const clock = challenge.clock;
  if (!clock) return null;
  if (clock.deadline !== null) {
    return {
      passed: null,
      ms: challenge.timeLimitMs - Math.max(0, clock.deadline - now),
      timedOut: false,
    };
  }
  if (clock.leftMs !== null) {
    return { passed: null, ms: challenge.timeLimitMs - clock.leftMs, timedOut: false };
  }
  return { passed: null, ms: clock.elapsedMs ?? 0, timedOut: clock.timedOut };
}

function finish(
  state: ChallengesState,
  holder: string,
  challenge: Challenge,
  passed: boolean,
  ctx: Ctx,
  extra: { early?: boolean; byHost?: boolean },
): ChallengesState {
  const last = challenge.played[challenge.played.length - 1];
  const result = {
    passed,
    ms: challenge.played.reduce((sum, attempt) => sum + attempt.ms, 0),
    timedOut: last?.timedOut ?? false,
    early: Boolean(extra.early),
    byHost: Boolean(extra.byHost),
  };
  let next = withChallenge(release(state, holder), holder, {
    ...challenge,
    phase: 'done',
    since: nowMs(ctx),
    clock: null,
    answers: {},
    endPass: null,
    result,
  });
  if (!next.usedItemIds.includes(challenge.itemId)) {
    next = { ...next, usedItemIds: [...next.usedItemIds, challenge.itemId] };
  }
  return addLog(next, ctx, { type: 'result', holder, what: passed ? 'pass' : 'fail' });
}

/** Adds the stopped attempt with its outcome, then decides the challenge or waits between. */
function recordAttempt(
  state: ChallengesState,
  holder: string,
  passed: boolean,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const challenge = state.challenges[holder];
  const attempt: Attempt = {
    passed,
    ms: challenge.clock?.elapsedMs ?? 0,
    timedOut: challenge.clock?.timedOut ?? false,
  };
  const played = [...challenge.played, attempt];
  const passes = passesOf({ played });
  const left = challenge.attempts - played.length;
  const updated: Challenge = { ...challenge, played, clock: null, answers: {} };
  if (passes >= challenge.passesNeeded)
    return finish(state, holder, updated, true, ctx, { byHost });
  if (passes + left < challenge.passesNeeded) {
    return finish(state, holder, updated, false, ctx, { byHost });
  }
  return withChallenge(state, holder, { ...updated, phase: 'between', since: nowMs(ctx) });
}

/** The holder's pass or fail for a stopped solo attempt; the host's for any stopped one. */
export function outcome(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  ctx: Ctx,
  by: By,
): ChallengesState {
  const passed = (payload as { passed?: unknown } | null)?.passed;
  if (typeof passed !== 'boolean') invalidAction('Say whether it was passed.');
  const challenge = state.challenges[holder];
  const allowed = by.host
    ? challenge.phase === 'stopped' || challenge.phase === 'disputed'
    : challenge.side === 0 && challenge.phase === 'stopped';
  if (!allowed) {
    notAllowed(
      challenge.phase === 'running' || challenge.phase === 'paused'
        ? 'Stop the clock first.'
        : 'There is no attempt waiting for a result.',
    );
  }
  const prev = snapshot(state, holder);
  let next = recordAttempt(state, holder, passed, ctx, by.host);
  if (by.host) {
    next = addLog(next, ctx, {
      type: 'host',
      holder,
      what: challenge.phase === 'disputed' ? 'settled' : 'outcome',
      detail: passed ? 'pass' : 'fail',
    });
  } else if (by.id) {
    next = withChallenge(next, holder, {
      ...next.challenges[holder],
      undo: { by: by.id, at: nowMs(ctx), kind: 'outcome', prev },
    });
  }
  return next;
}

/** The holder or an opponent says who won a stopped matched attempt. */
export function answer(
  state: ChallengesState,
  holder: string,
  actor: string,
  payload: unknown,
  ctx: Ctx,
): ChallengesState {
  const winner = (payload as { winner?: unknown } | null)?.winner;
  if (!WINNERS.includes(winner as Winner)) invalidAction('Say who won.');
  const challenge = state.challenges[holder];
  if (challenge.side === 0) notAllowed('This challenge has no opponents.');
  if (challenge.phase !== 'stopped') {
    notAllowed(
      challenge.phase === 'disputed'
        ? 'The answers differ; the host will settle it.'
        : 'There is no game waiting for an answer.',
    );
  }
  const now = nowMs(ctx);
  const prev = snapshot(state, holder);
  const answers = { ...challenge.answers, [actor]: { winner: winner as Winner, at: now } };
  const undo = { by: actor, at: now, kind: 'answer' as const, prev, answers };
  const holderAnswer = answers[holder];
  const opponentAnswers = challenge.opponents.filter((id) => answers[id]).map((id) => answers[id]);
  if (!holderAnswer || opponentAnswers.length === 0) {
    return withChallenge(state, holder, { ...challenge, answers, undo });
  }
  if (opponentAnswers.some((entry) => entry.winner === holderAnswer.winner)) {
    const next = recordAttempt(
      withChallenge(state, holder, { ...challenge, answers }),
      holder,
      holderAnswer.winner === 'holder',
      ctx,
      false,
    );
    return withChallenge(next, holder, { ...next.challenges[holder], undo });
  }
  return withChallenge(state, holder, {
    ...challenge,
    answers,
    phase: 'disputed',
    since: now,
    undo,
  });
}

/** Ends a started challenge as a pass or a fail now, whatever attempts remain. */
function endNow(
  state: ChallengesState,
  holder: string,
  passed: boolean,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const challenge = state.challenges[holder];
  const current = currentAttempt(challenge, nowMs(ctx));
  const played = current ? [...challenge.played, current] : challenge.played;
  return finish(state, holder, { ...challenge, played }, passed, ctx, { early: true, byHost });
}

/**
 * The holder ends their challenge early. Solo, or a matched fail: at once. A matched pass
 * needs an opponent to agree. From the host: at once.
 */
export function end(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  ctx: Ctx,
  by: By,
): ChallengesState {
  const passed = (payload as { passed?: unknown } | null)?.passed;
  if (typeof passed !== 'boolean') invalidAction('Say whether to end it as a pass or a fail.');
  const challenge = state.challenges[holder];
  if (!STARTED.has(challenge.phase)) notAllowed('Only a started challenge can be ended.');
  if (challenge.phase === 'paused' && !by.host) notAllowed('The clock is paused.');
  const now = nowMs(ctx);
  const prev = snapshot(state, holder);
  if (by.host) {
    return addLog(endNow(state, holder, passed, ctx, true), ctx, {
      type: 'host',
      holder,
      what: 'ended',
      detail: passed ? 'pass' : 'fail',
    });
  }
  const undo = by.id ? { by: by.id, at: now, kind: 'end' as const, prev } : null;
  if (challenge.side > 0 && passed) {
    return withChallenge(state, holder, { ...challenge, endPass: { at: now }, undo });
  }
  const next = endNow(state, holder, passed, ctx, false);
  return withChallenge(next, holder, { ...next.challenges[holder], undo });
}

/** An opponent agrees, or not, to the holder ending a matched challenge as a pass. */
export function agreeEnd(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  ctx: Ctx,
  by: By,
): ChallengesState {
  const agree = (payload as { agree?: unknown } | null)?.agree;
  if (typeof agree !== 'boolean') invalidAction('Say whether you agree.');
  const challenge = state.challenges[holder];
  if (!challenge.endPass || !STARTED.has(challenge.phase)) {
    notAllowed('Nobody has asked to end this challenge as a pass.');
  }
  if (!agree) return withChallenge(state, holder, { ...challenge, endPass: null });
  const prev = snapshot(state, holder);
  const next = endNow(state, holder, true, ctx, by.host);
  if (by.host || !by.id) return next;
  return withChallenge(next, holder, {
    ...next.challenges[holder],
    undo: { by: by.id, at: nowMs(ctx), kind: 'end', prev },
  });
}

/** Host: records a result without a clock, settles, ends part-way, or changes a result. */
export function setResult(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  ctx: Ctx,
): ChallengesState {
  const passed = (payload as { passed?: unknown } | null)?.passed;
  if (typeof passed !== 'boolean') invalidAction('Say whether it was passed.');
  const challenge = state.challenges[holder];
  if (challenge.phase === 'withdrawn') notAllowed('This challenge was withdrawn.');
  if (challenge.phase === 'done' && challenge.result) {
    const next = withChallenge(state, holder, {
      ...challenge,
      result: { ...challenge.result, passed, byHost: true },
      undo: null,
    });
    return addLog(next, ctx, {
      type: 'host',
      holder,
      what: 'resultChanged',
      detail: passed ? 'pass' : 'fail',
    });
  }
  const current = currentAttempt(challenge, nowMs(ctx));
  const played = current ? [...challenge.played, { ...current, passed }] : challenge.played;
  const next = finish(state, holder, { ...challenge, played, undo: null }, passed, ctx, {
    byHost: true,
    early: challenge.phase === 'running' || challenge.phase === 'paused',
  });
  return addLog(next, ctx, {
    type: 'host',
    holder,
    what: challenge.phase === 'disputed' ? 'settled' : 'result',
    detail: passed ? 'pass' : 'fail',
  });
}

function restore(
  state: ChallengesState,
  holder: string,
  prev: Snapshot,
  extra: Partial<Challenge>,
  ctx: Ctx,
): ChallengesState {
  const challenge = state.challenges[holder];
  const { held, ...fields } = prev;
  let next = withChallenge(state, holder, { ...challenge, ...fields, ...extra, undo: null });
  if (prev.phase === 'waiting') next = release(next, holder);
  else if (held) next = claimWhatIsFree(next, holder);
  // A restored clock keeps its deadline, which may have passed meanwhile.
  return expire(next, nowMs(ctx));
}

/** A player takes back their last tap on a challenge, or their own answer, within 15 s. */
export function undo(
  state: ChallengesState,
  holder: string,
  actor: string,
  ctx: Ctx,
): ChallengesState {
  const challenge = state.challenges[holder];
  const now = nowMs(ctx);
  const own = challenge.answers[actor];
  if (own && challenge.phase === 'stopped' && now - own.at <= UNDO_MS) {
    const answers = { ...challenge.answers };
    delete answers[actor];
    return withChallenge(state, holder, { ...challenge, answers, undo: null });
  }
  const last = challenge.undo;
  if (last?.kind === 'answer' && last.answers?.[actor] && now - last.answers[actor].at <= UNDO_MS) {
    // A result or disagreement that rested on this answer is cleared.
    const answers = { ...last.answers };
    delete answers[actor];
    if (last.prev.phase === 'stopped' || last.prev.phase === 'disputed') {
      return restore(state, holder, last.prev, { phase: 'stopped', answers }, ctx);
    }
  }
  if (last && last.kind !== 'answer' && last.by === actor && now - last.at <= UNDO_MS) {
    return restore(state, holder, last.prev, {}, ctx);
  }
  return notAllowed('Too late to undo. Ask the host.');
}
