// Dealing: one challenge per player in pool order, each before any twice, teammates kept
// apart on repeats, and opponents drawn from a random team able to field the side, taking
// first the members named least often.
import { nowMs, presentMembers, teamOf, withChallenge } from './state.ts';
import type { Challenge, ChallengesState, Ctx, PoolChallenge } from './types.ts';
import type { Roster } from '../types.ts';

/** Whether a pool entry can be played by this holder's team against some other team. */
export function playableFor(entry: PoolChallenge, holder: string, roster: Roster): boolean {
  if (entry.form !== 'matched') return true;
  const side = entry.sideSize ?? 1;
  const team = teamOf(roster, holder);
  if (presentMembers(roster, team).length < side) return false;
  return roster.teams.some(
    (other) => other.id !== team && presentMembers(roster, other.id).length >= side,
  );
}

export function newChallenge(entry: PoolChallenge, pos: number, ctx: Ctx): Challenge {
  return {
    pos,
    itemId: entry.itemId,
    equipment: entry.equipment,
    side: entry.form === 'matched' ? (entry.sideSize ?? 1) : 0,
    attempts: entry.attempts,
    passesNeeded: entry.passesNeeded,
    timeLimitMs: (entry.timeLimitSeconds ?? ctx.config.defaultTimeLimitSeconds) * 1000,
    phase: 'waiting',
    since: nowMs(ctx),
    clock: null,
    played: [],
    result: null,
    oppTeam: null,
    opponents: [],
    partners: [],
    readyAt: null,
    answers: {},
    endPass: null,
    undo: null,
  };
}

/** The next pool position for this holder, and the deck left after taking it. */
export function nextFromDeck(
  state: ChallengesState,
  holder: string,
  roster: Roster,
  ctx: Ctx,
  exclude: number | null = null,
): { pos: number; deck: number[] } | null {
  const pool = ctx.setup.pool ?? [];
  const playable = (pos: number) =>
    pos !== exclude && Boolean(pool[pos]) && playableFor(pool[pos], holder, roster);
  // Where repeats are needed, prefer one no teammate holds.
  const team = teamOf(roster, holder);
  const mates = new Set(
    Object.entries(state.challenges)
      .filter(([id]) => id !== holder && teamOf(roster, id) === team)
      .map(([, challenge]) => challenge.pos),
  );
  const pick = (deck: number[]) =>
    deck.find((pos) => playable(pos) && !mates.has(pos)) ?? deck.find(playable);
  const fromDeck = pick(state.deck);
  if (fromDeck !== undefined) {
    return { pos: fromDeck, deck: state.deck.filter((pos) => pos !== fromDeck) };
  }
  // A new pass over the whole pool.
  const all = pool.map((_, pos) => pos);
  const pos = pick(all);
  if (pos === undefined) return null;
  return { pos, deck: all.filter((at) => at !== pos) };
}

/** Deals this holder the next playable challenge (not `exclude`), replacing any they had. */
export function dealTo(
  state: ChallengesState,
  holder: string,
  roster: Roster,
  ctx: Ctx,
  exclude: number | null = null,
): ChallengesState {
  const next = nextFromDeck(state, holder, roster, ctx, exclude);
  if (!next) return state;
  const entry = (ctx.setup.pool ?? [])[next.pos];
  let dealt: ChallengesState = withChallenge(
    { ...state, deck: next.deck },
    holder,
    newChallenge(entry, next.pos, ctx),
  );
  if (entry.form === 'matched') dealt = drawOpponents(dealt, holder, roster, ctx);
  return dealt;
}

function leastNamed(
  state: ChallengesState,
  candidates: string[],
  count: number,
  ctx: Ctx,
): string[] {
  return candidates
    .map((id) => ({ id, named: state.oppCount[id] ?? 0, tie: ctx.random() }))
    .sort((a, b) => a.named - b.named || a.tie - b.tie)
    .slice(0, count)
    .map((entry) => entry.id);
}

function counted(state: ChallengesState, ids: string[], by: number): ChallengesState {
  const oppCount = { ...state.oppCount };
  for (const id of ids) oppCount[id] = Math.max(0, (oppCount[id] ?? 0) + by);
  return { ...state, oppCount };
}

/**
 * Fills a matched challenge's opponents. With `keepTeam` able to field the side, the empty
 * places are filled from it; otherwise a new team is drawn at random and named afresh.
 */
export function drawOpponents(
  state: ChallengesState,
  holder: string,
  roster: Roster,
  ctx: Ctx,
  keepTeam: string | null = null,
): ChallengesState {
  const challenge = state.challenges[holder];
  if (!challenge || challenge.side === 0) return state;
  const ownTeam = teamOf(roster, holder);
  const kept = challenge.opponents.filter((id) => presentMembers(roster, keepTeam).includes(id));
  if (
    keepTeam &&
    keepTeam !== ownTeam &&
    presentMembers(roster, keepTeam).length >= challenge.side
  ) {
    const free = presentMembers(roster, keepTeam).filter((id) => !kept.includes(id));
    const added = leastNamed(state, free, challenge.side - kept.length, ctx);
    return withChallenge(counted(state, added, 1), holder, {
      ...challenge,
      oppTeam: keepTeam,
      opponents: [...kept, ...added],
      readyAt: null,
    });
  }
  const teams = roster.teams.filter(
    (team) => team.id !== ownTeam && presentMembers(roster, team.id).length >= challenge.side,
  );
  // Released first so they can be named again.
  let next = counted(state, challenge.opponents, -1);
  if (teams.length === 0) {
    return withChallenge(next, holder, { ...challenge, opponents: [], readyAt: null });
  }
  const team = teams[Math.min(teams.length - 1, Math.floor(ctx.random() * teams.length))];
  const opponents = leastNamed(next, presentMembers(roster, team.id), challenge.side, ctx);
  next = counted(next, opponents, 1);
  return withChallenge(next, holder, {
    ...challenge,
    oppTeam: team.id,
    opponents,
    readyAt: null,
  });
}

/** An opponent left before the clock started: another from that team, or a new team. */
export function replaceOpponent(
  state: ChallengesState,
  holder: string,
  leaver: string,
  roster: Roster,
  ctx: Ctx,
): ChallengesState {
  const challenge = state.challenges[holder];
  const without = withChallenge(counted(state, [leaver], -1), holder, {
    ...challenge,
    opponents: challenge.opponents.filter((id) => id !== leaver),
    readyAt: null,
  });
  return drawOpponents(without, holder, roster, ctx, challenge.oppTeam);
}
