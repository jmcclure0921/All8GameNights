// Library files: pictures, sound, and video kept in a private storage bucket under random
// names, de-duplicated per event type by content hash. Item data refers to a file as
// `{ "$file": "<fileId>" }`. Addresses are signed for several hours and handed out only in
// a library response or in an event view that refers to the file; a signed address is
// reused while it has long enough left, so a client sees the same address on refetch.
// Addresses are returned as paths that the client resolves against its API address.
import type { SupabaseClient } from './client.ts';
import type { Tx } from './db.ts';
import { HttpError } from './errors.ts';

export const FILE_BUCKET = 'library-files';
const SIGNED_HOURS = 6;
/** A signed address is handed out again only while it has at least this long left. */
const REUSE_MIN_HOURS = 2;
/** Files nobody refers to are kept this long, so an item can be saved after its upload. */
const UNREFERENCED_GRACE_MINUTES = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIMITS: Record<'image' | 'audio' | 'video', { bytes: number; mimes: string[] }> = {
  image: {
    bytes: 5 * 1024 * 1024,
    mimes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
  },
  audio: {
    bytes: 10 * 1024 * 1024,
    mimes: ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/webm'],
  },
  video: { bytes: 50 * 1024 * 1024, mimes: ['video/mp4', 'video/webm'] },
};

/** The kind of a file this type allows, or 415 / 413. */
export function fileKind(mime: string, size: number): 'image' | 'audio' | 'video' {
  const kind = (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).find((key) =>
    LIMITS[key].mimes.includes(mime),
  );
  if (!kind) {
    throw new HttpError(
      415,
      'UNSUPPORTED_MEDIA',
      'Use a PNG, JPEG, GIF or WebP picture, an MP3, AAC, Ogg, WAV or WebM sound, or an MP4 or WebM video.',
    );
  }
  const limit = LIMITS[kind].bytes;
  if (size > limit) {
    throw new HttpError(
      413,
      'FILE_TOO_LARGE',
      `${kind[0].toUpperCase()}${kind.slice(1)} files can be at most ${limit / 1024 / 1024} MB.`,
    );
  }
  return kind;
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

/** A copy of `value` with each known `{ "$file": id }` replaced by `{ fileId, url }`. */
export function replaceFileMarkers(value: unknown, urls: Map<string, string>): unknown {
  if (Array.isArray(value)) return value.map((entry) => replaceFileMarkers(entry, urls));
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.$file === 'string' && Object.keys(record).length === 1) {
      const url = urls.get(record.$file);
      return url ? { fileId: record.$file, url } : { fileId: record.$file, url: null };
    }
    return Object.fromEntries(
      Object.entries(record).map(([key, entry]) => [key, replaceFileMarkers(entry, urls)]),
    );
  }
  return value;
}

/** The path and query of a storage address, to be resolved against the API address. */
function relativeAddress(address: string): string {
  const url = new URL(address);
  return `${url.pathname}${url.search}`;
}

/** Signed download addresses for these files, reusing ones that still have long enough. */
export async function signFiles(
  client: SupabaseClient,
  ids: Iterable<string>,
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id));
  const urls = new Map<string, string>();
  if (wanted.length === 0) return urls;
  const { data, error } = await client
    .from('library_files')
    .select('id, storage_path, signed_url, signed_until')
    .in('id', wanted);
  if (error) throw error;
  const reuseAfter = Date.now() + REUSE_MIN_HOURS * 3600 * 1000;
  const stale: { id: string; storage_path: string }[] = [];
  for (const row of data ?? []) {
    if (row.signed_url && row.signed_until && Date.parse(row.signed_until) > reuseAfter) {
      urls.set(row.id, row.signed_url);
    } else {
      stale.push(row);
    }
  }
  if (stale.length > 0) {
    const { data: signed, error: signError } = await client.storage
      .from(FILE_BUCKET)
      .createSignedUrls(
        stale.map((row) => row.storage_path),
        SIGNED_HOURS * 3600,
      );
    if (signError) throw signError;
    const until = new Date(Date.now() + SIGNED_HOURS * 3600 * 1000 - 60_000).toISOString();
    for (const row of stale) {
      const entry = (signed ?? []).find((item) => item.path === row.storage_path);
      if (!entry?.signedUrl) continue;
      const url = relativeAddress(entry.signedUrl);
      urls.set(row.id, url);
      const { error: saveError } = await client
        .from('library_files')
        .update({ signed_url: url, signed_until: until })
        .eq('id', row.id);
      if (saveError) throw saveError;
    }
  }
  return urls;
}

/** `value` with its file markers replaced by signed addresses. */
export async function withFileAddresses<T>(client: SupabaseClient, value: T): Promise<T> {
  const ids = fileIdsIn(value);
  if (ids.size === 0) return value;
  return replaceFileMarkers(value, await signFiles(client, ids)) as T;
}

/** The signed addresses for every file the given items refer to, by file id. */
export async function fileAddressesFor(
  client: SupabaseClient,
  values: unknown[],
): Promise<Record<string, string>> {
  const ids = new Set<string>();
  for (const value of values) fileIdsIn(value, ids);
  return Object.fromEntries(await signFiles(client, ids));
}

/** Refuses item data that refers to a file this type does not have. */
export async function checkFileReferences(tx: Tx, typeKey: string, data: unknown) {
  const ids = [...fileIdsIn(data)];
  if (ids.length === 0) return;
  if (!ids.every((id) => UUID.test(id))) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'An attached file could not be found.');
  }
  const [{ count }] = await tx<{ count: number }[]>`
    select count(*)::int as count from public.library_files
    where type_key = ${typeKey} and id = any(${ids}::uuid[])`;
  if (count !== ids.length) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'An attached file could not be found.');
  }
}

/**
 * Registers an upload: an identical file already stored for this type returns its id and
 * no upload address; otherwise a new random name is reserved and a signed upload address
 * returned. Files of this type that nothing refers to are removed first.
 */
export async function registerUpload(
  tx: Tx,
  client: SupabaseClient,
  typeKey: string,
  input: { mime: string; size: number; sha256: string },
): Promise<{ fileId: string; uploadUrl: string | null; removed: string[] }> {
  const kind = fileKind(input.mime, input.size);
  // Sweep: files of this type that no item and no unfinished event refers to.
  const removed = await tx<{ id: string; storage_path: string }[]>`
    delete from public.library_files as file
    where file.type_key = ${typeKey}
      and file.sha256 <> ${input.sha256}
      and file.created_at < now() - make_interval(mins => ${UNREFERENCED_GRACE_MINUTES})
      and not exists (
        select 1 from public.library_items as item
        where item.type_key = ${typeKey} and strpos(item.data::text, file.id::text) > 0)
      and not exists (
        select 1 from public.events as event
        where event.type_key = ${typeKey}
          and event.status in ('pending', 'forming', 'active', 'tiebreak')
          and (strpos(coalesce(event.setup::text, ''), file.id::text) > 0
            or strpos(coalesce(event.state::text, ''), file.id::text) > 0))
    returning file.id, file.storage_path`;
  const [existing] = await tx<{ id: string; storage_path: string }[]>`
    select id, storage_path from public.library_files
    where type_key = ${typeKey} and sha256 = ${input.sha256}`;
  let file = existing;
  if (!file) {
    [file] = await tx<{ id: string; storage_path: string }[]>`
      insert into public.library_files (type_key, kind, mime, size, sha256, storage_path)
      values (${typeKey}, ${kind}, ${input.mime}, ${input.size}, ${input.sha256},
              ${`${typeKey}/${crypto.randomUUID()}`})
      returning id, storage_path`;
  }
  // An identical file is reused only once its upload has arrived.
  const [stored] = await tx`
    select 1 from storage.objects where bucket_id = ${FILE_BUCKET} and name = ${file.storage_path}`;
  let uploadUrl: string | null = null;
  if (!stored) {
    const { data, error } = await client.storage
      .from(FILE_BUCKET)
      .createSignedUploadUrl(file.storage_path, { upsert: true });
    if (error) throw error;
    uploadUrl = relativeAddress(data.signedUrl);
  }
  return { fileId: file.id, uploadUrl, removed: removed.map((row) => row.storage_path) };
}

/** Removes swept files from storage; a failure leaves only an orphaned object behind. */
export async function removeStoredFiles(client: SupabaseClient, paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await client.storage.from(FILE_BUCKET).remove(paths);
  if (error) console.error('Could not remove swept library files', error.message);
}
