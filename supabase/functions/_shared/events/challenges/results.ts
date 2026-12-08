// Scoring: the pass points for your own pass, plus the team bonus times the share of your
// teammates' recorded challenges that were passed. A challenge with no result is left out of
// everything. Teams rank by share passed, level teams level; the recap carries names.
import type { EventResults, Roster } from '../types.ts';
import { nameOf, outstanding, teamShares } from './state.ts';
import type {
  ChallengesConfig,
  ChallengesRecap,
  ChallengesSetup,
  ChallengesState,
} from './types.ts';

/** Compares shares as exact fractions, highest first; teams with nothing recorded last. */
function compareShares(
  a: { passed: number; recorded: number },
  b: { passed: number; recorded: number },
): number {
  if (a.recorded === 0 || b.recorded === 0)
    return (b.recorded > 0 ? 1 : 0) - (a.recorded > 0 ? 1 : 0);
  return b.passed * a.recorded - a.passed * b.recorded;
}

export function challengesResults(
  state: ChallengesState,
  roster: Roster,
  config: ChallengesConfig,
  setup: ChallengesSetup,
): EventResults {
  const players: EventResults['players'] = {};
  const recapPlayers: ChallengesRecap['players'] = [];
  const pool = setup.pool ?? [];
  for (const player of roster.players) {
    if (!player.teamId) continue;
    const own = state.challenges[player.participantId];
    const mates = roster.players
      .filter(
        (other) => other.teamId === player.teamId && other.participantId !== player.participantId,
      )
      .map((other) => state.challenges[other.participantId]?.result)
      .filter((result) => result !== null && result !== undefined);
    const passedMates = mates.filter((result) => result.passed).length;
    const ownResult = own?.result ?? null;
    const points =
      (ownResult?.passed ? config.passPoints : 0) +
      (mates.length > 0 ? Math.round((config.teamBonus * passedMates) / mates.length) : 0);
    const possible =
      (ownResult ? config.passPoints : 0) + (mates.length > 0 ? config.teamBonus : 0);
    if (possible > 0) players[player.participantId] = { points, possible };
    if (own) {
      recapPlayers.push({
        participantId: player.participantId,
        name: player.displayName,
        teamId: player.teamId,
        challenge: pool[own.pos]?.name ?? 'A challenge',
        passed: ownResult ? ownResult.passed : null,
        ms: ownResult && own.played.length > 0 ? ownResult.ms : null,
        timedOut: ownResult?.timedOut ?? false,
        points: possible > 0 ? points : null,
      });
    }
  }

  const shares = teamShares(state, roster);
  const ranked = roster.teams
    .map((team) => ({ team, ...(shares[team.id] ?? { passed: 0, recorded: 0 }) }))
    .sort((a, b) => compareShares(a, b));
  const teams: Record<string, number> = {};
  const teamLabels: Record<string, string> = {};
  for (const entry of ranked) {
    teams[entry.team.id] =
      entry.recorded === 0 ? 0 : Math.round((100 * entry.passed) / entry.recorded);
    teamLabels[entry.team.id] = `${entry.passed} of ${entry.recorded}`;
  }
  const recorded = ranked.filter((entry) => entry.recorded > 0);
  const best =
    recorded.length === 0
      ? []
      : recorded
          .filter((entry) => compareShares(entry, recorded[0]) === 0)
          .map((entry) => entry.team.id);

  let fastest: ChallengesRecap['fastest'] = null;
  for (const entry of recapPlayers) {
    if (entry.passed !== true || entry.ms === null || entry.ms <= 0) continue;
    if (!fastest || entry.ms < fastest.ms) {
      fastest = {
        participantId: entry.participantId,
        name: entry.name,
        challenge: entry.challenge,
        ms: entry.ms,
      };
    }
  }

  const recap: ChallengesRecap = {
    players: recapPlayers,
    teams: ranked.map((entry, index) => ({
      teamId: entry.team.id,
      name: entry.team.name,
      passed: entry.passed,
      recorded: entry.recorded,
      level:
        (index > 0 && compareShares(entry, ranked[index - 1]) === 0) ||
        (index < ranked.length - 1 && compareShares(entry, ranked[index + 1]) === 0),
    })),
    best,
    fastest,
  };
  return { players, teams, teamLabels, usedItemIds: state.usedItemIds, recap };
}

/** Names of those still to play, for the host's warning before finishing. */
export function finishWarning(state: ChallengesState, roster: Roster): string | null {
  const left = outstanding(state, roster);
  if (left.length === 0) return null;
  const names = left.map((id) => nameOf(roster, id));
  const shown =
    names.length > 8
      ? `${names.slice(0, 8).join(', ')} and ${names.length - 8} more`
      : names.join(', ');
  return `Still to play: ${shown}. Their challenges will score nothing.`;
}
