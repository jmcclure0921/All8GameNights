import type { LeaderboardEntry, Participant, Winner } from '../tournament/types';

export function sortLeaderboardEntries(entries: LeaderboardEntry[]) {
  return [...entries].sort((left, right) => right.date.localeCompare(left.date));
}

export function deriveWinners(
  participants: Pick<Participant, 'displayName' | 'score'>[],
): Winner[] {
  if (participants.length === 0) return [];
  const topScore = Math.max(...participants.map(({ score }) => score));
  // Nobody scored: nobody won.
  if (topScore <= 0) return [];
  return participants
    .filter(({ score }) => score === topScore)
    .map(({ displayName, score }) => ({ displayName, score }));
}

/** "310 of 420 (74%)", or just the points when nothing was possible. */
export function shareText(earned: number, possible: number) {
  if (possible <= 0) return `${earned} points`;
  return `${earned} of ${possible} (${Math.round((earned / possible) * 100)}%)`;
}
