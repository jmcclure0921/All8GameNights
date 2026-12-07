import { apiRequest } from '../../lib/api-client';
import { createToken, credentials, tokenHash } from '../../lib/device';
import type { LibraryEntry } from '../../events/types';

/** One library item as the API returns it. */
export interface LibraryItemRecord {
  id: string;
  data: unknown;
  label: string | null;
  used: boolean;
  archived: boolean;
  usage: { gameNightId: string; usedAt: string }[];
}

export interface LibraryTypeSummary {
  key: string;
  name: string;
  available: boolean;
  items: number;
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

  items: (typeKey: string) =>
    apiRequest<{ items: LibraryItemRecord[] }>(`library/${typeKey}/items`, { library: true }),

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

/**
 * Files cannot be attached to library items yet: uploading arrives with file storage.
 * Item forms receive this so they can offer the control and explain the refusal.
 */
export function uploadFileNotAvailable(): Promise<{ fileId: string }> {
  return Promise.reject(
    new Error('Attaching files to library items is not available yet. Save the item without it.'),
  );
}
