// Quiz Board's state: the start, players coming and going, scores with the zero floor, and
// small helpers the phase modules share.
import { EventError, type Actor, type EventContext, type Roster } from '../types.ts';
import type { QuizConfig, QuizSetup, QuizState, SquareRef } from './types.ts';

export type Ctx = EventContext<QuizConfig, QuizSetup>;

export function notAllowed(message: string): never {
  throw new EventError('ACTION_NOT_ALLOWED', message);
}

export function invalidAction(message: string): never {
  throw new EventError('INVALID_ACTION', message);
}

export function squareKey(ref: SquareRef): string {
  return `${ref.round}:${ref.category}:${ref.level}`;
}

export function initState(roster: Roster): QuizState {
  return {
    phase: 'check',
    round: 0,
    scores: Object.fromEntries(roster.teams.map((team) => [team.id, 0])),
    picking: null,
    done: {},
    checkBuzzed: [],
    usedItemIds: [],
    muted: false,
    preview: null,
    question: null,
    lastQuestion: null,
    wager: null,
    final: null,
    adjustments: [],
    stats: { firstBuzzes: {}, steals: {}, biggestStake: null },
  };
}

/** A late player's team joins the scores (and the final's entries) if it was not there. */
export function addTeamOf(state: QuizState, teamId: string | null): QuizState {
  if (!teamId || teamId in state.scores) return state;
  const next = { ...state, scores: { ...state.scores, [teamId]: 0 } };
  if (state.final) {
    next.final = { ...state.final, entries: { ...state.final.entries, [teamId]: emptyEntry() } };
  }
  return next;
}

export function emptyEntry() {
  return { wager: null, wagerLocked: false, answer: '', answerLocked: false, lastEditedBy: null };
}

/** Teams in roster order that are in the game. */
export function teamIds(state: QuizState, roster: Roster): string[] {
  const ordered = roster.teams.map((team) => team.id).filter((id) => id in state.scores);
  return [...ordered, ...Object.keys(state.scores).filter((id) => !ordered.includes(id))];
}

/** Teams with a present player who has a phone: they can buzz. */
export function teamsThatCanBuzz(roster: Roster): Set<string> {
  return new Set(
    roster.players
      .filter((player) => !player.left && player.hasDevice && player.teamId)
      .map((player) => player.teamId as string),
  );
}

/** Teams with any present player. */
export function presentTeams(roster: Roster): Set<string> {
  return new Set(
    roster.players
      .filter((player) => !player.left && player.teamId)
      .map((player) => player.teamId as string),
  );
}

/** Applies a change to a team's score, never below zero; returns the change made. */
export function applyDelta(
  scores: Record<string, number>,
  teamId: string,
  delta: number,
): { scores: Record<string, number>; applied: number } {
  const before = scores[teamId] ?? 0;
  const after = Math.max(0, before + delta);
  return { scores: { ...scores, [teamId]: after }, applied: after - before };
}

/** The lowest-scoring team, earlier teams first on a level score. */
export function lowestTeam(state: QuizState, roster: Roster): string | null {
  let lowest: string | null = null;
  for (const id of teamIds(state, roster)) {
    if (lowest === null || state.scores[id] < state.scores[lowest]) lowest = id;
  }
  return lowest;
}

/** The team a player acts for, or a refusal. */
export function playerTeam(
  actor: Actor,
  roster: Roster,
): { participantId: string; teamId: string } {
  if (actor.role !== 'player') notAllowed('Only players can do this.');
  const player = roster.players.find((entry) => entry.participantId === actor.participantId);
  if (!player || player.left || !player.teamId) notAllowed('You are not on a team in this game.');
  return { participantId: player.participantId, teamId: player.teamId };
}

export function requireTeam(state: QuizState, teamId: unknown): string {
  if (typeof teamId !== 'string' || !(teamId in state.scores))
    invalidAction('Choose a team in this game.');
  return teamId;
}

/** Every square of a round played. */
export function roundComplete(state: QuizState, setup: QuizSetup, round: number): boolean {
  const board = setup.rounds[round];
  if (!board) return true;
  return board.categories.every((_, category) =>
    [1, 2, 3, 4, 5].every((level) => squareKey({ round, category, level }) in state.done),
  );
}
