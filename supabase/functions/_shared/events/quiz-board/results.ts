// Finishing: teams ranked by score, tournament points by place for every member, ties on
// a scoring place sent to a tie-breaker (or left to stand), and the recap.
import type { EventResults, Roster, TieBreak } from '../types.ts';
import { teamIds } from './state.ts';
import type { QuizConfig, QuizState, Recap } from './types.ts';

function sameSet(left: string[], right: string[]) {
  return left.length === right.length && left.every((id) => right.includes(id));
}

/**
 * Places, best first: each entry is the teams sharing that place and its number. Teams
 * level on a scoring place (first to third, score above zero) are split by their tie-break
 * when there is one; otherwise they are reported as unresolved.
 */
export function rankTeams(
  state: QuizState,
  roster: Roster,
  tieBreaks: TieBreak[] = [],
): { places: { place: number; ids: string[] }[]; unresolved: { place: number; ids: string[] }[] } {
  const ids = teamIds(state, roster);
  const scores = [...new Set(ids.map((id) => state.scores[id] ?? 0))].sort((a, b) => b - a);
  const places: { place: number; ids: string[] }[] = [];
  const unresolved: { place: number; ids: string[] }[] = [];
  let place = 1;
  for (const score of scores) {
    const group = ids.filter((id) => (state.scores[id] ?? 0) === score);
    if (group.length > 1 && place <= 3 && score > 0) {
      const settled = tieBreaks.find((entry) => sameSet(entry.ids, group));
      if (!settled) {
        unresolved.push({ place, ids: group });
      } else {
        let at = place;
        for (const level of settled.order) {
          places.push({ place: at, ids: [...level] });
          at += level.length;
        }
      }
    } else {
      places.push({ place, ids: group });
    }
    place += group.length;
  }
  return { places, unresolved };
}

export function recapOf(state: QuizState, roster: Roster): Recap {
  const ids = teamIds(state, roster);
  const top = Math.max(0, ...ids.map((id) => state.scores[id] ?? 0));
  const winners = top > 0 ? ids.filter((id) => state.scores[id] === top) : [];
  let fastest: Recap['fastest'] = null;
  for (const [participantId, count] of Object.entries(state.stats.firstBuzzes)) {
    if (count > 0 && (!fastest || count > fastest.count)) fastest = { participantId, count };
  }
  const stealCounts = Object.values(state.stats.steals).filter((count) => count > 0);
  const most = stealCounts.length ? Math.max(...stealCounts) : 0;
  return {
    winners,
    fastest,
    mostSteals:
      most > 0
        ? { teamIds: ids.filter((id) => state.stats.steals[id] === most), count: most }
        : null,
    biggestStake: state.stats.biggestStake,
  };
}

export function quizResults(
  state: QuizState,
  roster: Roster,
  config: QuizConfig,
  tieBreaks?: TieBreak[],
): EventResults {
  const { places, unresolved } = rankTeams(state, roster, tieBreaks);
  const usedItemIds = [...state.usedItemIds];
  if (unresolved.length > 0) return { players: {}, unresolved, usedItemIds };
  const pointsByTeam: Record<string, number> = {};
  for (const { place, ids } of places) {
    for (const id of ids) {
      const score = state.scores[id] ?? 0;
      pointsByTeam[id] = place <= 3 && score > 0 ? config.placePoints[place - 1] : 0;
    }
  }
  const possible = config.placePoints[0];
  return {
    players: Object.fromEntries(
      roster.players.map((player) => [
        player.participantId,
        { points: player.teamId ? (pointsByTeam[player.teamId] ?? 0) : 0, possible },
      ]),
    ),
    teams: Object.fromEntries(teamIds(state, roster).map((id) => [id, state.scores[id] ?? 0])),
    recap: recapOf(state, roster),
    usedItemIds,
  };
}
