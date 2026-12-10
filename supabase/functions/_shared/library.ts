// Libraries: each event type's own items with their usage history, read and written only
// for that type. Used by the library area, by an event's setup (its host), and by the
// engine to record which items a finished or cancelled event used.
import type { Tx } from './db.ts';
import { HttpError } from './errors.ts';
import { checkFileReferences } from './files.ts';
import { fileIdsIn } from './events/helpers.ts';
import {
  EventError,
  type EventPlugin,
  type LibraryEntry,
  type LibraryField,
  type LibraryFieldValue,
  type SetupContext,
} from './events/types.ts';

export const MAX_ITEM_BYTES = 16 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface EntryRow {
  id: string;
  data: unknown;
  archived_at: string | null;
  created_at: string | Date;
  usage: { gameNightId: string; usedAt: string }[];
}

/** This type's items (all, or those with `ids`), oldest first, with when they were used. */
export async function loadEntries(
  tx: Tx,
  typeKey: string,
  ids?: string[],
): Promise<LibraryEntry<unknown>[]> {
  const wanted = ids?.filter((id) => UUID.test(id));
  if (wanted && wanted.length === 0) return [];
  const rows = await tx<EntryRow[]>`
    select item.id, item.data, item.archived_at, item.created_at,
           coalesce(
             json_agg(
               json_build_object('gameNightId', usage.game_night_id,
                                 'usedAt', to_char(usage.used_at at time zone 'UTC',
                                                   'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
               order by usage.used_at
             ) filter (where usage.item_id is not null),
             '[]'::json
           ) as usage
    from public.library_items as item
    left join public.library_usage as usage on usage.item_id = item.id
    where item.type_key = ${typeKey}
      ${wanted ? tx`and item.id = any(${wanted}::uuid[])` : tx``}
    group by item.id
    order by item.created_at, item.id`;
  return rows.map((row) => ({
    id: row.id,
    item: row.data,
    used: row.usage.length > 0,
    archived: row.archived_at !== null,
    usage: row.usage,
    addedAt: new Date(row.created_at).toISOString(),
  }));
}

/** A list name's key: lower-cased with all spacing removed. */
export function listNameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '');
}

/** One name tidied: trimmed, inner spacing collapsed. */
export function tidyListName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** The type's name lists by list key, each sorted by name; declared lists always present. */
export async function loadLists(
  tx: Tx,
  typeKey: string,
  plugin?: EventPlugin | null,
): Promise<Record<string, string[]>> {
  const rows = await tx<{ list_key: string; name: string }[]>`
    select list_key, name from public.library_list_names
    where type_key = ${typeKey}
    order by list_key, lower(name), name`;
  const lists: Record<string, string[]> = {};
  for (const list of plugin?.library?.lists ?? []) lists[list.key] = [];
  for (const row of rows) (lists[row.list_key] ??= []).push(row.name);
  return lists;
}

/** The names an item uses, by declared list, tidied; unknown lists and bad names dropped. */
export function itemListNames(plugin: EventPlugin, item: unknown): Record<string, string[]> {
  const declared = plugin.library?.lists ?? [];
  if (declared.length === 0 || !plugin.library?.listNames) return {};
  let names: Record<string, string[]>;
  try {
    names = plugin.library.listNames(item) ?? {};
  } catch {
    return {};
  }
  const out: Record<string, string[]> = {};
  for (const list of declared) {
    const max = list.maxLength ?? 40;
    out[list.key] = (Array.isArray(names[list.key]) ? names[list.key] : [])
      .filter((name): name is string => typeof name === 'string')
      .map(tidyListName)
      .filter((name) => name.length >= 1 && name.length <= max);
  }
  return out;
}

/**
 * Adds the names a saved item uses to their lists, keeping any spelling already there.
 * `lists`, when given, is updated in place so later checks in the same request see them.
 */
export async function syncListNames(
  tx: Tx,
  plugin: EventPlugin,
  item: unknown,
  lists?: Record<string, string[]>,
) {
  for (const [listKey, names] of Object.entries(itemListNames(plugin, item))) {
    for (const name of names) {
      await tx`
        insert into public.library_list_names (type_key, list_key, name, name_key)
        values (${plugin.key}, ${listKey}, ${name}, ${listNameKey(name)})
        on conflict do nothing`;
      if (lists) {
        const current = (lists[listKey] ??= []);
        if (!current.some((entry) => listNameKey(entry) === listNameKey(name))) current.push(name);
      }
    }
  }
}

/** The library a plugin's setup may read: its own type's items and lists only. */
export function setupLibrary(tx: Tx, typeKey: string): SetupContext<unknown>['library'] {
  return {
    list: () => loadEntries(tx, typeKey),
    get: (ids: string[]) => loadEntries(tx, typeKey, ids),
    lists: () => loadLists(tx, typeKey),
  };
}

/** Records the items an event used, in its tournament. Unknown or foreign ids are ignored. */
export async function recordUsage(
  tx: Tx,
  event: { id: string; game_night_id: string; type_key: string },
  itemIds: unknown,
) {
  if (!Array.isArray(itemIds)) return;
  const ids = [
    ...new Set(itemIds.filter((id): id is string => typeof id === 'string' && UUID.test(id))),
  ];
  if (ids.length === 0) return;
  await tx`
    insert into public.library_usage (item_id, event_id, game_night_id)
    select id, ${event.id}, ${event.game_night_id}
    from public.library_items
    where type_key = ${event.type_key} and id = any(${ids}::uuid[])
    on conflict do nothing`;
}

/** Serialises writes to one type's library, so checks against existing items hold. */
export async function lockLibrary(tx: Tx, typeKey: string) {
  await tx`select pg_advisory_xact_lock(hashtext(${'library:' + typeKey}))`;
}

/** A refused item; `present` when the library already holds it. */
export class ItemRefusedError extends HttpError {
  constructor(
    message: string,
    readonly present: boolean,
  ) {
    super(409, 'ITEM_REFUSED', message);
  }
}

/** Runs the type's item check; a refusal becomes 409 ITEM_REFUSED, anything else 400. */
export function checkItem(
  plugin: EventPlugin,
  input: unknown,
  existing: LibraryEntry<unknown>[],
  previous?: LibraryEntry<unknown>,
  lists: Record<string, string[]> = {},
): unknown {
  if (!plugin.library) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'This event type has no library.');
  }
  let item: unknown;
  try {
    item = plugin.library.validateItem(input, { existing, previous, lists });
  } catch (error) {
    if (error instanceof EventError && error.code === 'ITEM_REFUSED') {
      throw new ItemRefusedError(error.message, error.options.present === true);
    }
    if (error instanceof EventError || error instanceof Error) {
      throw new HttpError(400, 'VALIDATION_ERROR', error.message);
    }
    throw error;
  }
  const stored = JSON.parse(JSON.stringify(item ?? null));
  if (new TextEncoder().encode(JSON.stringify(stored)).length > MAX_ITEM_BYTES) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'That item is too large.');
  }
  return stored;
}

/**
 * What every library can be sorted and filtered by (`used`, `added`), after the type's
 * own fields. The values are given per item by `describeEntry`.
 */
export function libraryFields(plugin: EventPlugin | null): LibraryField[] {
  return [
    ...(plugin?.library?.fields ?? []),
    { key: 'used', label: 'Used', order: ['Never used', 'Used'] },
    { key: 'added', label: 'Date added', filter: false },
  ];
}

function fieldValue(value: unknown): LibraryFieldValue {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const pair = value as { text?: unknown; sort?: unknown } | null;
  if (pair && typeof pair.text === 'string' && typeof pair.sort === 'number') {
    return { text: pair.text, sort: pair.sort };
  }
  return null;
}

/** An item's values for `libraryFields`; a value the type cannot give is left out. */
function entryFieldValues(plugin: EventPlugin | null, entry: LibraryEntry<unknown>) {
  const values: Record<string, LibraryFieldValue | LibraryFieldValue[]> = {};
  let own: Record<string, unknown> = {};
  try {
    own = (plugin?.library?.fieldValues?.(entry.item) as Record<string, unknown>) ?? {};
  } catch {
    own = {};
  }
  for (const field of plugin?.library?.fields ?? []) {
    const raw = own[field.key];
    values[field.key] = Array.isArray(raw)
      ? raw.map(fieldValue).filter((value) => value !== null)
      : fieldValue(raw);
  }
  values.used = entry.used ? 'Used' : 'Never used';
  values.added = entry.addedAt
    ? { text: entry.addedAt.slice(0, 10), sort: Date.parse(entry.addedAt) }
    : null;
  return values;
}

/** An entry as the API returns it: with a short label from the event type. */
export function describeEntry(plugin: EventPlugin | null, entry: LibraryEntry<unknown>) {
  let label: string | null = null;
  try {
    label = plugin?.library ? plugin.library.describeItem(entry.item) : null;
  } catch {
    label = null;
  }
  return {
    id: entry.id,
    data: entry.item,
    label,
    used: entry.used,
    archived: entry.archived,
    usage: entry.usage,
    addedAt: entry.addedAt ?? null,
    fields: entryFieldValues(plugin, entry),
  };
}

/**
 * Columns a downloaded CSV carries after the type's import columns. They describe the
 * item in this library and are ignored on upload, except that a row naming the `id` of an
 * item already here, or carrying files, is not added again (files do not travel in CSV).
 */
export const READ_ONLY_COLUMNS = ['used', 'archived', 'added', 'files', 'id'] as const;

/** One item as a CSV row: the type's import columns, then the read-only ones. */
export function exportRow(plugin: EventPlugin, entry: LibraryEntry<unknown>) {
  const columns = plugin.library?.importColumns ?? [];
  const own = plugin.library?.exportItem?.(entry.item) ?? {};
  const row: Record<string, string> = {};
  for (const column of columns) row[column] = typeof own[column] === 'string' ? own[column] : '';
  row.used = entry.used ? 'yes' : 'no';
  row.archived = entry.archived ? 'yes' : 'no';
  row.added = entry.addedAt?.slice(0, 10) ?? '';
  row.files = String(fileIdsIn(entry.item).size);
  row.id = entry.id;
  return row;
}

/** Adds one item to a type's library after the type's check. */
export async function addItem(tx: Tx, plugin: EventPlugin, input: unknown) {
  await lockLibrary(tx, plugin.key);
  const existing = await loadEntries(tx, plugin.key);
  const data = checkItem(
    plugin,
    input,
    existing,
    undefined,
    await loadLists(tx, plugin.key, plugin),
  );
  await checkFileReferences(tx, plugin.key, data);
  const [row] = await tx<{ id: string }[]>`
    insert into public.library_items (type_key, data)
    values (${plugin.key}, ${tx.json(data as never)})
    returning id`;
  await syncListNames(tx, plugin, data);
  return describeEntry(plugin, {
    id: row.id,
    item: data,
    used: false,
    archived: false,
    usage: [],
    addedAt: new Date().toISOString(),
  });
}
