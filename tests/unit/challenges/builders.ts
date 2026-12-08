// Test builders for Challenges: rosters with uneven teams, original sample challenges,
// libraries with equipment and usage, setups with a pool, a fixed clock and seeded random.
import { challenges } from '../../../supabase/functions/_shared/events/challenges/index.ts';
import { reduce } from '../../../supabase/functions/_shared/events/challenges/reduce.ts';
import type {
  ChallengeItem,
  ChallengesConfig,
  ChallengesSetup,
  ChallengesState,
  Ctx,
  PoolChallenge,
} from '../../../supabase/functions/_shared/events/challenges/types.ts';
import type {
  Actor,
  LibraryEntry,
  Roster,
  RosterPlayer,
} from '../../../supabase/functions/_shared/events/types.ts';

export const plugin = challenges;
export const T0 = Date.parse('2026-12-08T20:00:00.000Z');
export const NOW = new Date(T0);
export const host: Actor = { role: 'host', participantId: null };
export const viewer: Actor = { role: 'viewer', participantId: null };
export const system: Actor = { role: 'system' };
export const as = (id: string): Actor => ({ role: 'player', participantId: id });

/** A small seeded generator, so deals are the same every run. */
export function seeded(seed = 7): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function player(
  id: string,
  teamId: string | null,
  extra: Partial<RosterPlayer> = {},
): RosterPlayer {
  return {
    participantId: id,
    displayName: id.toUpperCase(),
    teamId,
    joinedLate: false,
    hasDevice: true,
    left: false,
    ...extra,
  };
}

/** Red has three (r1-r3), blue two (b1, b2), green two (g1, g2). */
export function roster(changes: Record<string, Partial<RosterPlayer>> = {}): Roster {
  const players = [
    player('r1', 'red'),
    player('r2', 'red'),
    player('r3', 'red'),
    player('b1', 'blue'),
    player('b2', 'blue'),
    player('g1', 'green'),
    player('g2', 'green'),
  ].map((entry) => ({ ...entry, ...(changes[entry.participantId] ?? {}) }));
  return {
    players,
    teams: [
      { id: 'red', name: 'Red Kites' },
      { id: 'blue', name: 'Blue Herons' },
      { id: 'green', name: 'Green Otters' },
    ],
  };
}

/** Two teams of two: red (r1, r2) and blue (b1, b2). */
export function smallRoster(changes: Record<string, Partial<RosterPlayer>> = {}): Roster {
  const players = [
    player('r1', 'red'),
    player('r2', 'red'),
    player('b1', 'blue'),
    player('b2', 'blue'),
  ].map((entry) => ({ ...entry, ...(changes[entry.participantId] ?? {}) }));
  return {
    players,
    teams: [
      { id: 'red', name: 'Red Kites' },
      { id: 'blue', name: 'Blue Herons' },
    ],
  };
}

let counter = 0;
export function itemId(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
}

export function item(name: string, extra: Partial<ChallengeItem> = {}): ChallengeItem {
  return {
    name,
    instructions: `Instructions for ${name}.`,
    form: 'solo',
    sideSize: null,
    equipment: [],
    attempts: 1,
    passesNeeded: 1,
    timeLimitSeconds: null,
    ...extra,
  };
}

export function entry(
  value: ChallengeItem,
  extra: Partial<LibraryEntry<ChallengeItem>> = {},
): LibraryEntry<ChallengeItem> {
  return { id: itemId(), item: value, used: false, archived: false, usage: [], ...extra };
}

/** Original sample challenges for tests. */
export const SAMPLE = [
  'Stack Five Cups',
  'Paper Plane Glide',
  'Coin Spin Count',
  'Hum A Tune Backwards',
  'Balance A Spoon',
  'Sock Toss',
  'Tongue Twister Sprint',
  'Alphabet Of Fruits',
  'Card House Two Floors',
  'One-Hand Lap',
];

export function poolEntry(name: string, extra: Partial<PoolChallenge> = {}): PoolChallenge {
  return {
    itemId: itemId(),
    name,
    instructions: `Instructions for ${name}.`,
    form: 'solo',
    sideSize: null,
    equipment: [],
    attempts: 1,
    passesNeeded: 1,
    timeLimitSeconds: null,
    ...extra,
  };
}

export const CONFIG: ChallengesConfig = {
  passPoints: 100,
  teamBonus: 100,
  defaultTimeLimitSeconds: 60,
};

export function setupWith(
  pool: PoolChallenge[],
  equipmentList: ChallengesSetup['equipmentList'] = [],
): ChallengesSetup {
  return { equipment: {}, leftOut: [], newFirst: false, equipmentList, pool };
}

export function ctxAt(setup: ChallengesSetup, at = T0, random = seeded(), config = CONFIG): Ctx {
  return { config, setup, now: new Date(at), random };
}

/** A game ready to play: dealt, and with play opened by the host. */
export function started(
  pool: PoolChallenge[],
  options: {
    roster?: Roster;
    equipmentList?: ChallengesSetup['equipmentList'];
    open?: boolean;
    seed?: number;
  } = {},
): { state: ChallengesState; setup: ChallengesSetup; roster: Roster } {
  const setup = setupWith(pool, options.equipmentList ?? []);
  const theRoster = options.roster ?? roster();
  let state = challenges.init(theRoster, ctxAt(setup, T0, seeded(options.seed))) as ChallengesState;
  if (options.open !== false) {
    state = reduce(state, { type: 'openPlay', payload: null }, host, theRoster, ctxAt(setup));
  }
  return { state, setup, roster: theRoster };
}

/** Gives a holder a specific pool entry (by position) so a test controls who holds what. */
export function give(
  state: ChallengesState,
  setup: ChallengesSetup,
  holder: string,
  pos: number,
  at = T0,
): ChallengesState {
  const entryAt = setup.pool![pos];
  return {
    ...state,
    challenges: {
      ...state.challenges,
      [holder]: {
        pos,
        itemId: entryAt.itemId,
        equipment: entryAt.equipment,
        side: entryAt.form === 'matched' ? (entryAt.sideSize ?? 1) : 0,
        attempts: entryAt.attempts,
        passesNeeded: entryAt.passesNeeded,
        timeLimitMs: (entryAt.timeLimitSeconds ?? 60) * 1000,
        phase: 'waiting',
        since: at,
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
      },
    },
  };
}

/** Runs one action; `at` is milliseconds after T0. */
export function act(
  state: ChallengesState,
  setup: ChallengesSetup,
  theRoster: Roster,
  actor: Actor,
  type: string,
  payload: unknown = null,
  at = 0,
): ChallengesState {
  return reduce(state, { type, payload }, actor, theRoster, ctxAt(setup, T0 + at));
}

/** Expects an action to be refused, returning the message. */
export function refused(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Expected the action to be refused.');
}
