// Quiz Board's library rules: what a question must hold, no repeated text or files, and a
// played question locked except for its category.
import { itemsUsingFile } from '../helpers.ts';
import {
  EventError,
  type LibraryEntry,
  type LibraryField,
  type LibraryFieldValue,
} from '../types.ts';
import type { FileMarker, Level, MediaKind, QuizItem, QuizMedia } from './types.ts';

export const LIMITS = { category: 24, question: 200, answer: 80 } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: MediaKind[] = ['image', 'audio', 'video'];

function invalid(message: string): never {
  throw new EventError('VALIDATION_ERROR', message);
}

/** Text with runs of spacing made single and the ends trimmed. */
export function tidy(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** The key two questions are compared by: lower case, without spacing or punctuation. */
export function textKey(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** The key category names are matched by: lower case, without spacing. */
export function categoryKey(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '');
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') invalid(`${label} must be text.`);
  const tidied = tidy(value);
  if (tidied.length < 1 || tidied.length > max) invalid(`${label} must be 1 to ${max} characters.`);
  return tidied;
}

function readLevel(value: unknown): Level {
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === 'final') return 'final';
    if (/^[1-5]$/.test(trimmed)) return Number(trimmed) as Level;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5) {
    return value as Level;
  }
  return invalid('The difficulty must be 1 to 5, or "final".');
}

function readFile(value: unknown, label: string): FileMarker {
  const id = (value as { $file?: unknown } | null)?.$file;
  if (typeof id !== 'string' || !UUID.test(id)) invalid(`${label} could not be read.`);
  return { $file: id };
}

function readMedia(value: unknown): QuizMedia {
  const raw = (value ?? {}) as { kind?: unknown; file?: unknown };
  if (!KINDS.includes(raw.kind as MediaKind))
    invalid('The question’s file must be a picture, sound, or video.');
  return { kind: raw.kind as MediaKind, file: readFile(raw.file, 'The question’s file') };
}

/** Reads a stored or submitted question, tidying its text; throws on anything malformed. */
export function readItem(input: unknown): QuizItem {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    invalid('A question needs a category, a difficulty, the question, and its answer.');
  }
  const raw = input as Record<string, unknown>;
  const item: QuizItem = {
    category: text(raw.category, 'The category', LIMITS.category),
    level: readLevel(raw.level),
    question: text(raw.question, 'The question', LIMITS.question),
    answer: text(raw.answer, 'The answer', LIMITS.answer),
  };
  if (raw.media !== undefined && raw.media !== null) item.media = readMedia(raw.media);
  if (raw.answerImage !== undefined && raw.answerImage !== null) {
    item.answerImage = readFile(raw.answerImage, 'The answer’s picture');
  }
  return item;
}

/** A stored item, or null when it can no longer be read. */
export function safeItem(input: unknown): QuizItem | null {
  try {
    return readItem(input);
  } catch {
    return null;
  }
}

/**
 * A stored question read once, with its text key: an import checks every row against every
 * existing question, so each is read once per request rather than once per row.
 */
const readOnce = new WeakMap<object, { item: QuizItem | null; key: string }>();
function known(entry: LibraryEntry<unknown>): { item: QuizItem | null; key: string } {
  const raw = entry.item;
  const hit = raw && typeof raw === 'object' ? readOnce.get(raw) : undefined;
  if (hit) return hit;
  const item = safeItem(raw);
  const read = { item, key: item ? textKey(item.question) : '' };
  if (raw && typeof raw === 'object') readOnce.set(raw, read);
  return read;
}

function fileIdsOf(item: QuizItem): string[] {
  return [item.media?.file.$file, item.answerImage?.$file].filter((id): id is string => !!id);
}

function sameContent(left: QuizItem, right: QuizItem): boolean {
  return (
    left.level === right.level &&
    left.question === right.question &&
    left.answer === right.answer &&
    JSON.stringify(left.media ?? null) === JSON.stringify(right.media ?? null) &&
    JSON.stringify(left.answerImage ?? null) === JSON.stringify(right.answerImage ?? null)
  );
}

function describe(item: QuizItem): string {
  return `“${item.question}” (${item.category}, ${item.level === 'final' ? 'final' : `difficulty ${item.level}`})`;
}

/**
 * Checks a question against the library (FR-001 to FR-007): no other question without a
 * file has the same text once case, spacing and punctuation are ignored; no file is already
 * attached to another question; a played question can only change its category. A new
 * question takes the spelling of a category already in the library.
 */
export function validateItem(
  input: unknown,
  ctx: { existing: LibraryEntry<unknown>[]; previous?: LibraryEntry<unknown> },
): QuizItem {
  const item = readItem(input);
  const others = ctx.existing.filter((entry) => entry.id !== ctx.previous?.id);
  if (ctx.previous?.used) {
    const before = safeItem(ctx.previous.item);
    if (!before || !sameContent(before, item)) {
      throw new EventError(
        'ITEM_REFUSED',
        'This question has been played, so only its category can change.',
      );
    }
  }
  if (!item.media) {
    const key = textKey(item.question);
    const twin = others
      .map(known)
      .find((other) => other.item && !other.item.media && other.key === key)?.item;
    if (twin) {
      throw new EventError(
        'ITEM_REFUSED',
        `That question is already in the library: ${describe(twin)}.`,
        { present: true },
      );
    }
  }
  for (const fileId of fileIdsOf(item)) {
    const holder = itemsUsingFile(others, fileId)[0];
    if (holder) {
      const other = safeItem(holder.item);
      throw new EventError(
        'ITEM_REFUSED',
        `That file is already attached to another question${other ? `: ${describe(other)}` : ''}.`,
      );
    }
  }
  if (!ctx.previous) {
    const key = categoryKey(item.category);
    const spelled = others
      .map((entry) => known(entry).item?.category)
      .find((name) => name !== undefined && categoryKey(name) === key);
    if (spelled) item.category = spelled;
  }
  return item;
}

export const importColumns = ['category', 'level', 'question', 'answer'];

/** A question as import columns: a downloaded CSV row. Its files are not carried. */
export function exportItem(item: QuizItem): Record<string, string> {
  return {
    category: item.category,
    level: String(item.level),
    question: item.question,
    answer: item.answer,
  };
}

const KIND_NAMES: Record<MediaKind | 'text', string> = {
  text: 'Text',
  image: 'Picture',
  audio: 'Sound',
  video: 'Video',
};

/** What the library area sorts and filters questions by. */
export const fields: LibraryField[] = [
  { key: 'category', label: 'Category' },
  { key: 'difficulty', label: 'Difficulty', order: ['1', '2', '3', '4', '5', 'Final'] },
  { key: 'kind', label: 'Kind', order: Object.values(KIND_NAMES) },
];

export function fieldValues(item: QuizItem): Record<string, LibraryFieldValue> {
  return {
    category: item.category,
    difficulty: item.level === 'final' ? 'Final' : String(item.level),
    kind: KIND_NAMES[item.media?.kind ?? 'text'],
  };
}

export function describeItem(item: QuizItem): string {
  return `${item.category} · ${item.level === 'final' ? 'final' : item.level}: ${item.question}`;
}
