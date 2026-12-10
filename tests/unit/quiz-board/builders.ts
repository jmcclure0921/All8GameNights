// Test builders for Quiz Board: rosters, libraries of original sample questions, setups,
// and states at each phase.
import { quizBoard } from '../../../supabase/functions/_shared/events/quiz-board/index.ts';
import type {
  QuizItem,
  QuizSetup,
  QuizState,
} from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import type {
  Actor,
  EventAction,
  LibraryEntry,
  Roster,
  RosterPlayer,
} from '../../../supabase/functions/_shared/events/types.ts';

export const plugin = quizBoard;
export const NOW = new Date('2026-12-08T20:00:00.000Z');
export const host: Actor = { role: 'host', participantId: null };
export const viewer: Actor = { role: 'viewer', participantId: null };
export const system: Actor = { role: 'system' };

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

/** Three teams of two: red (r1, r2), blue (b1, b2), green (g1, g2). */
export function roster(changes: Record<string, Partial<RosterPlayer>> = {}): Roster {
  const players = [
    player('r1', 'red'),
    player('r2', 'red'),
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

export const as = (id: string): Actor => ({ role: 'player', participantId: id });

let counter = 0;
export function itemId(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
}

export function entry(
  item: QuizItem,
  extra: Partial<LibraryEntry<QuizItem>> = {},
): LibraryEntry<QuizItem> {
  return { id: itemId(), item, used: false, archived: false, usage: [], ...extra };
}

export const CATEGORIES = [
  'Rivers',
  'Kitchen Science',
  'Board Games',
  'Space',
  'Inventions',
  'Weather',
  'Maps',
  'Music',
];

/** An original sample question for a category and level. */
export function sample(category: string, level: QuizItem['level'], n = 1): QuizItem {
  return {
    category,
    level,
    question: `Sample ${category} question ${n} at ${level === 'final' ? 'the final' : `difficulty ${level}`}`,
    answer: `${category} answer ${level} ${n}`,
  };
}

/** A library with `perLevel` questions at each level in each category, and two finals. */
export function library(
  categories = CATEGORIES.slice(0, 6),
  perLevel = 2,
): LibraryEntry<QuizItem>[] {
  const entries: LibraryEntry<QuizItem>[] = [];
  for (const category of categories) {
    for (const level of [1, 2, 3, 4, 5] as const) {
      for (let n = 1; n <= perLevel; n += 1) entries.push(entry(sample(category, level, n)));
    }
  }
  entries.push(entry(sample('Last Word', 'final', 1)));
  entries.push(entry(sample('Last Word', 'final', 2)));
  return entries;
}

export function setupCtx(
  entries: LibraryEntry<QuizItem>[],
  phase: 'save' | 'start' = 'save',
  seed = 0.3,
) {
  let value = seed;
  return {
    phase,
    random: () => {
      value = (value * 9301 + 0.49297) % 1;
      return value;
    },
    library: {
      list: async () => entries as LibraryEntry<unknown>[],
      get: async (ids: string[]) =>
        entries.filter((found) => ids.includes(found.id)) as LibraryEntry<unknown>[],
    },
  };
}

export async function validate(
  input: unknown,
  entries: LibraryEntry<QuizItem>[],
  phase: 'save' | 'start' = 'save',
) {
  return plugin.setup!.validate(input, setupCtx(entries, phase) as never);
}

/**
 * A complete setup: `rounds` rounds of three categories each, one wager square per round at
 * the given spot (default: the first category's level 5), and a final question.
 */
export async function fullSetup(
  entries = library(),
  options: { rounds?: number; wager?: [number, number] | null; final?: boolean } = {},
): Promise<QuizSetup> {
  const rounds = options.rounds ?? 2;
  const wager = options.wager === undefined ? ([0, 5] as [number, number]) : options.wager;
  const input = {
    rounds: Array.from({ length: rounds }, (_, round) => ({
      categories: CATEGORIES.slice(round * 3, round * 3 + 3).map((name) => ({ name })),
      wagerCount: wager ? 1 : 0,
      wagerSquares: wager ? [wager] : [],
    })),
    final: { on: options.final !== false },
    drawFinal: options.final !== false,
  };
  const { setup } = await validate(input, entries);
  return setup;
}

export function ctx(setup: QuizSetup, now = NOW, random = () => 0) {
  return { config: plugin.defaultConfig, setup, now, random };
}

export async function start(setup: QuizSetup, people = roster()): Promise<QuizState> {
  return plugin.init(people, ctx(setup)) as QuizState;
}

/** Applies actions in turn; each step is [actor, type, payload?, now?]. */
export function run(
  state: QuizState,
  setup: QuizSetup,
  steps: [Actor, string, unknown?, Date?][],
  people = roster(),
): QuizState {
  let current = state;
  for (const [actor, type, payload, now] of steps) {
    const action: EventAction = { type, payload: payload ?? null };
    current = JSON.parse(
      JSON.stringify(plugin.reduce(current, action, actor, people, ctx(setup, now ?? NOW))),
    ) as QuizState;
  }
  return current;
}

/** On the board of round 1, red picking. */
export async function onBoard(setup?: QuizSetup) {
  const board = setup ?? (await fullSetup());
  const state = run(await start(board), board, [[host, 'startRound']]);
  return { setup: board, state: { ...state, picking: 'red' } };
}

/** A question shown with buzzers open: round 1, second category, level 2 (value 200). */
export async function openQuestion(setup?: QuizSetup) {
  const { setup: board, state } = await onBoard(setup);
  return {
    setup: board,
    state: run(state, board, [
      [host, 'preview', { category: 1, level: 2 }],
      [host, 'show'],
      [host, 'openBuzzers'],
    ]),
  };
}

export function view(state: QuizState, setup: QuizSetup, actor: Actor, people = roster()) {
  return plugin.view(state, actor, people, ctx(setup));
}
