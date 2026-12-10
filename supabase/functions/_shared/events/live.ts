// Live views: what the engine sends with each change so devices need not reload.
//
// After each change the engine works out the viewer-level ("public") view once, which holds
// nothing private, and sends it in the live message. Each audience (the host, and each
// playing participant) also has a private part: how its own view differs from the public
// one. Only a hash of each private part is kept; the message lists the audiences whose
// hash changed, and only those devices reload. A device shows the public view with its
// private part laid over it.
import type { Actor } from './types.ts';

/** The viewer every public view is made for: nobody in particular. */
export const PUBLIC_VIEWER: Actor = { role: 'viewer', participantId: null };

/** A public view larger than this (as JSON) is left out of the message; devices reload. */
export const MAX_PUBLIC_VIEW_CHARS = 32_000;

/**
 * How one audience's view differs from the public view. For two plain objects, the keys
 * whose values differ (`set`) and the public keys the audience's view does not have
 * (`omit`); otherwise the whole view (`whole`).
 */
export type PrivatePart = { set: Record<string, unknown>; omit: string[] } | { whole: unknown };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Equality by value, as stored (key order does not matter). */
export function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left)) {
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameJson(item, right[index]))
    );
  }
  if (typeof left === 'object') {
    if (Array.isArray(right)) return false;
    const a = left as Record<string, unknown>;
    const b = right as Record<string, unknown>;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameJson(a[key], b[key]))
    );
  }
  return false;
}

export function privatePart(full: unknown, publicView: unknown): PrivatePart {
  if (!isPlainObject(full) || !isPlainObject(publicView)) {
    return sameJson(full, publicView) ? { set: {}, omit: [] } : { whole: full };
  }
  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(full)) {
    if (
      !Object.prototype.hasOwnProperty.call(publicView, key) ||
      !sameJson(value, publicView[key])
    ) {
      set[key] = value;
    }
  }
  const omit = Object.keys(publicView).filter(
    (key) => !Object.prototype.hasOwnProperty.call(full, key),
  );
  return { set, omit };
}

/** The public view with a private part laid over it: the audience's own view. */
export function withPrivatePart(publicView: unknown, part: PrivatePart | null): unknown {
  if (!part) return publicView;
  if ('whole' in part) return part.whole;
  if (!isPlainObject(publicView)) return publicView;
  const merged: Record<string, unknown> = { ...publicView };
  for (const key of part.omit) delete merged[key];
  return { ...merged, ...part.set };
}

/** Which audience an actor belongs to: `host`, a participant id, or none (public). */
export function audienceKey(actor: Actor): string | null {
  if (actor.role === 'host') return 'host';
  if (actor.role === 'player' && actor.participantId) return actor.participantId;
  return null;
}

/**
 * How a live message names an audience: `host`, or the first 8 characters of a participant
 * id. Two players sharing a tag only means one reloads when it need not.
 */
export function audienceTag(audience: string): string {
  return audience === 'host' ? audience : audience.slice(0, 8);
}

/** JSON with object keys sorted, so equal values always give the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * A short fingerprint of a value: two 53-bit string hashes (cyrb53) of its canonical JSON.
 * It only decides whether a device reloads, and it runs for every audience inside the
 * event's lock, so it is synchronous and cheap rather than cryptographic.
 */
export function fingerprint(value: unknown): string {
  const text = canonical(value);
  return `${cyrb53(text, 1).toString(36)}.${cyrb53(text, 2).toString(36)}`;
}

function cyrb53(text: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
