// Matched challenges: partners chosen by the holder, opponents changed by their own team
// (or the host, from any other team), Ready, and a fresh draw. Sides change only before the
// clock starts, and any change clears Ready.
import { drawOpponents } from './deal.ts';
import {
  addLog,
  invalidAction,
  notAllowed,
  nowMs,
  presentMembers,
  teamOf,
  withChallenge,
} from './state.ts';
import type { Challenge, ChallengesState, Ctx } from './types.ts';
import type { Roster } from '../types.ts';

function requireMatchedWaiting(challenge: Challenge) {
  if (challenge.side === 0) notAllowed('This challenge has no sides.');
  if (challenge.phase !== 'waiting') notAllowed('Sides can change only before the clock starts.');
}

function idList(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string')) {
    invalidAction(`Choose the ${what}.`);
  }
  if (new Set(value).size !== value.length) invalidAction(`Choose each of the ${what} once.`);
  return value as string[];
}

export function setPartners(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  roster: Roster,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const challenge = state.challenges[holder];
  requireMatchedWaiting(challenge);
  if (challenge.side < 2) notAllowed('This challenge is one against one.');
  const partners = idList((payload as { partners?: unknown } | null)?.partners, 'partners');
  const mates = presentMembers(roster, teamOf(roster, holder)).filter((id) => id !== holder);
  if (partners.length !== challenge.side - 1 || !partners.every((id) => mates.includes(id))) {
    invalidAction(`Choose ${challenge.side - 1} teammate${challenge.side === 2 ? '' : 's'}.`);
  }
  const next = withChallenge(state, holder, { ...challenge, partners, readyAt: null });
  return byHost ? addLog(next, ctx, { type: 'host', holder, what: 'partners' }) : next;
}

export function setOpponents(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  roster: Roster,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const challenge = state.challenges[holder];
  requireMatchedWaiting(challenge);
  const opponents = idList((payload as { opponents?: unknown } | null)?.opponents, 'opponents');
  const team = opponents.length > 0 ? teamOf(roster, opponents[0]) : null;
  if (!team || team === teamOf(roster, holder)) invalidAction('Opponents come from another team.');
  if (!byHost && team !== challenge.oppTeam) invalidAction('Opponents come from the drawn team.');
  const members = presentMembers(roster, team);
  if (opponents.length !== challenge.side || !opponents.every((id) => members.includes(id))) {
    invalidAction(`Choose ${challenge.side} player${challenge.side === 1 ? '' : 's'} of one team.`);
  }
  const oppCount = { ...state.oppCount };
  for (const id of challenge.opponents) oppCount[id] = Math.max(0, (oppCount[id] ?? 0) - 1);
  for (const id of opponents) oppCount[id] = (oppCount[id] ?? 0) + 1;
  const next = withChallenge({ ...state, oppCount }, holder, {
    ...challenge,
    oppTeam: team,
    opponents,
    readyAt: null,
  });
  return byHost ? addLog(next, ctx, { type: 'host', holder, what: 'opponents' }) : next;
}

export function redrawOpponents(
  state: ChallengesState,
  holder: string,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const challenge = state.challenges[holder];
  requireMatchedWaiting(challenge);
  const next = drawOpponents(state, holder, roster, ctx);
  return addLog(next, ctx, { type: 'host', holder, what: 'opponents' });
}

export function ready(
  state: ChallengesState,
  holder: string,
  payload: unknown,
  ctx: Ctx,
  byHost: boolean,
): ChallengesState {
  const value = (payload as { ready?: unknown } | null)?.ready ?? true;
  if (typeof value !== 'boolean') invalidAction('Say whether you are ready.');
  const challenge = state.challenges[holder];
  requireMatchedWaiting(challenge);
  if (
    value &&
    (challenge.partners.length !== challenge.side - 1 ||
      challenge.opponents.length !== challenge.side)
  ) {
    notAllowed('Both sides must be full first.');
  }
  const next = withChallenge(state, holder, { ...challenge, readyAt: value ? nowMs(ctx) : null });
  return byHost ? addLog(next, ctx, { type: 'host', holder, what: 'ready' }) : next;
}
