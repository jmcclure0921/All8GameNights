// What a test run put in the local stack's libraries, so it can be taken out again even
// when the run crashes. Each run writes a ledger file (its process id, then one line per
// library item or list name it created) under node_modules/.cache/test-library-items. A
// run sweeps its own ledger when it ends, and at its start sweeps every ledger whose run
// has ended without doing so. Only what a ledger names is removed, never anything else in
// the library. Plain Node, so it runs the same on Windows, macOS, and Linux.
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const projectRoot = path.resolve(process.cwd());
const ledgerDir = path.join(projectRoot, 'node_modules', '.cache', 'test-library-items');

/** The local database: TEST_DATABASE_URL, or the port in supabase/config.toml. */
export function localDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  let port = '54322';
  try {
    const config = readFileSync(path.join(projectRoot, 'supabase', 'config.toml'), 'utf8');
    port = config.match(/\[db\][^[]*?\bport\s*=\s*(\d+)/)?.[1] ?? port;
  } catch {
    // The default port, then.
  }
  return `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
}

/** Starts a run's ledger and returns its file. */
export function startLedger(suite) {
  mkdirSync(ledgerDir, { recursive: true });
  const file = path.join(
    ledgerDir,
    `${suite}-${Date.now()}-${randomBytes(4).toString('hex')}.ndjson`,
  );
  writeFileSync(file, `${JSON.stringify({ pid: process.pid })}\n`);
  return file;
}

/**
 * Notes library items a run created, each `{ id, data }`. The data is kept so the list
 * names an item brought in can be taken out even if the test removed the item itself.
 * Does nothing without a ledger.
 */
export function recordItems(file, typeKey, items) {
  if (!file || items.length === 0) return;
  appendFileSync(
    file,
    items.map(({ id, data }) => `${JSON.stringify({ typeKey, id, data })}\n`).join(''),
  );
}

/** Notes a list name a run added or renamed to. Does nothing without a ledger. */
export function recordListName(file, typeKey, listKey, name) {
  if (!file) return;
  appendFileSync(file, `${JSON.stringify({ typeKey, listKey, name })}\n`);
}

const SAVES = [
  /game-nights\/[^/]+\/events\/[^/]+\/library\/?$/,
  /library\/[a-z0-9-]+\/items\/?$/,
  /library\/[a-z0-9-]+\/import\/?$/,
];

/**
 * The texts one item sent would be saved with, to find it by: every piece of six or more
 * characters between line breaks, `|`, commas and quotes, with spacing collapsed. Fields an
 * event type rewrites on saving are short, so they drop out.
 */
function textsOf(value, out = new Set()) {
  if (typeof value === 'string') {
    for (const part of value.split(/\r?\n|[|,"]/)) {
      const text = part.replace(/\s+/g, ' ').trim();
      if (text.length >= 6) out.add(text);
    }
  } else if (Array.isArray(value)) {
    for (const entry of value) textsOf(entry, out);
  } else if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) textsOf(entry, out);
  }
  return out;
}

/** Each item a request would save, as its texts: one line or row each, or the one item. */
function itemTexts(requestBody) {
  const many = requestBody?.lines ?? requestBody?.rows;
  const sent = Array.isArray(many) ? many : [requestBody?.data];
  return sent.map((entry) => [...textsOf(entry)]).filter((texts) => texts.length > 0);
}

/**
 * Notes, before it is sent, a request that may save library items, and returns a key for
 * `recordResponse`. A run that crashes while such a request is out never hears which items
 * it saved; the sweep then finds them by type, time and the texts sent. Returns null for
 * other requests or without a ledger.
 */
export function notePending(file, pathname, method, requestBody) {
  if (!file || method !== 'POST' || !SAVES.some((save) => save.test(pathname))) return null;
  if (requestBody?.dryRun === true) return null;
  const typeKey = pathname.match(/library\/([a-z0-9-]+)\/(?:items|import)\/?$/)?.[1] ?? null;
  const items = itemTexts(requestBody);
  if (items.length === 0) return null;
  const pending = randomBytes(6).toString('hex');
  appendFileSync(file, `${JSON.stringify({ pending, typeKey, at: Date.now(), items })}\n`);
  return pending;
}

/**
 * Notes what a library API response says was created: an item from `POST
 * library/{type}/items` or from a host's `POST game-nights/{code}/events/{id}/library`, the
 * saved rows of `POST library/{type}/import`, or a name added (or renamed to) with `POST
 * library/{type}/lists/{list}`.
 */
export function recordResponse(file, pathname, method, status, body, requestBody, pending) {
  if (!file) return;
  if (pending) appendFileSync(file, `${JSON.stringify({ resolved: pending })}\n`);
  if (method !== 'POST' || status >= 300 || !body) return;
  if (/game-nights\/[^/]+\/events\/[^/]+\/library\/?$/.test(pathname)) {
    if (typeof body.item?.id === 'string') {
      recordItems(file, null, [{ id: body.item.id, data: body.item.data ?? null }]);
    }
    return;
  }
  const match = pathname.match(/library\/([a-z0-9-]+)\/(items|import|lists\/([a-z0-9-]+))\/?$/);
  if (!match) return;
  const [, typeKey, route, listKey] = match;
  if (route === 'items' && typeof body.item?.id === 'string') {
    recordItems(file, typeKey, [{ id: body.item.id, data: body.item.data ?? null }]);
  } else if (route === 'import' && Array.isArray(body.results)) {
    recordItems(
      file,
      typeKey,
      body.results
        .filter((result) => typeof result?.id === 'string')
        .map((result) => ({ id: result.id, data: result.item ?? null })),
    );
  } else if (listKey) {
    const name = requestBody?.add ?? requestBody?.to;
    if (typeof name === 'string') recordListName(file, typeKey, listKey, name);
  }
}

function running(pid) {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return error?.code === 'EPERM';
  }
}

function readLedger(file) {
  const [head, ...lines] = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const parse = (line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null; // A line cut short by a crash.
    }
  };
  return { pid: parse(head)?.pid, entries: lines.map(parse).filter(Boolean) };
}

/**
 * Removes what the named ledgers recorded, then the ledgers. Items go with their usage
 * marks; a list name goes when it was added by a run or named by an item removed here,
 * and no item left in the library names it.
 */
async function removeRecorded(files, keepPending = false) {
  const items = [];
  const names = [];
  const pendings = new Map();
  for (const file of files) {
    for (const entry of readLedger(file).entries) {
      if (entry.id) items.push(entry);
      else if (entry.name) names.push(entry);
      else if (entry.pending) pendings.set(entry.pending, entry);
      else if (entry.resolved) pendings.delete(entry.resolved);
    }
  }
  let removed = 0;
  if (items.length > 0 || names.length > 0 || pendings.size > 0) {
    const client = new pg.Client({ connectionString: localDatabaseUrl() });
    await client.connect();
    try {
      await client.query('begin');
      // Requests that never answered: their items, of the type, saved within minutes of
      // the request, each holding every text of one item it sent.
      for (const entry of pendings.values()) {
        for (const texts of entry.items ?? []) {
          const found = await client.query(
            `select id, type_key, data from public.library_items
             where ($1::text is null or type_key = $1)
               and created_at
                 between to_timestamp($2::double precision / 1000) - interval '5 seconds'
                     and to_timestamp($2::double precision / 1000) + interval '5 minutes'
               and not exists (select 1 from unnest($3::text[]) as text
                               where strpos(data::text, text) = 0)`,
            [entry.typeKey, entry.at, texts.map((text) => JSON.stringify(text).slice(1, -1))],
          );
          for (const row of found.rows) {
            items.push({ typeKey: row.type_key, id: row.id, data: row.data });
          }
        }
      }
      const ids = items.map((entry) => entry.id);
      await client.query('delete from public.library_usage where item_id = any($1::uuid[])', [ids]);
      const result = await client.query(
        `with named as (
           select type_key, list_key, name from jsonb_to_recordset($2::jsonb)
             as recorded(type_key text, list_key text, name text)),
         removed as (
           delete from public.library_items where id = any($1::uuid[])
           returning type_key, data),
         made as (
           select type_key, data from removed
           union all
           select type_key, data from jsonb_to_recordset($3::jsonb)
             as recorded(type_key text, data jsonb)
           where type_key is not null and data is not null),
         names_removed as (
           delete from public.library_list_names as list
           where (exists (select 1 from made
                          where made.type_key = list.type_key
                            and strpos(made.data::text, to_jsonb(list.name)::text) > 0)
                  or exists (select 1 from named
                             where named.type_key = list.type_key
                               and named.list_key = list.list_key and named.name = list.name))
             and not exists (
               select 1 from public.library_items as item
               where item.type_key = list.type_key and not (item.id = any($1::uuid[]))
                 and strpos(item.data::text, to_jsonb(list.name)::text) > 0)
           returning 1)
         select (select count(*) from removed)::int as items`,
        [
          ids,
          JSON.stringify(
            names.map((entry) => ({
              type_key: entry.typeKey,
              list_key: entry.listKey,
              name: entry.name,
            })),
          ),
          JSON.stringify(items.map((entry) => ({ type_key: entry.typeKey, data: entry.data }))),
        ],
      );
      removed = result.rows[0].items;
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      await client.end();
    }
  }
  for (const file of files) {
    if (keepPending && pendings.size > 0) {
      // A request still out may yet save items: keep its note for the next run's sweep,
      // which runs once this process has ended.
      writeFileSync(
        file,
        [{ pid: process.pid }, ...pendings.values()]
          .map((entry) => `${JSON.stringify(entry)}\n`)
          .join(''),
      );
    } else {
      rmSync(file, { force: true });
    }
  }
  return removed;
}

/** Sweeps the ledgers of runs that ended without sweeping their own. */
export async function sweepEndedRuns() {
  let files;
  try {
    files = readdirSync(ledgerDir).map((name) => path.join(ledgerDir, name));
  } catch {
    return 0;
  }
  const ended = files.filter((file) => {
    const { pid } = readLedger(file);
    return typeof pid !== 'number' || !running(pid);
  });
  return removeRecorded(ended);
}

/** Sweeps a run's own ledger, at its end. */
export async function sweepLedger(file) {
  if (!file) return 0;
  return removeRecorded([file], true);
}
