// Showing a running event from its live messages without reloading.
//
// Each message after a change carries the event's public view (what spectators and the
// display see). A player's or host's own view is that public view with their private part
// laid over it; the private part comes with every view they load, and a message lists the
// audiences whose private part changed, so only they reload. Files in a public view arrive
// as `{ $file: id }` markers and are filled from the signed addresses already held.
import { isFileRef, type FileRef } from '../../lib/files';

/** How one audience's view differs from the public view (the server's `privatePart`). */
export type PrivatePart = { set: Record<string, unknown>; omit: string[] } | { whole: unknown };

export interface PublicShown {
  view: unknown;
  attention: unknown;
  wakeAt: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** How live messages name an audience: `host`, or a participant id's first 8 characters. */
export function audienceTag(audience: string): string {
  return audience === 'host' ? audience : audience.slice(0, 8);
}

/** The public view with a private part laid over it. */
export function withPrivatePart(publicView: unknown, part: PrivatePart | null | undefined) {
  if (!part) return publicView;
  if ('whole' in part) return part.whole;
  if (!isPlainObject(publicView)) return publicView;
  const merged: Record<string, unknown> = { ...publicView };
  for (const key of part.omit) delete merged[key];
  return { ...merged, ...part.set };
}

/** Remembers every signed file address seen in a value, by file id. */
export function rememberFiles(value: unknown, files: Map<string, FileRef>) {
  if (Array.isArray(value)) {
    for (const entry of value) rememberFiles(entry, files);
  } else if (isPlainObject(value)) {
    if (isFileRef(value)) {
      if (value.url) files.set(value.fileId, value);
      return;
    }
    for (const entry of Object.values(value)) rememberFiles(entry, files);
  }
}

/**
 * Replaces `{ $file: id }` markers with the addresses held. Returns undefined when a file
 * is not yet known, so the caller reloads to get its address.
 */
export function fillFiles(value: unknown, files: Map<string, FileRef>): unknown {
  let missing = false;
  const fill = (entry: unknown): unknown => {
    if (Array.isArray(entry)) return entry.map(fill);
    if (!isPlainObject(entry)) return entry;
    if (typeof entry.$file === 'string' && Object.keys(entry).length === 1) {
      const known = files.get(entry.$file);
      if (!known) missing = true;
      return known ?? entry;
    }
    return Object.fromEntries(Object.entries(entry).map(([key, inner]) => [key, fill(inner)]));
  };
  const filled = fill(value);
  return missing ? undefined : filled;
}
