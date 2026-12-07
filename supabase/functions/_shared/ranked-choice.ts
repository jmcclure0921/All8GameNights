// Instant-runoff counting for team-name votes. Pure, so it runs anywhere and is unit tested.
//
// Each round counts every ballot for its highest-ranked option still standing. An option
// with more than half of those ballots wins. Otherwise the option with the fewest is
// eliminated (options nobody ranks first count as zero) and its ballots move to their next
// choice. A tie for fewest, or a final tie, is decided by `random`. With no ballot ranking
// any option still standing there is no winner.

export interface Round {
  counts: Record<string, number>;
  eliminated: string | null;
}

export interface Count {
  winner: string | null;
  rounds: Round[];
}

/** Picks one of `ids` using `random` in [0, 1). */
function pick(ids: string[], random: () => number): string {
  const index = Math.min(ids.length - 1, Math.floor(random() * ids.length));
  return ids[index];
}

export function instantRunoff(
  optionIds: string[],
  ballots: string[][],
  random: () => number,
): Count {
  const standing = new Set(optionIds);
  const rounds: Round[] = [];
  while (standing.size > 0) {
    const counts: Record<string, number> = {};
    for (const id of optionIds) if (standing.has(id)) counts[id] = 0;
    let active = 0;
    for (const ballot of ballots) {
      const choice = ballot.find((id) => standing.has(id));
      if (choice === undefined) continue;
      counts[choice] += 1;
      active += 1;
    }
    if (active === 0) {
      rounds.push({ counts, eliminated: null });
      return { winner: null, rounds };
    }
    const entries = Object.entries(counts);
    const top = Math.max(...entries.map(([, count]) => count));
    if (top * 2 > active) {
      rounds.push({ counts, eliminated: null });
      return { winner: entries.find(([, count]) => count === top)![0], rounds };
    }
    if (standing.size === 1) {
      rounds.push({ counts, eliminated: null });
      return { winner: [...standing][0], rounds };
    }
    const fewest = Math.min(...entries.map(([, count]) => count));
    const lowest = entries.filter(([, count]) => count === fewest).map(([id]) => id);
    // Every option still standing is level: the winner is drawn from them.
    if (lowest.length === standing.size) {
      rounds.push({ counts, eliminated: null });
      return { winner: pick(lowest, random), rounds };
    }
    const eliminated = pick(lowest, random);
    standing.delete(eliminated);
    rounds.push({ counts, eliminated });
  }
  return { winner: null, rounds };
}

/**
 * Options in the order the vote prefers them: the winner, then the winner once that one is
 * set aside, and so on, stopping when no ballot ranks any option left. Used when a winner
 * clashes with a name already taken.
 */
export function preferenceOrder(
  optionIds: string[],
  ballots: string[][],
  random: () => number,
): string[] {
  const order: string[] = [];
  let remaining = [...optionIds];
  while (remaining.length > 0) {
    const { winner } = instantRunoff(remaining, ballots, random);
    if (winner === null) break;
    order.push(winner);
    remaining = remaining.filter((id) => id !== winner);
  }
  return order;
}

/**
 * A repeatable stand-in for chance, for the live standing: the same ballots always show
 * the same leader, so the screen does not flicker between tied options.
 */
export function steadyRandom(seed: string): () => number {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) >>> 0;
    state = Math.imul(state ^ (state >>> 13), 3266489909) >>> 0;
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}
