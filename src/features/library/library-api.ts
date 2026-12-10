import { apiRequest } from '../../lib/api-client';
import { fileAddress } from '../../lib/files';
import { sha256Hex } from '../../lib/sha256';
import { createToken, credentials, tokenHash } from '../../lib/device';
import type { LibraryEntry } from '../../events/types';
import type { FieldValue, LibraryFieldRecord } from './browse';

/** One library item as the API returns it. */
export interface LibraryItemRecord {
  id: string;
  data: unknown;
  label: string | null;
  used: boolean;
  archived: boolean;
  usage: { gameNightId: string; usedAt: string }[];
  /** When it was added to the library. */
  addedAt?: string | null;
  /** Its value for each of the type's fields, by field key. */
  fields?: Record<string, FieldValue | FieldValue[]>;
}

export interface LibraryTypeSummary {
  key: string;
  name: string;
  available: boolean;
  items: number;
  /** Column names for pasted lines, or null when the type takes none. */
  importColumns?: string[] | null;
  /** Columns a CSV download adds after the import columns, or null when it cannot download. */
  exportColumns?: string[] | null;
  /** What its items can be sorted and filtered by. */
  fields?: LibraryFieldRecord[];
  /** The type's name lists, such as equipment. */
  lists?: { key: string; name: string; maxLength?: number }[];
}

/** One of a type's name lists, each name with how many items (archived ones too) use it. */
export interface LibraryListRecord {
  key: string;
  name: string;
  maxLength: number;
  names: { name: string; usedBy: number }[];
}

/** The names of each list by list key, as plugins receive them. */
export function listNamesByKey(lists: LibraryListRecord[] | undefined): Record<string, string[]> {
  return Object.fromEntries((lists ?? []).map((list) => [list.key, list.names.map((n) => n.name)]));
}

/** One pasted line as the server judged it. */
export interface ImportLineResult {
  status: 'new' | 'refused' | 'invalid';
  /** The id a saved item was given (not on a dry run). */
  id?: string;
  reason?: string;
  /** Refused because the library already holds it. */
  present?: boolean;
  item?: unknown;
  /** Names the line would add to the type's lists, by list key. */
  newNames?: Record<string, string[]>;
}

/** The plugin-facing shape of an item. */
export function asEntry<Item>(record: LibraryItemRecord): LibraryEntry<Item> {
  return {
    id: record.id,
    item: record.data as Item,
    used: record.used,
    archived: record.archived,
    usage: record.usage,
  };
}

/** "Never used", or when and how often: shown wherever a library is listed. */
export function usageText(record: { usage: { gameNightId: string; usedAt: string }[] }) {
  if (record.usage.length === 0) return 'Never used';
  const tournaments = new Map<string, string>();
  for (const entry of record.usage) {
    if (!tournaments.has(entry.gameNightId)) {
      tournaments.set(entry.gameNightId, new Date(entry.usedAt).toLocaleDateString());
    }
  }
  const count = tournaments.size;
  return `Used in ${count} tournament${count === 1 ? '' : 's'}: ${[...tournaments.values()].join(', ')}`;
}

const post = <T>(path: string, body: unknown) =>
  apiRequest<T>(`library/${path}`, { method: 'POST', body, library: true });

export const libraryApi = {
  offered: () =>
    apiRequest<{ types: { key: string; name: string }[] }>('library/offered', {
      adminToken: null,
      playerToken: null,
    }),

  /** Opens a session with the organiser PIN, or a type's own PIN with `typeKey`. */
  async open(pin: string, typeKey?: string) {
    const token = createToken();
    const opened = await apiRequest<{ scope: string; expiresAt: string }>('library/session', {
      method: 'POST',
      body: { pin, tokenHash: tokenHash(token), ...(typeKey ? { typeKey } : {}) },
    });
    credentials.setLibraryToken(token);
    return opened;
  },

  close: () => credentials.clearLibraryToken(),

  hasSession: () => Boolean(credentials.getLibraryToken()),

  types: () =>
    apiRequest<{ scope: string; types: LibraryTypeSummary[] }>('library/types', { library: true }),

  /** Items with signed addresses for the files they refer to, by file id. */
  items: (typeKey: string) =>
    apiRequest<{
      items: LibraryItemRecord[];
      lists?: LibraryListRecord[];
      files?: Record<string, string>;
    }>(`library/${typeKey}/items`, { library: true }),

  /**
   * Adds a name to a list, renames one (merging it into a name already there, and
   * rewriting the items that use it), or removes one no item uses.
   */
  changeList: (
    typeKey: string,
    listKey: string,
    change: { add: string } | { rename: string; to: string } | { remove: string },
  ) => post<{ lists: LibraryListRecord[] }>(`${typeKey}/lists/${listKey}`, change),

  /**
   * Checks pasted lines (`dryRun`) or saves them, at most 500 a request. A dry run may
   * carry `pending`, the items earlier parts of the same paste would add, so repeats of
   * them are found (see import-batches.ts).
   */
  importLines: (typeKey: string, lines: string[], dryRun: boolean, pending: unknown[] = []) =>
    post<{ dryRun: boolean; results: ImportLineResult[]; saved: number }>(`${typeKey}/import`, {
      lines,
      dryRun,
      ...(pending.length > 0 ? { pending } : {}),
    }),

  /** As `importLines`, for a CSV file's rows matched to columns by name. */
  importRows: (
    typeKey: string,
    rows: Record<string, string>[],
    dryRun: boolean,
    pending: unknown[] = [],
  ) =>
    post<{ dryRun: boolean; results: ImportLineResult[]; saved: number }>(`${typeKey}/import`, {
      rows,
      dryRun,
      ...(pending.length > 0 ? { pending } : {}),
    }),

  /** Every item (archived ones too) as rows of a CSV file. */
  exportRows: (typeKey: string) =>
    apiRequest<{ columns: string[]; readOnly: string[]; rows: Record<string, string>[] }>(
      `library/${typeKey}/export`,
      { library: true },
    ),

  /**
   * Uploads a file for this type's items and returns its id; an identical file already
   * stored returns the same id without uploading again.
   */
  async uploadFile(typeKey: string, file: File): Promise<{ fileId: string }> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const registered = await post<{ fileId: string; uploadUrl: string | null }>(
      `${typeKey}/files`,
      { name: file.name, size: file.size, mime: file.type, sha256: sha256Hex(bytes) },
    );
    if (registered.uploadUrl) {
      const response = await fetch(fileAddress(registered.uploadUrl), {
        method: 'PUT',
        headers: { 'content-type': file.type, 'x-upsert': 'true' },
        body: file,
      });
      if (!response.ok) throw new Error('The file could not be uploaded. Try again.');
    }
    return { fileId: registered.fileId };
  },

  create: (typeKey: string, data: unknown) =>
    post<{ item: LibraryItemRecord }>(`${typeKey}/items`, { data }),

  update: (typeKey: string, id: string, data: unknown) =>
    post<{ item: LibraryItemRecord }>(`${typeKey}/items/${id}`, { data }),

  /** Saves every change or none. */
  updateMany: (typeKey: string, changes: { id: string; data: unknown }[]) =>
    post<{ items: LibraryItemRecord[] }>(`${typeKey}/items/batch`, { changes }),

  archive: (typeKey: string, id: string, archived: boolean) =>
    post<{ archived: boolean }>(`${typeKey}/items/${id}/archive`, { archived }),

  /** Deletes an item never used; a used item is archived instead. */
  remove: (typeKey: string, id: string) =>
    post<{ deleted: boolean; archived: boolean }>(`${typeKey}/items/${id}/delete`, {}),

  setPin: (typeKey: string, organiserPin: string, pin: string | null) =>
    apiRequest<{ hasPin: boolean }>(`library/${typeKey}/pin`, {
      method: 'POST',
      body: { organiserPin, pin },
    }),
};
