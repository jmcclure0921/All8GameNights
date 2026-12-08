// Challenges' action dispatch. Before anything else every running clock past its deadline is
// stopped as timed out. Who may do what is worked out here from the actor and the roster.
// A playing host's action is a player action (with undo, without a log line) whenever they
// could take it as a player; otherwise it is an override.
import type { Actor, EventAction, Roster } from '../types.ts';
import { agreeEnd, answer, end, outcome, setResult, undo } from './attempts.ts';
import { done, expire, pause, reset, resume, setTimeLimit, start, type By } from './clock.ts';
import { freeEquipment, setEquipment } from './equipment.ts';
import { lastCall, openPlay, replace, sitOut } from './host.ts';
import { ready, redrawOpponents, setOpponents, setPartners } from './matched.ts';
import {
  holderOf,
  invalidAction,
  notAllowed,
  nowMs,
  present,
  rosterPlayer,
  teamOf,
} from './state.ts';
import { hostSwap, swapAnswer, swapCancel, swapRequest } from './swap.ts';
import type { ChallengesState, Ctx } from './types.ts';

export const PLAYER_ACTIONS = new Set([
  'swapRequest',
  'swapCancel',
  'swapAnswer',
  'setPartners',
  'setOpponents',
  'ready',
  'start',
  'done',
  'outcome',
  'answer',
  'end',
  'agreeEnd',
  'undo',
  'sitOut',
]);

const HOST_ACTIONS = new Set([
  'openPlay',
  'lastCall',
  'pause',
  'resume',
  'reset',
  'setResult',
  'setTimeLimit',
  'redrawOpponents',
  'swap',
  'replace',
  'setEquipment',
  'freeEquipment',
]);

function payloadOf(action: EventAction): Record<string, unknown> {
  const payload = action.payload;
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
}

/** The holder an action is about: named in the payload, or the player themselves. */
function holderFor(action: EventAction, actor: string): string {
  const named = payloadOf(action).holder;
  return typeof named === 'string' ? named : actor;
}

/** Whether this player may take this action, by their relation to the challenge. */
export function playerMay(
  state: ChallengesState,
  action: EventAction,
  actor: string,
  roster: Roster,
): boolean {
  const payload = payloadOf(action);
  switch (action.type) {
    case 'swapRequest':
    case 'sitOut':
      return Boolean(state.challenges[actor]);
    case 'swapCancel':
      return state.swaps.some((swap) => swap.from === actor);
    case 'swapAnswer':
      return state.swaps.some((swap) => swap.to === actor && swap.from === payload.from);
  }
  const holder = holderFor(action, actor);
  const challenge = state.challenges[holder];
  if (!challenge) return false;
  const opponent = challenge.opponents.includes(actor);
  const onSides = holder === actor || challenge.partners.includes(actor) || opponent;
  switch (action.type) {
    case 'setPartners':
    case 'ready':
    case 'outcome':
    case 'end':
      return holder === actor;
    case 'setOpponents':
      return challenge.oppTeam !== null && teamOf(roster, actor) === challenge.oppTeam;
    case 'start':
      return challenge.side === 0 ? holder === actor : opponent;
    case 'done':
      return challenge.side === 0
        ? holder === actor ||
            (teamOf(roster, actor) !== null && teamOf(roster, actor) === teamOf(roster, holder))
        : onSides;
    case 'answer':
      return holder === actor || opponent;
    case 'agreeEnd':
      return opponent;
    case 'undo': {
      const last = challenge.undo;
      return Boolean(challenge.answers[actor] || last?.by === actor || last?.answers?.[actor]);
    }
  }
  return false;
}

function playerAction(
  state: ChallengesState,
  action: EventAction,
  actor: string,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const payload = action.payload;
  const by: By = { id: actor, host: false };
  switch (action.type) {
    case 'swapRequest':
      return swapRequest(state, actor, payload, roster, ctx);
    case 'swapCancel':
      return swapCancel(state, actor);
    case 'swapAnswer':
      return swapAnswer(state, actor, payload, roster, ctx, false);
    case 'sitOut':
      return sitOut(state, actor, roster, ctx, false);
  }
  const holder = holderFor(action, actor);
  holderOf(state, holder);
  switch (action.type) {
    case 'setPartners':
      return setPartners(state, holder, payload, roster, ctx, false);
    case 'setOpponents':
      return setOpponents(state, holder, payload, roster, ctx, false);
    case 'ready':
      return ready(state, holder, payload, ctx, false);
    case 'start':
      return start(state, holder, roster, ctx, by);
    case 'done':
      return done(state, holder, ctx, by);
    case 'outcome':
      return outcome(state, holder, payload, ctx, by);
    case 'answer':
      return answer(state, holder, actor, payload, ctx);
    case 'end':
      return end(state, holder, payload, ctx, by);
    case 'agreeEnd':
      return agreeEnd(state, holder, payload, ctx, by);
    case 'undo':
      return undo(state, holder, actor, ctx);
  }
  return invalidAction('Unknown action.');
}

function hostAction(
  state: ChallengesState,
  action: EventAction,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const payload = action.payload;
  const host: By = { id: null, host: true };
  switch (action.type) {
    case 'openPlay':
      return openPlay(state);
    case 'lastCall':
      return lastCall(state, payload);
    case 'setEquipment':
      return setEquipment(state, payload, ctx);
    case 'freeEquipment':
      return freeEquipment(state, payload, ctx);
    case 'swap':
      return hostSwap(state, payload, roster, ctx);
    case 'replace':
      return replace(state, payloadOf(action).holder, roster, ctx);
    case 'swapRequest':
    case 'swapCancel':
      return notAllowed('Use the host’s swap instead.');
    case 'swapAnswer': {
      const from = payloadOf(action).from;
      const to = state.swaps.find((swap) => swap.from === from)?.to;
      if (!to) notAllowed('That swap request has ended.');
      return swapAnswer(state, to, payload, roster, ctx, true);
    }
    case 'undo':
      return notAllowed('The host changes things directly instead of undoing.');
  }
  const holderId = payloadOf(action).holder;
  holderOf(state, holderId);
  const holder = holderId as string;
  switch (action.type) {
    case 'pause':
      return pause(state, holder, ctx);
    case 'resume':
      return resume(state, holder, ctx);
    case 'reset':
      return reset(state, holder, ctx);
    case 'setResult':
      return setResult(state, holder, payload, ctx);
    case 'setTimeLimit':
      return setTimeLimit(state, holder, payload, ctx);
    case 'redrawOpponents':
      return redrawOpponents(state, holder, roster, ctx);
    case 'sitOut':
      return sitOut(state, holder, roster, ctx, true);
    case 'setPartners':
      return setPartners(state, holder, payload, roster, ctx, true);
    case 'setOpponents':
      return setOpponents(state, holder, payload, roster, ctx, true);
    case 'ready':
      return ready(state, holder, payload, ctx, true);
    case 'start':
      return start(state, holder, roster, ctx, host);
    case 'done':
      return done(state, holder, ctx, host);
    case 'outcome':
      return outcome(state, holder, payload, ctx, host);
    case 'answer': {
      // The host answers by settling the game.
      const winner = payloadOf(action).winner;
      return outcome(state, holder, { passed: winner === 'holder' }, ctx, host);
    }
    case 'end':
      return end(state, holder, payload, ctx, host);
    case 'agreeEnd':
      return agreeEnd(state, holder, payload, ctx, host);
  }
  return invalidAction('Unknown action.');
}

export function reduce(
  state: ChallengesState,
  action: EventAction,
  actor: Actor,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const current = expire(state, nowMs(ctx));
  if (action.type === '@wake') {
    if (actor.role !== 'system') notAllowed('Only the server wakes the event.');
    return current;
  }
  if (actor.role === 'host') {
    if (!PLAYER_ACTIONS.has(action.type) && !HOST_ACTIONS.has(action.type)) {
      invalidAction('Unknown action.');
    }
    const self = actor.participantId;
    if (
      self &&
      present(roster, self) &&
      PLAYER_ACTIONS.has(action.type) &&
      playerMay(current, action, self, roster)
    ) {
      return playerAction(current, action, self, roster, ctx);
    }
    return hostAction(current, action, roster, ctx);
  }
  if (actor.role !== 'player') notAllowed('Only players and the host can do that.');
  if (!PLAYER_ACTIONS.has(action.type)) {
    if (HOST_ACTIONS.has(action.type)) notAllowed('Only the host can do that.');
    invalidAction('Unknown action.');
  }
  const player = rosterPlayer(roster, actor.participantId);
  if (!player || player.left) notAllowed('You are not in this event.');
  if (!playerMay(current, action, actor.participantId, roster)) {
    notAllowed('That is not yours to do.');
  }
  return playerAction(current, action, actor.participantId, roster, ctx);
}
