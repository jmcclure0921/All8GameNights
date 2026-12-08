// Small helpers any event type may use. Like types.ts, this file has no Deno or database
// dependencies, so plugins and their tests can run anywhere.
import type { LibraryEntry } from './types.ts';

/**
 * The earliest of several wake times, for an event type with more than one clock (say a
 * question deadline and a countdown). Missing and unreadable times are skipped; null when
 * none is left.
 */
export function earliestWake(...times: (Date | string | number | null | undefined)[]): Date | null {
  let earliest: number | null = null;
  for (const time of times) {
    if (time === null || time === undefined) continue;
    const at = time instanceof Date ? time.getTime() : new Date(time).getTime();
    if (Number.isNaN(at)) continue;
    if (earliest === null || at < earliest) earliest = at;
  }
  return earliest === null ? null : new Date(earliest);
}

/** Every file id a value refers to with `{ "$file": id }`. */
export function fileIdsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) fileIdsIn(entry, found);
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.$file === 'string' && Object.keys(record).length === 1) {
      found.add(record.$file);
    } else {
      for (const entry of Object.values(record)) fileIdsIn(entry, found);
    }
  }
  return found;
}

/**
 * The library entries whose item refers to a file, archived and used ones included, leaving
 * out the entry being edited. Lets an event type refuse a file already attached elsewhere.
 */
export function itemsUsingFile<Item>(
  entries: LibraryEntry<Item>[],
  fileId: string,
  exceptId?: string,
): LibraryEntry<Item>[] {
  return entries.filter((entry) => entry.id !== exceptId && fileIdsIn(entry.item).has(fileId));
}
