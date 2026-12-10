import { describe, expect, it } from 'vitest';
import { checkInOrThrow, createTournament, invoke, snapshot } from './helpers';
import { functionsConfigured } from './setup';

function saveWifi(
  code: string,
  credentials: { adminToken?: string; playerToken?: string },
  body: unknown,
) {
  return invoke<{ wifi?: unknown; error?: { code: string; message: string } }>(
    `game-nights/${code}/wifi`,
    { method: 'POST', ...credentials, body },
  );
}

describe.skipIf(!functionsConfigured)('Wi-Fi details', () => {
  it('lets the admin save, change, and clear them, and shows them to every viewer', async () => {
    const tournament = await createTournament();
    const code = tournament.spectatorCode;
    const admin = { adminToken: tournament.adminToken };

    expect((await snapshot(code)).body.gameNight.wifi).toBeNull();

    // Punctuation in the password is kept exactly as typed.
    const saved = await saveWifi(code, admin, {
      ssid: 'Home; "Guest"',
      password: 'p@ss:word,1',
      security: 'WPA',
    });
    expect(saved.status).toBe(200);
    const asViewer = await snapshot(code);
    expect(asViewer.body.gameNight.wifi).toEqual({
      ssid: 'Home; "Guest"',
      password: 'p@ss:word,1',
      security: 'WPA',
    });

    // An open network keeps no password, even when one is sent.
    await saveWifi(code, admin, { ssid: 'Open house', password: 'ignored', security: 'nopass' });
    expect((await snapshot(code)).body.gameNight.wifi).toEqual({
      ssid: 'Open house',
      password: null,
      security: 'nopass',
    });

    // Bad details are refused and leave the saved ones alone.
    for (const body of [
      { ssid: '', password: 'longenough', security: 'WPA' },
      { ssid: 'x'.repeat(33), password: 'longenough', security: 'WPA' },
      { ssid: 'Home', password: 'short', security: 'WPA' },
      { ssid: 'Home', password: '', security: 'WEP' },
      { ssid: 'Home', password: 'longenough', security: 'WPA3' },
    ]) {
      const refused = await saveWifi(code, admin, body);
      expect(refused.status).toBe(400);
      expect(refused.body.error?.code).toBe('VALIDATION_ERROR');
    }
    expect((await snapshot(code)).body.gameNight.wifi?.ssid).toBe('Open house');

    // Only the admin may change them.
    const guest = await checkInOrThrow(code, 'Wifi Guest');
    const byPlayer = await saveWifi(code, { playerToken: guest.token }, { ssid: null });
    expect(byPlayer.status).toBe(401);
    expect((await snapshot(code)).body.gameNight.wifi).not.toBeNull();

    const cleared = await saveWifi(code, admin, { ssid: null });
    expect(cleared.status).toBe(200);
    expect((await snapshot(code)).body.gameNight.wifi).toBeNull();
  });
});
