// Challenges' state helpers and lifecycle: errors, roster lookups, who is on which side,
// who is on a clock, why a challenge cannot start, team shares, the log, and the start,
// join, leave, and return of players.
import { EventError, type Roster, type RosterPlayer } from '../types.ts';
import { dealTo, drawOpponents, replaceOpponent } from './deal.ts';
import type { Challenge, ChallengesState, Ctx, LogLine, Snapshot, StartBlock } from './types.ts';

export const UNDO_MS = 15_000;
export const LOG_LIMIT = 20;

export function notAllowed(message: string): never {
  throw new EventError('ACTION_NOT_ALLOWED', message);
}

export function invalidAction(message: string): never {
  throw new EventError('INVALID_ACTION', message);
}

export function nowMs(ctx: Ctx): number {
  return ctx.now.getTime();
}

export function rosterPlayer(roster: Roster, id: string): RosterPlayer | undefined {
  return roster.players.find((player) => player.participantId === id);
}

export function nameOf(roster: Roster, id: string): string {
  return rosterPlayer(roster, id)?.displayName ?? 'Someone';
}

export function teamOf(roster: Roster, id: string): string | null {
  return rosterPlayer(roster, id)?.teamId ?? null;
}

export function present(roster: Roster, id: string): boolean {
  const player = rosterPlayer(roster, id);
  return Boolean(player && !player.left);
}

/** Players still in the event on a team. */
export function presentMembers(roster: Roster, teamId: string | null): string[] {
  if (!teamId) return [];
  return roster.players
    .filter((player) => !player.left && player.teamId === teamId)
    .map((player) => player.participantId);
}

export function holderOf(state: ChallengesState, holder: unknown): Challenge {
  if (typeof holder !== 'string' || !state.challenges[holder]) {
    invalidAction('That challenge could not be found.');
  }
  return state.challenges[holder];
}

/** Everyone on a challenge's clock: the holder, partners and opponents. */
export function sides(challenge: Challenge, holder: string): string[] {
  return [holder, ...challenge.partners, ...challenge.opponents];
}

export const ON_CLOCK = new Set(['running', 'paused']);
export const STARTED = new Set(['running', 'paused', 'stopped', 'disputed', 'between']);

/** The holder whose running or paused clock this person is on, other than `except`. */
export function busyOn(state: ChallengesState, person: string, except?: string): string | null {
  for (const [holder, challenge] of Object.entries(state.challenges)) {
    if (holder === except || !ON_CLOCK.has(challenge.phase)) continue;
    if (sides(challenge, holder).includes(person)) return holder;
  }
  return null;
}

export function holdsAll(state: ChallengesState, holder: string, challenge: Challenge): boolean {
  return challenge.equipment.every((key) => state.equipment[key]?.holds.includes(holder));
}

/** Why a challenge that is not yet playing cannot be played at all, or null. */
export function unplayable(
  state: ChallengesState,
  holder: string,
  challenge: Challenge,
  roster: Roster,
): string | null {
  for (const key of challenge.equipment) {
    const unit = state.equipment[key];
    if (!unit) return 'Its equipment is not on hand.';
    if (unit.count === 0 && !unit.holds.includes(holder)) return `The ${unit.name} is unavailable.`;
  }
  if (challenge.side > 0) {
    const team = teamOf(roster, holder);
    if (presentMembers(roster, team).length < challenge.side) {
      return 'The team is too small for this challenge.';
    }
    const others = roster.teams.filter(
      (entry) => entry.id !== team && presentMembers(roster, entry.id).length >= challenge.side,
    );
    if (others.length === 0) return 'No other team can field a side.';
  }
  return null;
}

/** Why the challenge cannot start right now, or null when it can. */
export function startBlock(state: ChallengesState, holder: string, roster: Roster): StartBlock {
  const challenge = state.challenges[holder];
  if (!challenge || (challenge.phase !== 'waiting' && challenge.phase !== 'between')) return null;
  if (challenge.phase === 'waiting') {
    const reason = unplayable(state, holder, challenge, roster);
    if (reason) return { kind: 'unplayable', reason };
  }
  if (!state.open) return { kind: 'closed' };
  if (challenge.side > 0) {
    if (
      challenge.partners.length !== challenge.side - 1 ||
      challenge.opponents.length !== challenge.side
    ) {
      return { kind: 'sides' };
    }
  }
  for (const person of sides(challenge, holder)) {
    if (busyOn(state, person, holder)) return { kind: 'busy', participantId: person };
  }
  for (const key of challenge.equipment) {
    const unit = state.equipment[key];
    if (!unit || unit.holds.includes(holder)) continue;
    if (unit.holds.length >= unit.count) return { kind: 'equipment', key, holders: unit.holds };
  }
  if (challenge.side > 0 && challenge.phase === 'waiting' && challenge.readyAt === null) {
    return { kind: 'notReady' };
  }
  return null;
}

/** A block in words, for refusals. */
export function blockMessage(block: StartBlock, state: ChallengesState, roster: Roster): string {
  if (!block) return '';
  switch (block.kind) {
    case 'closed':
      return 'Play has not opened yet.';
    case 'equipment': {
      const unit = state.equipment[block.key];
      const who = block.holders.map((id) => nameOf(roster, id)).join(' and ');
      return who
        ? `The ${unit?.name ?? 'equipment'} is in use by ${who}.`
        : `The ${unit?.name ?? 'equipment'} is unavailable.`;
    }
    case 'busy':
      return `${nameOf(roster, block.participantId)} is on another clock.`;
    case 'sides':
      return 'Both sides must be full first.';
    case 'notReady':
      return 'The holder has not said they are ready.';
    case 'unplayable':
      return `This challenge cannot be played: ${block.reason}`;
  }
}

export function addLog(
  state: ChallengesState,
  ctx: Ctx,
  line: Omit<LogLine, 'at'>,
): ChallengesState {
  return { ...state, log: [...state.log, { at: nowMs(ctx), ...line }].slice(-LOG_LIMIT) };
}

export function withChallenge(
  state: ChallengesState,
  holder: string,
  challenge: Challenge,
): ChallengesState {
  return { ...state, challenges: { ...state.challenges, [holder]: challenge } };
}

export function snapshot(state: ChallengesState, holder: string): Snapshot {
  const challenge = state.challenges[holder];
  return {
    phase: challenge.phase,
    since: challenge.since,
    clock: challenge.clock,
    played: challenge.played,
    result: challenge.result,
    answers: challenge.answers,
    endPass: challenge.endPass,
    held: challenge.equipment.length > 0 && holdsAll(state, holder, challenge),
  };
}

/** Each team's recorded and passed challenges, by team id. */
export function teamShares(
  state: ChallengesState,
  roster: Roster,
): Record<string, { passed: number; recorded: number }> {
  const shares: Record<string, { passed: number; recorded: number }> = {};
  for (const team of roster.teams) shares[team.id] = { passed: 0, recorded: 0 };
  for (const [holder, challenge] of Object.entries(state.challenges)) {
    const team = teamOf(roster, holder);
    if (!team || !challenge.result) continue;
    shares[team] ??= { passed: 0, recorded: 0 };
    shares[team].recorded += 1;
    if (challenge.result.passed) shares[team].passed += 1;
  }
  return shares;
}

/** Holders still in the event whose challenge is unfinished, and started ones not done. */
export function outstanding(state: ChallengesState, roster: Roster): string[] {
  return Object.entries(state.challenges)
    .filter(
      ([holder, challenge]) =>
        (present(roster, holder) &&
          challenge.phase !== 'done' &&
          challenge.phase !== 'withdrawn') ||
        STARTED.has(challenge.phase),
    )
    .map(([holder]) => holder);
}

export function initState(roster: Roster, ctx: Ctx): ChallengesState {
  const pool = ctx.setup.pool ?? [];
  const equipment: ChallengesState['equipment'] = {};
  for (const unit of ctx.setup.equipmentList ?? []) {
    equipment[unit.key] = { name: unit.name, count: unit.count, holds: [] };
  }
  let state: ChallengesState = {
    open: false,
    lastCall: false,
    deck: pool.map((_, index) => index),
    challenges: {},
    equipment,
    swaps: [],
    oppCount: {},
    usedItemIds: [],
    log: [],
  };
  const players = roster.players.filter((player) => !player.left && player.teamId);
  // Shuffled so who gets the first of the deal order is not decided by the roster order.
  for (let index = players.length - 1; index > 0; index -= 1) {
    const other = Math.min(index, Math.floor(ctx.random() * (index + 1)));
    [players[index], players[other]] = [players[other], players[index]];
  }
  for (const player of players) state = dealTo(state, player.participantId, roster, ctx);
  return state;
}

/** A late joiner is dealt a challenge at once; someone who already holds one gets nothing. */
export function addPlayer(
  state: ChallengesState,
  player: RosterPlayer,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  if (state.challenges[player.participantId] || !player.teamId) return state;
  return dealTo(state, player.participantId, roster, ctx);
}

/**
 * A player left: their own challenge is kept as it is (withdrawn when they were removed
 * before playing); they are replaced as an opponent, dropped as a partner, and their swap
 * requests end.
 */
export function removePlayer(
  state: ChallengesState,
  participantId: string,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  let next: ChallengesState = {
    ...state,
    swaps: state.swaps.filter((swap) => swap.from !== participantId && swap.to !== participantId),
  };
  const own = next.challenges[participantId];
  const reason = rosterPlayer(roster, participantId)?.leftReason;
  if (own && own.phase === 'waiting' && (reason === 'removed' || reason === 'host')) {
    next = withChallenge(next, participantId, {
      ...own,
      phase: 'withdrawn',
      since: nowMs(ctx),
      readyAt: null,
      undo: null,
    });
  }
  for (const [holder, challenge] of Object.entries(next.challenges)) {
    if (challenge.phase !== 'waiting') continue;
    if (challenge.partners.includes(participantId)) {
      next = withChallenge(next, holder, {
        ...challenge,
        partners: challenge.partners.filter((id) => id !== participantId),
        readyAt: null,
      });
    } else if (challenge.opponents.includes(participantId)) {
      next = replaceOpponent(next, holder, participantId, roster, ctx);
    }
  }
  return next;
}

/** A player back from away keeps their challenge; one who has none is dealt one. */
export function returnPlayer(
  state: ChallengesState,
  participantId: string,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const player = rosterPlayer(roster, participantId);
  if (!player) return state;
  let next = addPlayer(state, player, roster, ctx);
  // Opponent places they could not fill while away are filled again where they can be.
  for (const [holder, challenge] of Object.entries(next.challenges)) {
    if (
      challenge.phase === 'waiting' &&
      challenge.side > 0 &&
      challenge.opponents.length < challenge.side
    ) {
      next = drawOpponents(next, holder, roster, ctx, challenge.oppTeam);
    }
  }
  return next;
}
