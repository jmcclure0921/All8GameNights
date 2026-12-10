// A long paste or CSV file is checked and saved in parts, each within what one request to
// the library service takes. A dry run of a later part is told what the earlier parts
// would add, so a repeat anywhere in the file is found. Saving commits part by part: if a
// part fails, the parts before it are saved and the rest are not, and sending the same
// file again is safe, because what was saved then reads as already in the library.
import type { ImportLineResult } from './library-api';

/** Lines or rows per request; the service takes up to 500. */
export const IMPORT_PART = 200;

type Send<Entry> = (
  part: Entry[],
  dryRun: boolean,
  pending: unknown[],
) => Promise<{ results: ImportLineResult[]; saved: number }>;

function parts<Entry>(entries: Entry[], size: number): { start: number; part: Entry[] }[] {
  const out: { start: number; part: Entry[] }[] = [];
  for (let start = 0; start < entries.length; start += size) {
    out.push({ start, part: entries.slice(start, start + size) });
  }
  return out;
}

/** A dry run of every entry, in parts; one result per entry, in order. */
export async function checkInParts<Entry>(
  entries: Entry[],
  send: Send<Entry>,
  onProgress?: (done: number) => void,
  size = IMPORT_PART,
): Promise<ImportLineResult[]> {
  const results: ImportLineResult[] = [];
  const pending: unknown[] = [];
  for (const { part } of parts(entries, size)) {
    const outcome = await send(part, true, pending);
    for (const result of outcome.results) {
      results.push(result);
      if (result.status === 'new' && result.item !== undefined) pending.push(result.item);
    }
    onProgress?.(results.length);
  }
  return results;
}

export interface SaveOutcome {
  /** How many items were saved. */
  saved: number;
  /** How many entries, from the first, were sent in parts that were saved. */
  through: number;
  /** One result per entry sent in a saved part. */
  results: ImportLineResult[];
  /** Why the part after `through` failed; null when every part was saved. */
  error: unknown;
}

/** Numbers as short ranges, e.g. "2-4, 7". */
export function numberRanges(numbers: number[]): string {
  const out: string[] = [];
  for (let index = 0; index < numbers.length;) {
    let end = index;
    while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) end += 1;
    out.push(end === index ? String(numbers[index]) : `${numbers[index]}-${numbers[end]}`);
    index = end + 1;
  }
  return out.join(', ');
}

/**
 * What a save did, in words. `lineNumbers` are the line numbers of the entries sent, in
 * order; `again` says how to send the rest ("Upload the same file again").
 */
export function saveText(
  outcome: SaveOutcome,
  lineNumbers: number[],
  again: string,
  errorText: (cause: unknown) => string,
): string {
  const saved = `Saved ${outcome.saved} new item${outcome.saved === 1 ? '' : 's'}`;
  if (outcome.error === null) return `${saved}.`;
  const done = lineNumbers.slice(0, outcome.through);
  const rest = lineNumbers.slice(outcome.through);
  return (
    `${saved}${done.length > 0 ? ` (lines ${numberRanges(done)})` : ''}, then stopped: ` +
    `${errorText(outcome.error)} Lines ${numberRanges(rest)} were not saved. ${again} ` +
    `to add them: what was saved will show as already in the library.`
  );
}

/** Saves the entries part by part, stopping at the first part that fails. */
export async function saveInParts<Entry>(
  entries: Entry[],
  send: Send<Entry>,
  onProgress?: (done: number) => void,
  size = IMPORT_PART,
): Promise<SaveOutcome> {
  const outcome: SaveOutcome = { saved: 0, through: 0, results: [], error: null };
  for (const { start, part } of parts(entries, size)) {
    try {
      const sent = await send(part, false, []);
      outcome.saved += sent.saved;
      outcome.results.push(...sent.results);
      outcome.through = start + part.length;
      onProgress?.(outcome.through);
    } catch (cause) {
      outcome.error = cause;
      break;
    }
  }
  return outcome;
}
