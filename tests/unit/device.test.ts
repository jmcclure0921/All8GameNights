import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createToken,
  credentials,
  getDeviceId,
  getRememberedProfile,
  randomId,
  setRememberedProfile,
  tokenHash,
} from '../../src/lib/device';
import { resolveApiUrl } from '../../src/lib/config';

describe('device identity', () => {
  beforeEach(() => localStorage.clear());

  it('creates a device id once and keeps it', () => {
    const first = getDeviceId();
    expect(first).toMatch(/^[a-f0-9]{32}$/);
    expect(getDeviceId()).toBe(first);
  });

  it('replaces a malformed stored device id', () => {
    localStorage.setItem('agn.deviceId', 'not-hex');
    expect(getDeviceId()).toMatch(/^[a-f0-9]{32}$/);
  });

  it('creates distinct 256-bit tokens and hashes them with SHA-256', () => {
    const token = createToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(createToken()).not.toBe(token);
    expect(tokenHash(token)).toBe(createHash('sha256').update(token).digest('hex'));
    expect(randomId()).toMatch(/^[a-f0-9]{32}$/);
  });

  it('stores admin and player tokens per tournament and clears them independently', () => {
    const admin = createToken();
    const player = createToken();
    credentials.setAdminToken('123456', admin);
    credentials.setPlayerToken('123456', player);
    expect(credentials.getAdminToken('123456')).toBe(admin);
    expect(credentials.getAdminToken('654321')).toBeNull();
    credentials.clearAdminToken('123456');
    expect(credentials.getAdminToken('123456')).toBeNull();
    expect(credentials.getPlayerToken('123456')).toBe(player);
  });

  it('reuses a pending check-in token until it is confirmed', () => {
    const pending = credentials.ensurePendingPlayerToken('123456');
    expect(credentials.ensurePendingPlayerToken('123456')).toBe(pending);
    expect(credentials.getPlayerToken('123456')).toBeNull();
    expect(credentials.confirmPendingPlayerToken('123456')).toBe(pending);
    expect(credentials.getPlayerToken('123456')).toBe(pending);
    expect(credentials.getPendingPlayerToken('123456')).toBeNull();
    expect(credentials.ensurePendingPlayerToken('123456')).not.toBe(pending);
  });

  it('ignores stored tokens that are not well formed', () => {
    localStorage.setItem('agn.admin.123456', 'garbage');
    expect(credentials.getAdminToken('123456')).toBeNull();
  });

  it('remembers the watching choice, library session, and last profile', () => {
    credentials.setWatching('123456', true);
    expect(credentials.isWatching('123456')).toBe(true);
    credentials.setWatching('123456', false);
    expect(credentials.isWatching('123456')).toBe(false);

    const library = createToken();
    credentials.setLibraryToken(library);
    expect(credentials.getLibraryToken()).toBe(library);

    setRememberedProfile({ id: 'p1', displayName: 'Mike' });
    expect(getRememberedProfile()).toEqual({ id: 'p1', displayName: 'Mike' });
    localStorage.setItem('agn.profile', '{broken');
    expect(getRememberedProfile()).toBeNull();
  });
});

describe('API address on the home network', () => {
  it('keeps the configured URL when the page is opened on this machine', () => {
    expect(resolveApiUrl('http://127.0.0.1:54321', 'localhost')).toBe('http://127.0.0.1:54321');
  });

  it('uses the page host name when the configured URL is loopback', () => {
    expect(resolveApiUrl('http://127.0.0.1:54321', '192.168.1.20')).toBe(
      'http://192.168.1.20:54321',
    );
  });

  it('leaves a non-loopback configured URL alone', () => {
    expect(resolveApiUrl('http://10.0.0.5:54321', '192.168.1.20')).toBe('http://10.0.0.5:54321');
  });
});
