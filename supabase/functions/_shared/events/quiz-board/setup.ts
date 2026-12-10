// Quiz Board's setup: rounds of categories drawn from the library, wager squares, and the
// final question. The host's device sends choices (category names, square item ids, and
// commands such as "fill for me" or "swap"); question content is always copied from the
// library here, never taken from the device. At Start the same pass redraws anything played
// since, refreshes anything edited, and places wager squares not yet placed.
import { EventError, type LibraryEntry, type SetupContext } from '../types.ts';
import { categoryKey, safeItem, tidy } from './library.ts';
import type {
  EntryMode,
  FinalSetup,
  QuizConfig,
  QuizItem,
  QuizSetup,
  RoundSetup,
  Square,
  SquareRef,
} from './types.ts';

export const MAX_ROUNDS = 5;
export const MIN_CATEGORIES = 3;
export const MAX_CATEGORIES = 6;
export const SUGGESTED_CATEGORIES = 4;
export const LEVELS = [1, 2, 3, 4, 5] as const;
export const MAX_GUARANTEED_STAKE = 5000;

export function squareValue(round: number, level: number): number {
  return level * 100 * (round + 1);
}

/** The highest value on a round's board. */
export function topValue(round: number): number {
  return squareValue(round, 5);
}

/** Minutes: one a square, three a round change, eight for the final, three to start. */
export function estimateMinutes(setup: QuizSetup): number {
  const squares = setup.rounds.reduce((sum, round) => sum + round.categories.length * 5, 0);
  return squares + (setup.rounds.length - 1) * 3 + (setup.final.on ? 8 : 0) + 3;
}

export function initialSetup(): QuizSetup {
  return {
    rounds: [{ categories: [], wagerCount: 1, wagerSquares: [] }],
    final: {
      on: true,
      square: null,
      guaranteedStake: null,
      wagersOn: 'phones',
      answersOn: 'phones',
    },
  };
}

function invalid(message: string): never {
  throw new EventError('VALIDATION_ERROR', message);
}

interface Candidate {
  id: string;
  item: QuizItem;
}

function squareOf(candidate: Candidate): Square {
  const { item } = candidate;
  return {
    itemId: candidate.id,
    category: item.category,
    question: item.question,
    answer: item.answer,
    ...(item.media ? { media: item.media } : {}),
    ...(item.answerImage ? { answerImage: item.answerImage } : {}),
  };
}

function sameSquare(left: Square, right: Square): boolean {
  return (
    left.question === right.question &&
    left.answer === right.answer &&
    JSON.stringify(left.media ?? null) === JSON.stringify(right.media ?? null) &&
    JSON.stringify(left.answerImage ?? null) === JSON.stringify(right.answerImage ?? null)
  );
}

function pick<T>(list: T[], random: () => number): T | undefined {
  if (list.length === 0) return undefined;
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}

function shuffled<T>(list: T[], random: () => number): T[] {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.min(index, Math.floor(random() * (index + 1)));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function readRef(value: unknown): SquareRef | null {
  const raw = value as Partial<SquareRef> | null;
  if (!raw || typeof raw !== 'object') return null;
  const { round, category, level } = raw;
  return [round, category, level].every((part) => Number.isInteger(part))
    ? { round: round as number, category: category as number, level: level as number }
    : null;
}

function readMode(value: unknown, fallback: EntryMode): EntryMode {
  if (value === undefined || value === null) return fallback;
  if (value !== 'phones' && value !== 'inPerson') invalid('Choose phones or in person.');
  return value;
}

export function readGuaranteedStake(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_GUARANTEED_STAKE ||
    value % 100 !== 0
  ) {
    invalid(`The guaranteed stake must be 0 to ${MAX_GUARANTEED_STAKE} in steps of 100.`);
  }
  return value;
}

/** The library as setup sees it: readable, not archived questions with their ids. */
function libraryPool(entries: LibraryEntry<unknown>[]) {
  const all = new Map<string, { entry: LibraryEntry<unknown>; item: QuizItem }>();
  for (const entry of entries) {
    const item = safeItem(entry.item);
    if (item) all.set(entry.id, { entry, item });
  }
  return all;
}

interface Raw {
  rounds?: unknown;
  final?: unknown;
  fill?: unknown;
  swap?: unknown;
  drawFinal?: unknown;
  placeWagers?: unknown;
}

/**
 * Checks and completes a setup against the library. Returns the setup to store and what
 * changed that the host should be told about (squares redrawn or refreshed).
 */
export async function validateSetup(
  input: unknown,
  ctx: SetupContext<unknown>,
): Promise<{ setup: QuizSetup; changes: string[] }> {
  const raw = (input && typeof input === 'object' ? input : {}) as Raw;
  const roundsIn = Array.isArray(raw.rounds) ? raw.rounds : [];
  if (roundsIn.length < 1 || roundsIn.length > MAX_ROUNDS)
    invalid(`Choose 1 to ${MAX_ROUNDS} rounds.`);
  const random = ctx.random;
  const pool = libraryPool(await ctx.library.list());
  const playable = (id: string) => {
    const found = pool.get(id);
    return found && !found.entry.used && !found.entry.archived ? found : undefined;
  };
  const changes: string[] = [];
  const taken = new Set<string>();
  const swap = readRef(raw.swap);
  const excluded = new Set<string>();
  const fill = raw.fill === true;

  // Names first: with "fill for me", random playable categories replace every round's.
  const rounds: RoundSetup[] = roundsIn.map((roundIn, roundIndex) => {
    const round = (roundIn && typeof roundIn === 'object' ? roundIn : {}) as Record<
      string,
      unknown
    >;
    const categoriesIn = Array.isArray(round.categories) ? round.categories : [];
    if (categoriesIn.length > MAX_CATEGORIES) {
      invalid(`Round ${roundIndex + 1} can have at most ${MAX_CATEGORIES} categories.`);
    }
    const wagerCount = round.wagerCount ?? 1;
    if (wagerCount !== 0 && wagerCount !== 1 && wagerCount !== 2) {
      invalid('Choose 0, 1, or 2 wager squares a round.');
    }
    return {
      categories: categoriesIn.map((categoryIn) => {
        const category = (categoryIn ?? {}) as { name?: unknown; squares?: unknown };
        const name = typeof category.name === 'string' ? tidy(category.name) : '';
        if (name.length < 1 || name.length > 24)
          invalid('Each category needs a name of 1 to 24 characters.');
        const squaresIn = Array.isArray(category.squares) ? category.squares : [];
        return {
          name,
          squares: LEVELS.map((_, index) => {
            const itemId = (squaresIn[index] as { itemId?: unknown } | null)?.itemId;
            if (typeof itemId !== 'string') return null;
            const before = squaresIn[index] as Partial<Square>;
            return {
              itemId,
              category: name,
              question: typeof before.question === 'string' ? before.question : '',
              answer: typeof before.answer === 'string' ? before.answer : '',
              ...(before.media ? { media: before.media } : {}),
              ...(before.answerImage ? { answerImage: before.answerImage } : {}),
            } as Square;
          }),
        };
      }),
      wagerCount,
      wagerSquares: Array.isArray(round.wagerSquares)
        ? (round.wagerSquares as [number, number][])
        : [],
    };
  });

  const finalIn = (raw.final && typeof raw.final === 'object' ? raw.final : {}) as Record<
    string,
    unknown
  >;
  const finalItemId =
    typeof finalIn.itemId === 'string'
      ? finalIn.itemId
      : typeof (finalIn.square as { itemId?: unknown } | null)?.itemId === 'string'
        ? (finalIn.square as { itemId: string }).itemId
        : null;
  const final: FinalSetup = {
    on: finalIn.on !== false,
    square: null,
    guaranteedStake: readGuaranteedStake(finalIn.guaranteedStake),
    wagersOn: readMode(finalIn.wagersOn, 'phones'),
    answersOn: readMode(finalIn.answersOn, 'phones'),
  };

  if (fill) {
    for (const round of rounds) round.categories = [];
  }

  // Keep every square still playable, refreshed from the library; note what goes.
  rounds.forEach((round, roundIndex) => {
    round.categories.forEach((category, categoryIndex) => {
      category.squares = category.squares.map((square, index) => {
        if (!square) return null;
        const level = index + 1;
        const label = `Round ${roundIndex + 1}, ${category.name} ${squareValue(roundIndex, level)}`;
        const isSwap =
          swap &&
          swap.round === roundIndex &&
          swap.category === categoryIndex &&
          swap.level === level;
        const found = playable(square.itemId);
        if (
          isSwap ||
          !found ||
          found.item.level !== level ||
          categoryKey(found.item.category) !== categoryKey(category.name) ||
          taken.has(square.itemId)
        ) {
          if (isSwap) excluded.add(square.itemId);
          else if (square.question)
            changes.push(`${label}: that question was played or changed, so another was drawn.`);
          return null;
        }
        const fresh = squareOf({ id: square.itemId, item: found.item });
        if (square.question && !sameSquare(square, fresh)) {
          changes.push(`${label}: refreshed from the library.`);
        }
        taken.add(square.itemId);
        return fresh;
      });
    });
  });
  const finalFound = finalItemId ? playable(finalItemId) : undefined;
  if (finalItemId && final.on) {
    if (finalFound && !taken.has(finalItemId)) {
      final.square = squareOf({ id: finalItemId, item: finalFound.item });
      taken.add(finalItemId);
    } else {
      changes.push('The final question was played or changed, so it needs choosing again.');
    }
  }

  const unused = (level: number | 'final', key?: string): Candidate[] =>
    [...pool.entries()]
      .filter(
        ([id, { entry, item }]) =>
          !entry.used &&
          !entry.archived &&
          !taken.has(id) &&
          !excluded.has(id) &&
          item.level === level &&
          (key === undefined || categoryKey(item.category) === key),
      )
      .map(([id, { item }]) => ({ id, item }));

  if (fill) {
    // Playable: an unused question at every level. A category goes in one round only.
    const names = new Map<string, string>();
    for (const { entry, item } of pool.values()) {
      if (!entry.used && !entry.archived && item.level !== 'final') {
        const key = categoryKey(item.category);
        if (!names.has(key)) names.set(key, item.category);
      }
    }
    const eligible = shuffled(
      [...names.keys()].filter((key) => LEVELS.every((level) => unused(level, key).length > 0)),
      random,
    );
    const perRound = Math.min(SUGGESTED_CATEGORIES, Math.floor(eligible.length / rounds.length));
    rounds.forEach((round, index) => {
      round.categories = eligible
        .slice(index * perRound, (index + 1) * perRound)
        .map((key) => ({ name: names.get(key) as string, squares: LEVELS.map(() => null) }));
    });
  }

  // Draw every empty square at random from the unused questions of its category and level.
  const seen = new Set<string>();
  rounds.forEach((round, roundIndex) => {
    round.categories.forEach((category, categoryIndex) => {
      const key = categoryKey(category.name);
      if (seen.has(key))
        invalid(`${category.name} is chosen twice; a category can be in one round only.`);
      seen.add(key);
      category.squares = category.squares.map((square, index) => {
        if (square) return square;
        const drawn = pick(unused(index + 1, key), random);
        if (!drawn) {
          const isSwap =
            swap &&
            swap.round === roundIndex &&
            swap.category === categoryIndex &&
            swap.level === index + 1;
          if (isSwap) invalid('There is no other unused question for that square.');
          return null;
        }
        taken.add(drawn.id);
        return squareOf(drawn);
      });
    });
  });

  // Wager squares: kept where they still fit, placed at random on request or at Start.
  rounds.forEach((round) => {
    const kept: [number, number][] = [];
    if (!(fill || raw.placeWagers === true)) {
      for (const spot of round.wagerSquares) {
        const [category, level] = (Array.isArray(spot) ? spot : [-1, -1]) as [number, number];
        if (
          Number.isInteger(category) &&
          Number.isInteger(level) &&
          category >= 0 &&
          category < round.categories.length &&
          level >= 1 &&
          level <= 5 &&
          !kept.some(([c, l]) => c === category && l === level)
        ) {
          kept.push([category, level]);
        }
      }
    }
    const wanted =
      fill || raw.placeWagers === true || ctx.phase === 'start' ? round.wagerCount : kept.length;
    const spots = shuffled(
      round.categories.flatMap((_, category) =>
        LEVELS.map((level): [number, number] => [category, level]),
      ),
      random,
    ).filter(([c, l]) => !kept.some(([kc, kl]) => kc === c && kl === l));
    while (kept.length < Math.min(wanted, round.wagerCount) && spots.length > 0) {
      kept.push(spots.shift() as [number, number]);
    }
    round.wagerSquares = kept.slice(0, round.wagerCount);
  });

  if (
    final.on &&
    !final.square &&
    (fill || raw.drawFinal === true || (ctx.phase === 'start' && finalItemId))
  ) {
    const drawn = pick(unused('final'), random);
    if (drawn) {
      final.square = squareOf(drawn);
      taken.add(drawn.id);
    }
  }
  if (!final.on) final.square = null;

  return { setup: { rounds, final }, changes };
}

/** Why the setup cannot start yet, or null. */
export function setupIncomplete(setup: QuizSetup): string | null {
  for (const [index, round] of setup.rounds.entries()) {
    if (round.categories.length < MIN_CATEGORIES) {
      const short = MIN_CATEGORIES - round.categories.length;
      return `Round ${index + 1} needs ${short} more categor${short === 1 ? 'y' : 'ies'}.`;
    }
    for (const category of round.categories) {
      const missing = category.squares.findIndex((square) => !square);
      if (missing !== -1) {
        return `Round ${index + 1}: ${category.name} has no unused question at difficulty ${missing + 1}.`;
      }
    }
  }
  if (setup.final.on && !setup.final.square) return 'Choose the final question, or turn it off.';
  return null;
}

/** The square a reference points at, or null. */
export function squareAt(setup: QuizSetup, ref: SquareRef): Square | null {
  return setup.rounds[ref.round]?.categories[ref.category]?.squares[ref.level - 1] ?? null;
}

export function isWagerSquare(setup: QuizSetup, ref: SquareRef): boolean {
  return (setup.rounds[ref.round]?.wagerSquares ?? []).some(
    ([category, level]) => category === ref.category && level === ref.level,
  );
}

export function defaultConfig(): QuizConfig {
  return { placePoints: [150, 100, 50] };
}

export function validateConfig(input: unknown): QuizConfig {
  if (input === undefined || input === null) return defaultConfig();
  const raw = input as { placePoints?: unknown };
  const points = raw.placePoints ?? defaultConfig().placePoints;
  if (
    !Array.isArray(points) ||
    points.length !== 3 ||
    !points.every((value) => Number.isInteger(value) && value >= 0 && value <= 10_000)
  ) {
    throw new EventError(
      'VALIDATION_ERROR',
      'Place points must be whole numbers from 0 to 10,000.',
    );
  }
  if (points[1] > points[0] || points[2] > points[1]) {
    throw new EventError(
      'VALIDATION_ERROR',
      'Second place cannot earn more than first, nor third more than second.',
    );
  }
  return { placePoints: [points[0], points[1], points[2]] };
}
