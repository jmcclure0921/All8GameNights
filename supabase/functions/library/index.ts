// The library area: event types' libraries, opened with the organiser PIN (every type) or
// one type's own PIN (that type only), without any tournament. Items are checked by their
// event type against its existing items; an item that has been used is archived, never
// deleted. Files (pictures, sound, video) are uploaded straight to private storage through
// signed addresses, and lines of text can be pasted, or a CSV file's rows uploaded, in bulk
// with a dry run first. A library downloads as rows for a CSV file.
import {
  libraryScopeAllows,
  requireOrganiserPin,
  resolveLibrarySession,
  type LibrarySession,
} from '../_shared/auth.ts';
import { verifyPin, hashPin } from '../_shared/capabilities.ts';
import { serviceClient } from '../_shared/client.ts';
import { transaction } from '../_shared/db.ts';
import { HttpError, logRejectedAction } from '../_shared/errors.ts';
import { eventPlugin, eventPlugins } from '../_shared/events/registry.ts';
import type { EventPlugin } from '../_shared/events/types.ts';
import {
  errorResponse,
  jsonResponse,
  optionsResponse,
  readJson,
  withCors,
} from '../_shared/http.ts';
import {
  checkFileReferences,
  fileAddressesFor,
  registerUpload,
  removeStoredFiles,
} from '../_shared/files.ts';
import {
  addItem,
  checkItem,
  describeEntry,
  exportRow,
  itemListNames,
  ItemRefusedError,
  libraryFields,
  listNameKey,
  loadEntries,
  loadLists,
  lockLibrary,
  READ_ONLY_COLUMNS,
  syncListNames,
  tidyListName,
} from '../_shared/library.ts';
import { assertAttemptsLeft, recordFailedAttempt } from '../_shared/rate-limit.ts';

const SESSION_HOURS = 12;
const TOKEN_HASH = /^[a-f0-9]{64}$/;
const TYPE_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PIN = /^\d{4,12}$/;
const MAX_BATCH = 200;
// One request checks or saves at most this many lines or rows; the library page sends a
// longer paste or file in parts (see `pending` below), so each request stays well inside
// an Edge Function worker's CPU time.
const MAX_IMPORT_LINES = 500;
/** Items a dry run may be told about from earlier parts of the same file. */
const MAX_PENDING = 20000;
const MAX_IMPORT_LINE = 2000;
const SHA256 = /^[a-f0-9]{64}$/;

function invalid(message: string): never {
  throw new HttpError(400, 'VALIDATION_ERROR', message);
}

/** The library session on the request; 401 without one. */
async function requireSession(request: Request): Promise<LibrarySession> {
  const session = await resolveLibrarySession(serviceClient(), request);
  if (!session) {
    throw new HttpError(401, 'LIBRARY_PIN_REQUIRED', 'Enter the organiser PIN or a library PIN.');
  }
  return session;
}

/** An event type with a library, in the session's scope. */
function requireType(session: LibrarySession, typeKey: string): EventPlugin {
  if (!TYPE_KEY.test(typeKey) || !libraryScopeAllows(session, typeKey)) {
    throw new HttpError(403, 'LIBRARY_SCOPE', 'This PIN does not open that library.');
  }
  const plugin = eventPlugin(typeKey);
  if (!plugin?.library) {
    throw new HttpError(409, 'TYPE_UNAVAILABLE', 'That event type is not offered at the moment.');
  }
  return plugin;
}

/** POST /library/session with `{ pin, tokenHash, typeKey? }`. */
async function openSession(request: Request) {
  const body = await readJson<{ pin?: unknown; tokenHash?: unknown; typeKey?: unknown }>(request);
  if (typeof body.tokenHash !== 'string' || !TOKEN_HASH.test(body.tokenHash)) {
    invalid('A session token is required.');
  }
  const client = serviceClient();
  let scope = '*';
  if (body.typeKey !== undefined && body.typeKey !== null) {
    if (typeof body.typeKey !== 'string' || !TYPE_KEY.test(body.typeKey)) {
      invalid('Choose an event type.');
    }
    scope = body.typeKey;
    await assertAttemptsLeft(
      client,
      'libraryPin',
      request,
      null,
      'Too many wrong library PIN attempts. Try again in a few minutes.',
    );
    const { data, error } = await client
      .from('library_pins')
      .select('pin_hash')
      .eq('type_key', scope)
      .maybeSingle();
    if (error) throw error;
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    // Hash even without a stored PIN so a missing PIN takes as long as a wrong one.
    const matches = await verifyPin(pin, data?.pin_hash ?? (await hashPin('0000')));
    if (!data || !matches) {
      await recordFailedAttempt(client, 'libraryPin', request, null);
      throw new HttpError(403, 'LIBRARY_PIN_REQUIRED', 'That library PIN is wrong.');
    }
  } else {
    await requireOrganiserPin(client, request, body.pin);
  }
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600 * 1000).toISOString();
  await transaction(async (tx) => {
    await tx`delete from public.library_sessions where expires_at < now()`;
    await tx`
      insert into public.library_sessions (token_hash, scope, expires_at)
      values (${body.tokenHash as string}, ${scope}, ${expiresAt})
      on conflict (token_hash) do update set scope = excluded.scope, expires_at = excluded.expires_at`;
  });
  return jsonResponse({ scope, expiresAt }, 201);
}

/** GET /library/types: types in scope, including withdrawn ones that still have items. */
async function listTypes(request: Request) {
  const session = await requireSession(request);
  const offered = eventPlugins().filter((plugin) => plugin.library);
  const stored = await transaction(
    (tx) =>
      tx<{ type_key: string; items: number }[]>`
        select type_key, count(*)::int as items from public.library_items group by type_key`,
  );
  const counts = new Map(stored.map((row) => [row.type_key, row.items]));
  const types = [
    ...offered.map((plugin) => ({
      key: plugin.key,
      name: plugin.name,
      available: true,
      items: counts.get(plugin.key) ?? 0,
      importColumns: plugin.library?.importColumns ?? null,
      // A CSV download carries these after the import columns; an upload ignores them.
      exportColumns: plugin.library?.exportItem ? [...READ_ONLY_COLUMNS] : null,
      lists: plugin.library?.lists ?? [],
      fields: libraryFields(plugin),
    })),
    ...stored
      .filter((row) => !offered.some((plugin) => plugin.key === row.type_key))
      .map((row) => ({
        key: row.type_key,
        name: row.type_key,
        available: false,
        items: row.items,
        importColumns: null,
        exportColumns: null,
        lists: [],
        fields: libraryFields(null),
      })),
  ].filter((type) => libraryScopeAllows(session, type.key));
  return jsonResponse({ scope: session.scope, types });
}

/** GET /library/{typeKey}/items: every item with its usage; withdrawn types read-only. */
async function listItems(request: Request, typeKey: string) {
  const session = await requireSession(request);
  if (!TYPE_KEY.test(typeKey) || !libraryScopeAllows(session, typeKey)) {
    throw new HttpError(403, 'LIBRARY_SCOPE', 'This PIN does not open that library.');
  }
  const plugin = eventPlugin(typeKey);
  const { entries, lists } = await transaction(async (tx) => ({
    entries: await loadEntries(tx, typeKey),
    lists: await loadLists(tx, typeKey, plugin),
  }));
  return jsonResponse({
    items: entries.map((entry) => describeEntry(plugin, entry)),
    lists: listsWithUse(plugin, entries, lists),
    // Signed addresses for the files the items refer to, by file id.
    files: await fileAddressesFor(
      serviceClient(),
      entries.map((entry) => entry.item),
    ),
  });
}

async function createItem(request: Request, typeKey: string) {
  const plugin = requireType(await requireSession(request), typeKey);
  const body = await readJson<{ data?: unknown }>(request);
  const item = await transaction((tx) => addItem(tx, plugin, body.data));
  return jsonResponse({ item }, 201);
}

async function updateItem(request: Request, typeKey: string, itemId: string) {
  const plugin = requireType(await requireSession(request), typeKey);
  if (!UUID.test(itemId)) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
  const body = await readJson<{ data?: unknown }>(request);
  const item = await transaction(async (tx) => {
    await lockLibrary(tx, typeKey);
    const existing = await loadEntries(tx, typeKey);
    const previous = existing.find((entry) => entry.id === itemId);
    if (!previous) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
    const lists = await loadLists(tx, typeKey, plugin);
    const data = checkItem(plugin, body.data, existing, previous, lists);
    await checkFileReferences(tx, typeKey, data);
    await tx`
      update public.library_items set data = ${tx.json(data as never)}, updated_at = now()
      where id = ${itemId}`;
    await syncListNames(tx, plugin, data);
    return describeEntry(plugin, { ...previous, item: data });
  });
  return jsonResponse({ item });
}

/**
 * POST /library/{typeKey}/items/batch with `{ changes: [{ id, data }] }`: every change is
 * checked (each against the library as the earlier changes leave it) and all or none saved.
 */
async function updateBatch(request: Request, typeKey: string) {
  const plugin = requireType(await requireSession(request), typeKey);
  const body = await readJson<{ changes?: unknown }>(request);
  const changes = body.changes;
  if (
    !Array.isArray(changes) ||
    changes.length < 1 ||
    changes.length > MAX_BATCH ||
    !changes.every(
      (change) =>
        change &&
        typeof change === 'object' &&
        typeof change.id === 'string' &&
        UUID.test(change.id),
    ) ||
    new Set(changes.map((change) => change.id)).size !== changes.length
  ) {
    invalid(`Send 1 to ${MAX_BATCH} changes, each to a different item.`);
  }
  const items = await transaction(async (tx) => {
    await lockLibrary(tx, typeKey);
    const existing = await loadEntries(tx, typeKey);
    const lists = await loadLists(tx, typeKey, plugin);
    const saved = [];
    for (const change of changes as { id: string; data: unknown }[]) {
      const index = existing.findIndex((entry) => entry.id === change.id);
      if (index === -1) throw new HttpError(404, 'NOT_FOUND', 'An item could not be found.');
      const data = checkItem(plugin, change.data, existing, existing[index], lists);
      await checkFileReferences(tx, typeKey, data);
      existing[index] = { ...existing[index], item: data };
      await tx`
        update public.library_items set data = ${tx.json(data as never)}, updated_at = now()
        where id = ${change.id}`;
      await syncListNames(tx, plugin, data, lists);
      saved.push(describeEntry(plugin, existing[index]));
    }
    return saved;
  });
  return jsonResponse({ items });
}

/** GET /library/{typeKey}/export: every item (archived ones too) as CSV rows. */
async function exportItems(request: Request, typeKey: string) {
  const plugin = requireType(await requireSession(request), typeKey);
  const columns = plugin.library?.importColumns;
  if (!columns || columns.length === 0 || !plugin.library?.exportItem) {
    throw new HttpError(400, 'EXPORT_NOT_SUPPORTED', 'This library cannot be downloaded.');
  }
  const entries = await transaction((tx) => loadEntries(tx, typeKey));
  return jsonResponse({
    columns: [...columns, ...READ_ONLY_COLUMNS],
    readOnly: [...READ_ONLY_COLUMNS],
    rows: entries.map((entry) => exportRow(plugin, entry)),
  });
}

/** Reads the rows of an import: pasted lines, or CSV rows already matched to columns. */
function importInputs(
  columns: string[],
  body: { lines?: unknown; rows?: unknown },
): { input: Record<string, string>; empty: boolean; id?: string; files?: number }[] {
  if (body.rows !== undefined) {
    const rows = body.rows;
    if (
      !Array.isArray(rows) ||
      rows.length < 1 ||
      rows.length > MAX_IMPORT_LINES ||
      !rows.every(
        (row) =>
          row &&
          typeof row === 'object' &&
          !Array.isArray(row) &&
          Object.values(row).every(
            (value) => typeof value === 'string' && value.length <= MAX_IMPORT_LINE,
          ),
      )
    ) {
      invalid(
        `Upload 1 to ${MAX_IMPORT_LINES} rows of text, each cell up to ${MAX_IMPORT_LINE} characters.`,
      );
    }
    return (rows as Record<string, string>[]).map((row) => {
      const input: Record<string, string> = {};
      for (const column of columns) input[column] = (row[column] ?? '').trim();
      const files = Number((row.files ?? '').trim() || '0');
      const id = (row.id ?? '').trim();
      return {
        input,
        empty: columns.every((column) => input[column] === ''),
        ...(UUID.test(id) ? { id } : {}),
        ...(Number.isInteger(files) && files > 0 ? { files } : {}),
      };
    });
  }
  const lines = body.lines;
  if (
    !Array.isArray(lines) ||
    lines.length < 1 ||
    lines.length > MAX_IMPORT_LINES ||
    !lines.every((line) => typeof line === 'string' && line.length <= MAX_IMPORT_LINE)
  ) {
    invalid(`Paste 1 to ${MAX_IMPORT_LINES} lines of up to ${MAX_IMPORT_LINE} characters.`);
  }
  return (lines as string[]).map((line) => {
    const parts = line.split('|');
    const input: Record<string, string> = {};
    columns.forEach((column, index) => {
      input[column] = (
        index === columns.length - 1 ? parts.slice(index).join('|') : (parts[index] ?? '')
      ).trim();
    });
    return { input, empty: !line.trim() };
  });
}

/**
 * POST /library/{typeKey}/import with `{ lines, dryRun }` or `{ rows, dryRun }`. Each
 * pasted line is split on the vertical bar into the type's import columns, trimmed, the
 * last column taking the rest of the line; each CSV row arrives already as columns by name
 * (read-only columns of a downloaded file included). Every row is checked against the
 * library and the rows before it. A refusal (such as a duplicate) is `refused`, with
 * `present` when the library already holds the item; any other failure is `invalid`. A
 * downloaded row naming an item already here is present; one that carried files is
 * refused, since files do not travel in CSV. Without a dry run the new rows are saved
 * together.
 */
async function importItems(request: Request, typeKey: string) {
  const plugin = requireType(await requireSession(request), typeKey);
  const columns = plugin.library?.importColumns;
  if (!columns || columns.length === 0) {
    throw new HttpError(400, 'IMPORT_NOT_SUPPORTED', 'This library does not take pasted lines.');
  }
  const body = await readJson<{
    lines?: unknown;
    rows?: unknown;
    dryRun?: unknown;
    pending?: unknown;
  }>(request);
  const inputs = importInputs(columns, body);
  const dryRun = body.dryRun !== false;
  // A dry run of a later part of a file: the items the earlier parts would add, as this
  // service returned them, so a repeat across parts is found too. Never saved.
  const pending = body.pending ?? [];
  if (
    !Array.isArray(pending) ||
    pending.length > MAX_PENDING ||
    (pending.length > 0 && !dryRun) ||
    !pending.every((item) => item && typeof item === 'object' && !Array.isArray(item))
  ) {
    invalid('Earlier items are sent with a dry run only, as the items it returned.');
  }
  const results = await transaction(async (tx) => {
    await lockLibrary(tx, typeKey);
    const existing = await loadEntries(tx, typeKey);
    const ids = new Set(existing.map((entry) => entry.id));
    const lists = await loadLists(tx, typeKey, plugin);
    for (const item of pending as unknown[]) {
      existing.push({ id: crypto.randomUUID(), item, used: false, archived: false, usage: [] });
      for (const [listKey, names] of Object.entries(itemListNames(plugin, item))) {
        const current = (lists[listKey] ??= []);
        for (const name of names) {
          if (!current.some((entry) => listNameKey(entry) === listNameKey(name)))
            current.push(name);
        }
      }
    }
    // Saved together after every row is checked: one statement rather than one per row.
    const toSave: { id: string; data: unknown }[] = [];
    const outcome: {
      status: 'new' | 'refused' | 'invalid';
      /** A saved item's id. */
      id?: string;
      reason?: string;
      /** The library already holds this item. */
      present?: boolean;
      item?: unknown;
      /** Names the line adds to the type's lists, by list key. */
      newNames?: Record<string, string[]>;
    }[] = [];
    for (const { input, empty, id, files } of inputs) {
      if (empty) {
        outcome.push({ status: 'invalid', reason: 'This line is empty.' });
        continue;
      }
      if (id && ids.has(id)) {
        outcome.push({ status: 'refused', present: true, reason: 'Already in the library.' });
        continue;
      }
      if (files) {
        outcome.push({
          status: 'refused',
          reason: `It had ${files === 1 ? 'a file' : `${files} files`} attached, which a CSV file does not carry. Add it with the form instead.`,
        });
        continue;
      }
      try {
        const data = checkItem(plugin, input, existing, undefined, lists);
        await checkFileReferences(tx, typeKey, data);
        // Later lines see the names this one adds, saved or not.
        const newNames: Record<string, string[]> = {};
        for (const [listKey, names] of Object.entries(itemListNames(plugin, data))) {
          const current = (lists[listKey] ??= []);
          for (const name of names) {
            if (current.some((entry) => listNameKey(entry) === listNameKey(name))) continue;
            current.push(name);
            (newNames[listKey] ??= []).push(name);
          }
        }
        const newId = crypto.randomUUID();
        if (!dryRun) {
          toSave.push({ id: newId, data });
          await syncListNames(tx, plugin, data);
        }
        // Later lines are checked against this one too.
        existing.push({
          id: newId,
          item: data,
          used: false,
          archived: false,
          usage: [],
        });
        outcome.push({
          status: 'new',
          ...(dryRun ? {} : { id: newId }),
          item: data,
          ...(Object.keys(newNames).length > 0 ? { newNames } : {}),
        });
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        outcome.push({
          status: error.code === 'ITEM_REFUSED' ? 'refused' : 'invalid',
          reason: error.message,
          ...(error instanceof ItemRefusedError && error.present ? { present: true } : {}),
        });
      }
    }
    if (toSave.length > 0) {
      // A microsecond apart, so the library's own order (by time added) is the file's.
      await tx`
        insert into public.library_items (id, type_key, data, created_at)
        select (item.value->>'id')::uuid, ${typeKey}, item.value->'data',
               now() + (item.ordinality - 1) * interval '1 microsecond'
        from jsonb_array_elements(${tx.json(toSave as never)}::jsonb) with ordinality as item
        order by item.ordinality`;
    }
    return outcome;
  });
  return jsonResponse({
    dryRun,
    results,
    saved: dryRun ? 0 : results.filter((result) => result.status === 'new').length,
  });
}

/**
 * POST /library/{typeKey}/files with `{ name, size, mime, sha256 }` → `{ fileId, uploadUrl }`.
 * An identical file already stored for the type returns its id and no upload address.
 */
async function uploadFile(request: Request, typeKey: string) {
  requireType(await requireSession(request), typeKey);
  const body = await readJson<{ name?: unknown; size?: unknown; mime?: unknown; sha256?: unknown }>(
    request,
  );
  if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > 200) {
    invalid('A file needs a name.');
  }
  if (typeof body.size !== 'number' || !Number.isInteger(body.size) || body.size < 1) {
    invalid('A file needs its size in bytes.');
  }
  if (typeof body.mime !== 'string' || body.mime.length > 100) invalid('A file needs its type.');
  if (typeof body.sha256 !== 'string' || !SHA256.test(body.sha256)) {
    invalid('A file needs its SHA-256 hash.');
  }
  const client = serviceClient();
  const outcome = await transaction(async (tx) => {
    await lockLibrary(tx, typeKey);
    return registerUpload(tx, client, typeKey, {
      mime: (body.mime as string).toLowerCase(),
      size: body.size as number,
      sha256: body.sha256 as string,
    });
  });
  await removeStoredFiles(client, outcome.removed);
  return jsonResponse({ fileId: outcome.fileId, uploadUrl: outcome.uploadUrl }, 201);
}

/** POST …/items/{id}/archive with `{ archived }` (default true): hides or restores an item. */
async function archiveItem(request: Request, typeKey: string, itemId: string) {
  const session = await requireSession(request);
  if (!TYPE_KEY.test(typeKey) || !libraryScopeAllows(session, typeKey)) {
    throw new HttpError(403, 'LIBRARY_SCOPE', 'This PIN does not open that library.');
  }
  if (!UUID.test(itemId)) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
  const text = await request.text();
  let archived = true;
  if (text.trim()) {
    try {
      archived = (JSON.parse(text) as { archived?: unknown })?.archived !== false;
    } catch {
      invalid('A valid JSON request body is required.');
    }
  }
  const rows = await transaction(
    (tx) => tx`
      update public.library_items
      set archived_at = ${archived ? new Date() : null}, updated_at = now()
      where id = ${itemId} and type_key = ${typeKey}
      returning id`,
  );
  if (rows.length === 0) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
  return jsonResponse({ archived });
}

/** POST …/items/{id}/delete: removes an item that was never used; a used one is archived. */
async function deleteItem(request: Request, typeKey: string, itemId: string) {
  const session = await requireSession(request);
  if (!TYPE_KEY.test(typeKey) || !libraryScopeAllows(session, typeKey)) {
    throw new HttpError(403, 'LIBRARY_SCOPE', 'This PIN does not open that library.');
  }
  if (!UUID.test(itemId)) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
  const outcome = await transaction(async (tx) => {
    await lockLibrary(tx, typeKey);
    const [used] = await tx`select 1 from public.library_usage where item_id = ${itemId} limit 1`;
    if (used) {
      const rows = await tx`
        update public.library_items set archived_at = coalesce(archived_at, now())
        where id = ${itemId} and type_key = ${typeKey} returning id`;
      if (rows.length === 0) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
      return { deleted: false, archived: true };
    }
    const rows = await tx`
      delete from public.library_items where id = ${itemId} and type_key = ${typeKey} returning id`;
    if (rows.length === 0) throw new HttpError(404, 'NOT_FOUND', 'That item could not be found.');
    return { deleted: true, archived: false };
  });
  return jsonResponse(outcome);
}

/** Each declared list with its names and how many items (archived ones too) use each. */
function listsWithUse(
  plugin: EventPlugin | null,
  entries: { item: unknown }[],
  lists: Record<string, string[]>,
) {
  if (!plugin?.library?.lists) return [];
  const uses = entries.map((entry) => itemListNames(plugin, entry.item));
  return plugin.library.lists.map((list) => ({
    key: list.key,
    name: list.name,
    maxLength: list.maxLength ?? 40,
    names: (lists[list.key] ?? []).map((name) => ({
      name,
      usedBy: uses.filter((names) =>
        (names[list.key] ?? []).some((used) => listNameKey(used) === listNameKey(name)),
      ).length,
    })),
  }));
}

function readListName(value: unknown, max: number): string {
  const name = typeof value === 'string' ? tidyListName(value) : '';
  if (name.length < 1 || name.length > max) invalid(`A name is 1 to ${max} characters.`);
  return name;
}

/**
 * POST /library/{typeKey}/lists/{listKey} with one of `{ add: name }` (adds a name),
 * `{ rename: from, to }` (renames a name, or merges it into one already in the list,
 * rewriting every item that uses it, all or none) or `{ remove: name }` (removes a name no
 * item uses, archived ones included). Returns the type's lists with their use.
 */
async function changeList(request: Request, typeKey: string, listKey: string) {
  const plugin = requireType(await requireSession(request), typeKey);
  const list = plugin.library?.lists?.find((entry) => entry.key === listKey);
  if (!list) throw new HttpError(404, 'NOT_FOUND', 'That list could not be found.');
  const max = list.maxLength ?? 40;
  const body = await readJson<{ add?: unknown; rename?: unknown; to?: unknown; remove?: unknown }>(
    request,
  );
  const lists = await transaction(async (tx) => {
    await lockLibrary(tx, typeKey);
    const existing = await loadEntries(tx, typeKey);
    const names = (await loadLists(tx, typeKey, plugin))[listKey] ?? [];
    const find = (name: string) => names.find((entry) => listNameKey(entry) === listNameKey(name));
    const usersOf = (name: string) =>
      existing.filter((entry) =>
        (itemListNames(plugin, entry.item)[listKey] ?? []).some(
          (used) => listNameKey(used) === listNameKey(name),
        ),
      );
    if (body.add !== undefined) {
      const name = readListName(body.add, max);
      const already = find(name);
      if (already) throw new HttpError(409, 'ITEM_REFUSED', `“${already}” is already in the list.`);
      await tx`
        insert into public.library_list_names (type_key, list_key, name, name_key)
        values (${typeKey}, ${listKey}, ${name}, ${listNameKey(name)})`;
    } else if (body.rename !== undefined) {
      const from = find(readListName(body.rename, max));
      if (!from) throw new HttpError(404, 'NOT_FOUND', 'That name is not in the list.');
      const wanted = readListName(body.to, max);
      const other = find(wanted);
      // Into another name already in the list: a merge, keeping that name's spelling.
      const to = other && listNameKey(other) !== listNameKey(from) ? other : wanted;
      const users = usersOf(from);
      const rename = plugin.library?.renameListName;
      if (users.length > 0 && !rename) invalid('This library cannot rename names its items use.');
      const lists = await loadLists(tx, typeKey, plugin);
      lists[listKey] = [...names.filter((entry) => entry !== from), ...(other ? [] : [to])];
      for (const entry of users) {
        const data = checkItem(
          plugin,
          rename!(entry.item, listKey, from, to),
          existing,
          entry,
          lists,
        );
        await tx`
          update public.library_items set data = ${tx.json(data as never)}, updated_at = now()
          where id = ${entry.id}`;
        entry.item = data;
      }
      await tx`
        delete from public.library_list_names
        where type_key = ${typeKey} and list_key = ${listKey} and name_key = ${listNameKey(from)}`;
      await tx`
        insert into public.library_list_names (type_key, list_key, name, name_key)
        values (${typeKey}, ${listKey}, ${to}, ${listNameKey(to)})
        on conflict (type_key, list_key, name_key) do update set name = excluded.name`;
    } else if (body.remove !== undefined) {
      const name = find(readListName(body.remove, max));
      if (!name) throw new HttpError(404, 'NOT_FOUND', 'That name is not in the list.');
      const users = usersOf(name).length;
      if (users > 0) {
        throw new HttpError(
          409,
          'ITEM_REFUSED',
          `“${name}” stays while ${users} item${users === 1 ? ' uses' : 's use'} it.`,
        );
      }
      await tx`
        delete from public.library_list_names
        where type_key = ${typeKey} and list_key = ${listKey} and name_key = ${listNameKey(name)}`;
    } else {
      invalid('Add, rename, or remove a name.');
    }
    return listsWithUse(plugin, existing, await loadLists(tx, typeKey, plugin));
  });
  return jsonResponse({ lists });
}

/** POST /library/{typeKey}/pin with `{ organiserPin, pin | null }`. */
async function setTypePin(request: Request, typeKey: string) {
  if (!TYPE_KEY.test(typeKey)) invalid('Choose an event type.');
  const body = await readJson<{ organiserPin?: unknown; pin?: unknown }>(request);
  await requireOrganiserPin(serviceClient(), request, body.organiserPin);
  const pin = body.pin ?? null;
  if (pin !== null && (typeof pin !== 'string' || !PIN.test(pin))) {
    invalid('A library PIN is 4 to 12 digits.');
  }
  const pinHash = pin === null ? null : await hashPin(pin);
  await transaction(async (tx) => {
    if (pinHash === null) {
      await tx`delete from public.library_pins where type_key = ${typeKey}`;
    } else {
      await tx`
        insert into public.library_pins (type_key, pin_hash) values (${typeKey}, ${pinHash})
        on conflict (type_key) do update set pin_hash = excluded.pin_hash, updated_at = now()`;
    }
    // Sessions opened with the old PIN end.
    await tx`delete from public.library_sessions where scope = ${typeKey}`;
  });
  return jsonResponse({ hasPin: pinHash !== null });
}

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return optionsResponse(request);
  const { pathname } = new URL(request.url);
  const pathParts = pathname.split('/').filter(Boolean);
  const at = pathParts.indexOf('library');
  const [first, second, third, fourth] = at === -1 ? pathParts : pathParts.slice(at + 1);
  if (request.method === 'GET') {
    // The names of event types that keep a library, so a PIN can be entered for one.
    if (first === 'offered' && !second) {
      return jsonResponse({
        types: eventPlugins()
          .filter((plugin) => plugin.library)
          .map((plugin) => ({ key: plugin.key, name: plugin.name })),
      });
    }
    if (first === 'types' && !second) return listTypes(request);
    if (first && second === 'items' && !third) return listItems(request, first);
    if (first && second === 'export' && !third) return exportItems(request, first);
    throw new HttpError(404, 'NOT_FOUND', 'The requested library operation was not found.');
  }
  if (request.method !== 'POST') {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'This method is not supported.');
  }
  if (first === 'session' && !second) return openSession(request);
  if (first && second === 'pin' && !third) return setTypePin(request, first);
  if (first && second === 'import' && !third) return importItems(request, first);
  if (first && second === 'files' && !third) return uploadFile(request, first);
  if (first && second === 'lists' && third && !fourth) return changeList(request, first, third);
  if (first && second === 'items') {
    if (!third) return createItem(request, first);
    if (third === 'batch' && !fourth) return updateBatch(request, first);
    if (!fourth) return updateItem(request, first, third);
    if (fourth === 'archive') return archiveItem(request, first, third);
    if (fourth === 'delete') return deleteItem(request, first, third);
  }
  throw new HttpError(404, 'NOT_FOUND', 'The requested library operation was not found.');
}

Deno.serve(async (request) => {
  try {
    return withCors(await handle(request), request);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'INTERNAL_ERROR';
    try {
      await logRejectedAction(serviceClient(), request, code);
    } catch {
      // The log is best effort; the response must not depend on it.
    }
    return errorResponse(error, request);
  }
});
