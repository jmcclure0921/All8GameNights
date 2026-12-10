// Challenges' library rules: a challenge from the form or from a pasted line, duplicates
// by name key (retired ones included), and equipment named from the type's equipment list,
// which the platform keeps beside the items (see `lists` in the plugin contract).
import {
  EventError,
  type LibraryEntry,
  type LibraryField,
  type LibraryFieldValue,
} from '../types.ts';
import type { ChallengeItem, Form } from './types.ts';

export const EQUIPMENT = 'equipment';
export const importColumns = ['name', 'form', 'time', 'attempts', 'equipment', 'instructions'];
export const MAX_EQUIPMENT = 8;
export const MAX_EQUIPMENT_NAME = 40;

/** A name's key: lower-cased with all spacing removed. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '');
}

function tidy(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function invalid(message: string): never {
  throw new EventError('VALIDATION_ERROR', message);
}

function wholeIn(value: unknown, min: number, max: number, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalid(`${what} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

/** The default passes needed: one alone, more than half against opponents. */
export function defaultPasses(form: Form, attempts: number): number {
  return form === 'matched' ? Math.floor(attempts / 2) + 1 : 1;
}

/** Equipment names tidied, de-duplicated by key, spelled as the list already has them. */
export function tidyEquipment(names: unknown, known: string[] = []): string[] {
  if (!Array.isArray(names)) invalid('Equipment must be a list of names.');
  const spelling = new Map(known.map((name) => [nameKey(name), name]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    if (typeof raw !== 'string') invalid('Equipment must be a list of names.');
    const name = tidy(raw);
    if (!name) continue;
    if (name.length > MAX_EQUIPMENT_NAME) {
      invalid(`An equipment name is at most ${MAX_EQUIPMENT_NAME} characters.`);
    }
    const key = nameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(spelling.get(key) ?? name);
  }
  if (out.length > MAX_EQUIPMENT) invalid(`A challenge needs at most ${MAX_EQUIPMENT} items.`);
  return out;
}

/** "solo", blank, or "NvN" with the same number 1-8 on each side. */
export function parseForm(text: string): { form: Form; sideSize: number | null } {
  const value = text.trim().toLowerCase();
  if (value === '' || value === 'solo') return { form: 'solo', sideSize: null };
  const match = /^(\d+)\s*v(?:s)?\s*(\d+)$/.exec(value);
  if (!match || match[1] !== match[2]) invalid('Form is blank, "solo", or sides like "2v2".');
  const side = Number(match[1]);
  if (side < 1 || side > 8) invalid('Each side has 1 to 8 players.');
  return { form: 'matched', sideSize: side };
}

/** Blank (the event's default), seconds ("90"), or minutes and seconds ("1:30"). */
export function parseTime(text: string): number | null {
  const value = text.trim();
  if (value === '') return null;
  let seconds: number;
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (clock) seconds = Number(clock[1]) * 60 + Number(clock[2]);
  else if (/^\d{1,4}$/.test(value)) seconds = Number(value);
  else return invalid('Time is seconds ("90") or minutes and seconds ("1:30").');
  if (seconds < 5 || seconds > 3600) invalid('A time limit is 5 seconds to 60 minutes.');
  return seconds;
}

/** Blank (one attempt), "3", or "2 of 3". */
export function parseAttempts(text: string): { attempts: number; passesNeeded: number | null } {
  const value = text.trim().toLowerCase();
  if (value === '') return { attempts: 1, passesNeeded: null };
  const plain = /^(\d)$/.exec(value);
  if (plain) return { attempts: Number(plain[1]), passesNeeded: null };
  const of = /^(\d)\s*of\s*(\d)$/.exec(value);
  if (!of) invalid('Attempts are a number ("3") or passes of attempts ("2 of 3").');
  return { attempts: Number(of[2]), passesNeeded: Number(of[1]) };
}

const QUOTING =
  'Write an equipment name that holds a comma or starts with a quote in double quotes, ' +
  'with any quote inside it written twice: "Super Smash Bros., Ultimate", Dice.';

/**
 * The equipment column's names. Names are separated by commas; a name holding a comma or
 * a quote is written in double quotes with any quote inside doubled, as in a CSV file.
 * Unquoted names keep their quotes as written (Dad's "big" pad), so plain lists read as
 * they always have. Quoting that cannot be read is refused rather than guessed at.
 */
export function splitNames(text: string): string[] {
  const names: string[] = [];
  let index = 0;
  while (index <= text.length) {
    while (text[index] === ' ' || text[index] === '\t') index += 1;
    if (text[index] === '"') {
      let name = '';
      index += 1;
      for (;;) {
        if (index >= text.length) invalid(QUOTING);
        if (text[index] === '"') {
          if (text[index + 1] === '"') {
            name += '"';
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        name += text[index];
        index += 1;
      }
      while (text[index] === ' ' || text[index] === '\t') index += 1;
      if (index < text.length && text[index] !== ',') invalid(QUOTING);
      names.push(name);
    } else {
      const end = text.indexOf(',', index);
      names.push(text.slice(index, end === -1 ? text.length : end));
      index = end === -1 ? text.length : end;
    }
    index += 1;
  }
  return names;
}

/** Names as the equipment column writes them; `splitNames` reads them back. */
export function joinNames(names: string[]): string {
  return names
    .map((name) => (/[,"]/.test(name) ? `"${name.replace(/"/g, '""')}"` : name))
    .join(', ');
}

/** A pasted line's columns as the form's fields. */
function fromPaste(raw: Record<string, unknown>): Record<string, unknown> {
  const text = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string) : '');
  const { form, sideSize } = parseForm(text('form'));
  const { attempts, passesNeeded } = parseAttempts(text('attempts'));
  return {
    name: text('name'),
    instructions: text('instructions'),
    form,
    sideSize,
    equipment: splitNames(text('equipment')),
    attempts,
    passesNeeded: passesNeeded ?? defaultPasses(form, attempts),
    timeLimitSeconds: parseTime(text('time')),
  };
}

/** Each stored challenge's name key, worked out once per request (see Quiz Board's). */
const keyOnce = new WeakMap<object, string>();
function storedKey(entry: LibraryEntry<ChallengeItem>): string {
  const item = entry.item as unknown;
  if (!item || typeof item !== 'object') return nameKey('');
  let key = keyOnce.get(item);
  if (key === undefined) {
    key = nameKey(typeof entry.item.name === 'string' ? entry.item.name : '');
    keyOnce.set(item, key);
  }
  return key;
}

export function validateItem(
  input: unknown,
  ctx: {
    existing: LibraryEntry<ChallengeItem>[];
    previous?: LibraryEntry<ChallengeItem>;
    lists?: Record<string, string[]>;
  },
): ChallengeItem {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Send a challenge.');
  let raw = input as Record<string, unknown>;
  if ('time' in raw || typeof raw.equipment === 'string') raw = fromPaste(raw);

  const name = typeof raw.name === 'string' ? tidy(raw.name) : '';
  if (name.length < 1 || name.length > 100) invalid('A name is 1 to 100 characters.');
  const instructions = typeof raw.instructions === 'string' ? raw.instructions.trim() : '';
  if (instructions.length > 300) invalid('Instructions are at most 300 characters.');
  if (raw.instructions !== undefined && typeof raw.instructions !== 'string') {
    invalid('Instructions must be text.');
  }
  const form = raw.form ?? 'solo';
  if (form !== 'solo' && form !== 'matched') invalid('A challenge is solo or matched.');
  const sideSize = form === 'matched' ? wholeIn(raw.sideSize ?? 1, 1, 8, 'Players per side') : null;
  const attempts = wholeIn(raw.attempts ?? 1, 1, 9, 'Attempts');
  const passesNeeded = wholeIn(
    raw.passesNeeded ?? defaultPasses(form, attempts),
    1,
    attempts,
    'Passes needed',
  );
  const time = raw.timeLimitSeconds ?? null;
  const timeLimitSeconds = time === null ? null : wholeIn(time, 5, 3600, 'A time limit in seconds');
  const equipment = tidyEquipment(raw.equipment ?? [], ctx.lists?.[EQUIPMENT] ?? []);

  const key = nameKey(name);
  const duplicate = ctx.existing.find(
    (entry) => entry.id !== ctx.previous?.id && storedKey(entry) === key,
  );
  if (duplicate) {
    throw new EventError(
      'ITEM_REFUSED',
      `Duplicate of “${duplicate.item.name}”${duplicate.archived ? ' (retired)' : ''}.`,
      { present: true },
    );
  }
  return {
    name,
    instructions,
    form,
    sideSize,
    equipment,
    attempts,
    passesNeeded,
    timeLimitSeconds,
  };
}

/** A time limit as minutes and seconds, "1:30". */
export function clockText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Attempts as a pasted line writes them: "3", or "2 of 3" when not the default passes. */
export function attemptsText(item: ChallengeItem): string {
  return item.passesNeeded === defaultPasses(item.form, item.attempts)
    ? String(item.attempts)
    : `${item.passesNeeded} of ${item.attempts}`;
}

/** A challenge as import columns: a downloaded CSV row. */
export function exportItem(item: ChallengeItem): Record<string, string> {
  return {
    name: item.name,
    form: item.form === 'matched' ? `${item.sideSize}v${item.sideSize}` : 'solo',
    time: item.timeLimitSeconds === null ? '' : clockText(item.timeLimitSeconds),
    attempts: attemptsText(item),
    equipment: joinNames(item.equipment),
    instructions: item.instructions,
  };
}

/** What the library area sorts and filters challenges by. */
export const fields: LibraryField[] = [
  { key: 'equipment', label: 'Game or equipment' },
  { key: 'form', label: 'Type', order: ['Solo'] },
  { key: 'time', label: 'Time limit', order: ['Event default'] },
  { key: 'attempts', label: 'Attempts' },
];

export function fieldValues(
  item: ChallengeItem,
): Record<string, LibraryFieldValue | LibraryFieldValue[]> {
  return {
    equipment: item.equipment.length > 0 ? item.equipment : ['None'],
    form: item.form === 'matched' ? `${item.sideSize}v${item.sideSize}` : 'Solo',
    time:
      item.timeLimitSeconds === null
        ? { text: 'Event default', sort: 0 }
        : { text: clockText(item.timeLimitSeconds), sort: item.timeLimitSeconds },
    attempts: { text: attemptsText(item), sort: item.attempts * 10 + item.passesNeeded },
  };
}

export function describeItem(item: ChallengeItem): string {
  return item.form === 'matched' ? `${item.name} (${item.sideSize}v${item.sideSize})` : item.name;
}

export function listNames(item: ChallengeItem): Record<string, string[]> {
  return { [EQUIPMENT]: Array.isArray(item?.equipment) ? item.equipment : [] };
}

/** The challenge with one equipment name replaced (a rename, or a merge into another). */
export function renameListName(
  item: ChallengeItem,
  list: string,
  from: string,
  to: string,
): ChallengeItem {
  if (list !== EQUIPMENT) return item;
  const renamed = item.equipment.map((name) => (nameKey(name) === nameKey(from) ? to : name));
  const seen = new Set<string>();
  return {
    ...item,
    equipment: renamed.filter((name) => {
      const key = nameKey(name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  };
}
