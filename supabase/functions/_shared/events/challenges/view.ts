// What every screen receives. Nothing in this event is private, so every role gets the same
// projection; the host's adds what needs them and who is still to play. Names and
// instructions come from the frozen pool for dealt challenges only: the undealt deck never
// leaves the server.
import type { Actor, Attention, Roster } from '../types.ts';
import { outstanding, present, rosterPlayer, startBlock, teamShares, unplayable } from './state.ts';
import type { ChallengesState, ChallengesView, ChallengeView, Ctx, NeedsYou } from './types.ts';

const RESULT_DUE_MS = 60_000;
const WAIT_DUE_MS = 120_000;

export function needsYou(state: ChallengesState, roster: Roster): NeedsYou[] {
  const list: NeedsYou[] = [];
  for (const [holder, challenge] of Object.entries(state.challenges)) {
    const here = present(roster, holder);
    const unfinished = challenge.phase !== 'done' && challenge.phase !== 'withdrawn';
    if (challenge.phase === 'disputed') {
      list.push({ kind: 'disputed', holder, due: challenge.since });
    }
    if (here && unfinished && rosterPlayer(roster, holder)?.hasDevice === false) {
      list.push({ kind: 'noPhone', holder, due: 0 });
    }
    if (challenge.phase === 'stopped') {
      list.push({ kind: 'noResult', holder, due: challenge.since + RESULT_DUE_MS });
    }
    if (challenge.phase === 'waiting' && challenge.readyAt !== null) {
      list.push({ kind: 'waiting', holder, due: challenge.readyAt + WAIT_DUE_MS });
    }
    if (challenge.phase === 'between') {
      list.push({ kind: 'waiting', holder, due: challenge.since + WAIT_DUE_MS });
    }
    if (here && challenge.phase === 'waiting') {
      const reason = unplayable(state, holder, challenge, roster);
      if (reason) list.push({ kind: 'unplayable', holder, due: 0, detail: reason });
    }
  }
  for (const player of roster.players) {
    if (!player.left && player.teamId && !state.challenges[player.participantId]) {
      list.push({ kind: 'noChallenge', holder: player.participantId, due: 0 });
    }
  }
  return list.sort((a, b) => a.due - b.due);
}

export function challengesView(
  state: ChallengesState,
  viewer: Actor,
  roster: Roster,
  ctx: Ctx,
): ChallengesView {
  const pool = ctx.setup.pool ?? [];
  const shares = teamShares(state, roster);
  const challenges: ChallengeView[] = Object.entries(state.challenges).map(
    ([holder, challenge]) => {
      const entry = pool[challenge.pos];
      const authors: Record<string, number> = {};
      if (challenge.undo?.answers) {
        for (const [id, value] of Object.entries(challenge.undo.answers)) authors[id] = value.at;
      }
      // Empty and default fields are left out to keep the live message small.
      const view: ChallengeView = {
        holder,
        name: entry?.name ?? 'A challenge',
        instructions: entry?.instructions ?? '',
        side: challenge.side,
        attempts: challenge.attempts,
        passesNeeded: challenge.passesNeeded,
        timeLimitMs: challenge.timeLimitMs,
        phase: challenge.phase,
        since: challenge.since,
      };
      if (challenge.equipment.length) view.equipment = challenge.equipment;
      if (challenge.clock) view.clock = challenge.clock;
      if (challenge.played.length) view.played = challenge.played;
      if (challenge.result) view.result = challenge.result;
      if (challenge.oppTeam) view.oppTeam = challenge.oppTeam;
      if (challenge.opponents.length) view.opponents = challenge.opponents;
      if (challenge.partners.length) view.partners = challenge.partners;
      if (challenge.readyAt !== null) view.readyAt = challenge.readyAt;
      if (Object.keys(challenge.answers).length) view.answers = challenge.answers;
      if (challenge.endPass) view.endPass = challenge.endPass;
      if (challenge.undo) {
        view.undo = { by: challenge.undo.by, at: challenge.undo.at, kind: challenge.undo.kind };
        if (Object.keys(authors).length) view.undo.authors = authors;
      }
      const block = startBlock(state, holder, roster);
      if (block) view.block = block;
      return view;
    },
  );
  const view: ChallengesView = {
    open: state.open,
    lastCall: state.lastCall,
    passPoints: ctx.config.passPoints,
    teamBonus: ctx.config.teamBonus,
    players: roster.players.map((player) => ({
      id: player.participantId,
      name: player.displayName,
      teamId: player.teamId,
      left: player.left,
      late: player.joinedLate,
    })),
    teams: roster.teams.map((team) => ({
      id: team.id,
      name: team.name,
      passed: shares[team.id]?.passed ?? 0,
      recorded: shares[team.id]?.recorded ?? 0,
    })),
    challenges,
    without: roster.players
      .filter((player) => !player.left && player.teamId && !state.challenges[player.participantId])
      .map((player) => player.participantId),
    equipment: Object.entries(state.equipment).map(([key, unit]) => ({
      key,
      name: unit.name,
      count: unit.count,
      holds: unit.holds,
    })),
    swaps: state.swaps,
    log: state.log,
  };
  if (viewer.role === 'host') {
    view.host = { needsYou: needsYou(state, roster), outstanding: outstanding(state, roster) };
  }
  return view;
}

/** During last call, everyone still to play is asked to check their phone. */
export function lastCallAttention(state: ChallengesState, roster: Roster): Attention | null {
  if (!state.lastCall) return null;
  const waiting = Object.entries(state.challenges)
    .filter(
      ([holder, challenge]) =>
        present(roster, holder) && challenge.phase !== 'done' && challenge.phase !== 'withdrawn',
    )
    .map(([holder]) => holder);
  if (waiting.length === 0) return null;
  return { message: 'Last call: play your challenge now', participantIds: waiting };
}
