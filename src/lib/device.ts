// Device identity and the credentials this browser holds.
//
// The app runs over plain HTTP on a home network, so only APIs available outside a secure
// context are used: `crypto.getRandomValues` for randomness and the bundled SHA-256 for
// hashing. Tokens are created here and only their hash is ever sent for registration.
import { sha256Hex, toHex } from './sha256';

const PREFIX = 'agn.';
const KEYS = {
  deviceId: `${PREFIX}deviceId`,
  adminToken: (code: string) => `${PREFIX}admin.${code}`,
  playerToken: (code: string) => `${PREFIX}player.${code}`,
  pendingPlayerToken: (code: string) => `${PREFIX}pendingPlayer.${code}`,
  watching: (code: string) => `${PREFIX}watching.${code}`,
  libraryToken: `${PREFIX}library`,
  rememberedProfile: `${PREFIX}profile`,
};

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, String(value)),
  };
}

let fallback: Storage | undefined;

/** Local storage, or an in-memory stand-in when the browser refuses it (private mode). */
export function deviceStorage(): Storage {
  try {
    const storage = globalThis.localStorage;
    const probe = `${PREFIX}probe`;
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    fallback ??= memoryStorage();
    return fallback;
  }
}

/** Random bytes as lowercase hex. */
export function randomHex(byteCount: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(byteCount)));
}

/** A random identifier for idempotency keys and similar; replaces `crypto.randomUUID`. */
export function randomId(): string {
  return randomHex(16);
}

/** A new 256-bit credential token. */
export function createToken(): string {
  return randomHex(32);
}

/** The SHA-256 hash of a token, which is what the server stores and compares. */
export function tokenHash(token: string): string {
  return sha256Hex(token);
}

/** This browser's random device id, sent as `X-Device-Id` and used only for rate limits. */
export function getDeviceId(storage = deviceStorage()): string {
  let deviceId = storage.getItem(KEYS.deviceId);
  if (!deviceId || !/^[a-f0-9]{32}$/.test(deviceId)) {
    deviceId = randomHex(16);
    storage.setItem(KEYS.deviceId, deviceId);
  }
  return deviceId;
}

function read(storage: Storage, key: string): string | null {
  const value = storage.getItem(key);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export const credentials = {
  getAdminToken: (code: string, storage = deviceStorage()) => read(storage, KEYS.adminToken(code)),
  setAdminToken: (code: string, token: string, storage = deviceStorage()) =>
    storage.setItem(KEYS.adminToken(code), token),
  clearAdminToken: (code: string, storage = deviceStorage()) =>
    storage.removeItem(KEYS.adminToken(code)),

  getPlayerToken: (code: string, storage = deviceStorage()) =>
    read(storage, KEYS.playerToken(code)),
  setPlayerToken: (code: string, token: string, storage = deviceStorage()) =>
    storage.setItem(KEYS.playerToken(code), token),
  clearPlayerToken: (code: string, storage = deviceStorage()) =>
    storage.removeItem(KEYS.playerToken(code)),

  /**
   * The token a check-in or phone move is waiting on. It is kept until the server confirms,
   * so a retry after a lost reply sends the same hash and gets the same check-in.
   */
  getPendingPlayerToken: (code: string, storage = deviceStorage()) =>
    read(storage, KEYS.pendingPlayerToken(code)),
  ensurePendingPlayerToken: (code: string, storage = deviceStorage()) => {
    const existing = read(storage, KEYS.pendingPlayerToken(code));
    if (existing) return existing;
    const token = createToken();
    storage.setItem(KEYS.pendingPlayerToken(code), token);
    return token;
  },
  clearPendingPlayerToken: (code: string, storage = deviceStorage()) =>
    storage.removeItem(KEYS.pendingPlayerToken(code)),
  /** Makes the pending token this device's player token for the tournament. */
  confirmPendingPlayerToken: (code: string, storage = deviceStorage()) => {
    const token = read(storage, KEYS.pendingPlayerToken(code));
    if (!token) return null;
    storage.setItem(KEYS.playerToken(code), token);
    storage.removeItem(KEYS.pendingPlayerToken(code));
    return token;
  },

  isWatching: (code: string, storage = deviceStorage()) =>
    storage.getItem(KEYS.watching(code)) === '1',
  setWatching: (code: string, watching: boolean, storage = deviceStorage()) => {
    if (watching) storage.setItem(KEYS.watching(code), '1');
    else storage.removeItem(KEYS.watching(code));
  },

  getLibraryToken: (storage = deviceStorage()) => read(storage, KEYS.libraryToken),
  setLibraryToken: (token: string, storage = deviceStorage()) =>
    storage.setItem(KEYS.libraryToken, token),
  clearLibraryToken: (storage = deviceStorage()) => storage.removeItem(KEYS.libraryToken),
};

export interface RememberedProfile {
  id: string;
  displayName: string;
}

export function getRememberedProfile(storage = deviceStorage()): RememberedProfile | null {
  try {
    const value = JSON.parse(storage.getItem(KEYS.rememberedProfile) ?? 'null') as unknown;
    if (
      value &&
      typeof value === 'object' &&
      typeof (value as RememberedProfile).id === 'string' &&
      typeof (value as RememberedProfile).displayName === 'string'
    ) {
      return value as RememberedProfile;
    }
  } catch {
    // Ignore unreadable values; the device is treated as new.
  }
  return null;
}

export function setRememberedProfile(profile: RememberedProfile | null, storage = deviceStorage()) {
  if (profile) storage.setItem(KEYS.rememberedProfile, JSON.stringify(profile));
  else storage.removeItem(KEYS.rememberedProfile);
}
