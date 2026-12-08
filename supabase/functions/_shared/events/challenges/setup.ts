// Challenges' options and setup. Setup is optional: equipment on hand with counts,
// challenges left out, and "Use new ones first". At Start the equipment on hand and every
// playable challenge, in deal order, are frozen into the setup so later library edits
// cannot reach a running event.
import { EventError, type LibraryEntry, type SetupContext } from '../types.ts';
import { EQUIPMENT, nameKey } from './library.ts';
import type { ChallengeItem, ChallengesConfig, ChallengesSetup, PoolChallenge } from './types.ts';

export const POOL_CAP = 150;

export function defaultConfig(): ChallengesConfig {
  return { passPoints: 100, teamBonus: 100, defaultTimeLimitSeconds: 60 };
}

function whole(value: unknown, min: number, max: number, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new EventError(
      'VALIDATION_ERROR',
      `${what} must be a whole number from ${min} to ${max}.`,
    );
  }
  return value;
}

export function validateConfig(input: unknown): ChallengesConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const defaults = defaultConfig();
  return {
    passPoints: whole(raw.passPoints ?? defaults.passPoints, 0, 10_000, 'Points for a pass'),
    teamBonus: whole(raw.teamBonus ?? defaults.teamBonus, 0, 10_000, 'The team bonus'),
    defaultTimeLimitSeconds: whole(
      raw.defaultTimeLimitSeconds ?? defaults.defaultTimeLimitSeconds,
      5,
      3600,
      'The default time limit in seconds',
    ),
  };
}

export function initialSetup(): ChallengesSetup {
  return { equipment: {}, leftOut: [], newFirst: false, equipmentList: null, pool: null };
}

function invalid(message: string): never {
  throw new EventError('VALIDATION_ERROR', message);
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.min(index, Math.floor(random() * (index + 1)));
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

function latestUse(entry: LibraryEntry<ChallengeItem>): number {
  return Math.max(...entry.usage.map((use) => Date.parse(use.usedAt) || 0));
}

/** The deal order: shuffled; with "new first", never-played first, then oldest played. */
export function dealOrder(
  entries: LibraryEntry<ChallengeItem>[],
  newFirst: boolean,
  random: () => number,
): LibraryEntry<ChallengeItem>[] {
  const shuffled = shuffle(entries, random);
  if (!newFirst) return shuffled;
  const fresh = shuffled.filter((entry) => entry.usage.length === 0);
  const played = shuffled
    .filter((entry) => entry.usage.length > 0)
    .sort((a, b) => latestUse(a) - latestUse(b));
  return [...fresh, ...played];
}

/** Every equipment name: the list plus any a challenge names, by key. */
export function equipmentNames(
  lists: Record<string, string[]>,
  entries: LibraryEntry<ChallengeItem>[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const name of lists[EQUIPMENT] ?? []) names.set(nameKey(name), name);
  for (const entry of entries) {
    for (const name of entry.item?.equipment ?? []) {
      if (!names.has(nameKey(name))) names.set(nameKey(name), name);
    }
  }
  return names;
}

export async function validateSetup(
  input: unknown,
  ctx: SetupContext<ChallengeItem>,
): Promise<{ setup: ChallengesSetup; changes: string[] }> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Send the setup.');
  const raw = input as Record<string, unknown>;
  const equipmentIn = raw.equipment ?? {};
  if (!equipmentIn || typeof equipmentIn !== 'object' || Array.isArray(equipmentIn)) {
    invalid('Equipment must be a list of settings.');
  }
  const leftOutIn = raw.leftOut ?? [];
  if (!Array.isArray(leftOutIn) || !leftOutIn.every((id) => typeof id === 'string')) {
    invalid('Left out challenges must be a list.');
  }
  if (leftOutIn.length > 1000) invalid('Too many challenges left out.');
  const newFirst = raw.newFirst === true;

  const entries = await ctx.library.list();
  const names = equipmentNames(await ctx.library.lists(), entries);
  const changes: string[] = [];

  const equipment: ChallengesSetup['equipment'] = {};
  for (const [key, value] of Object.entries(equipmentIn as Record<string, unknown>)) {
    const setting = (value ?? {}) as { available?: unknown; count?: unknown };
    const count = whole(setting.count ?? 1, 1, 9, 'An equipment count');
    if (!names.has(key)) {
      changes.push('Equipment no longer in the library was dropped.');
      continue;
    }
    equipment[key] = { available: setting.available !== false, count };
  }
  const known = new Set(entries.map((entry) => entry.id));
  const leftOut = [...new Set(leftOutIn as string[])].filter((id) => known.has(id));
  if (leftOut.length < new Set(leftOutIn as string[]).size) {
    changes.push('Left-out challenges no longer in the library were dropped.');
  }
  const setup: ChallengesSetup = {
    equipment,
    leftOut,
    newFirst,
    equipmentList: null,
    pool: null,
  };
  if (ctx.phase !== 'start') return { setup, changes: [...new Set(changes)] };

  const equipmentList = [...names.entries()]
    .filter(([key]) => equipment[key]?.available !== false)
    .map(([key, name]) => ({ key, name, count: equipment[key]?.count ?? 1 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const onHand = new Set(equipmentList.map((entry) => entry.key));
  const out = new Set(leftOut);
  const playable = entries.filter(
    (entry) =>
      !entry.archived &&
      !out.has(entry.id) &&
      (entry.item.equipment ?? []).every((name) => onHand.has(nameKey(name))),
  );
  if (playable.length === 0) {
    throw new EventError(
      'SETUP_INCOMPLETE',
      'No challenges are available. Add challenges to the library, or tick more equipment.',
    );
  }
  let ordered = dealOrder(playable, newFirst, ctx.random);
  if (ordered.length > POOL_CAP) {
    changes.push(`Only the first ${POOL_CAP} of ${ordered.length} challenges will be dealt.`);
    ordered = ordered.slice(0, POOL_CAP);
  }
  const pool: PoolChallenge[] = ordered.map((entry) => ({
    itemId: entry.id,
    name: entry.item.name,
    instructions: entry.item.instructions,
    form: entry.item.form,
    sideSize: entry.item.sideSize,
    equipment: [...new Set(entry.item.equipment.map(nameKey))],
    attempts: entry.item.attempts,
    passesNeeded: entry.item.passesNeeded,
    timeLimitSeconds: entry.item.timeLimitSeconds,
  }));
  return { setup: { ...setup, equipmentList, pool }, changes: [...new Set(changes)] };
}

export function setupIncomplete(): string | null {
  return null;
}
