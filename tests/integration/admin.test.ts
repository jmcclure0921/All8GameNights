import { describe, expect, it } from 'vitest';
import {
  checkIn,
  checkInOrThrow,
  createEvent,
  createTournament,
  eventAction,
  eventRoute,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  scores,
  snapshot,
  startTournament,
} from './helpers';
import { functionsConfigured } from './setup';

function claim(code: string, adminPin: string, token = newToken(), deviceId = newDeviceId()) {
  return invoke<{ admin?: boolean; error?: { code: string } }>(`game-nights/${code}/admin/claim`, {
    method: 'POST',
    deviceId,
    body: { adminPin, adminTokenHash: hashToken(token) },
  });
}

describe.skipIf(!functionsConfigured)('admin control', () => {
  it('gives a second device admin control with the PIN, alongside the first', async () => {
    const tournament = await createTournament({ adminPin: '86420' });
    const code = tournament.spectatorCode;
    const token = newToken();
    const wrong = await claim(code, '11111', token);
    expect(wrong.status).toBe(403);
    expect(wrong.body).toMatchObject({ error: { code: 'WRONG_PIN' } });
    const before = await snapshot(code, { adminToken: token });
    expect(before.status).toBe(401);

    const right = await claim(code, '86420', token);
    expect(right.status).toBe(200);
    const second = await snapshot(code, { adminToken: token });
    expect(second.body.gameNight.viewer.role).toBe('admin');
    const first = await snapshot(code, { adminToken: tournament.adminToken });
    expect(first.body.gameNight.viewer.role).toBe('admin');
    // Claiming again with the same device is harmless.
    expect((await claim(code, '86420', token)).status).toBe(200);
  });

  it('limits wrong PINs per device and per tournament', async () => {
    const tournament = await createTournament({ adminPin: '2468' });
    const code = tournament.spectatorCode;
    const device = newDeviceId();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await claim(code, '0000', newToken(), device)).status).toBe(403);
    }
    const blocked = await claim(code, '2468', newToken(), device);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect((await claim(code, '2468', newToken())).status).toBe(200);

    for (let attempt = 0; attempt < 25; attempt += 1) {
      expect((await claim(code, '9999')).status).toBe(403);
    }
    const tournamentBlocked = await claim(code, '2468');
    expect(tournamentBlocked.status).toBe(429);
  });

  it('lets an admin change the PIN, and only an admin', async () => {
    const tournament = await createTournament({ adminPin: '1357' });
    const code = tournament.spectatorCode;
    const player = await checkInOrThrow(code, `Pin Tester ${newDeviceId().slice(0, 6)}`);
    const byPlayer = await invoke(`game-nights/${code}/admin/pin`, {
      method: 'POST',
      playerToken: player.token,
      body: { adminPin: '9753' },
    });
    expect(byPlayer.status).toBe(401);
    const invalid = await invoke(`game-nights/${code}/admin/pin`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { adminPin: '12' },
    });
    expect(invalid.status).toBe(400);
    const changed = await invoke(`game-nights/${code}/admin/pin`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { adminPin: '9753' },
    });
    expect(changed.status).toBe(200);
    expect((await claim(code, '1357')).status).toBe(403);
    expect((await claim(code, '9753')).status).toBe(200);
  });

  it('records the admin’s own player and includes them in events unless they sit out', async () => {
    const tournament = await createTournament();
    const code = tournament.spectatorCode;
    const adminPlayerToken = newToken();
    const adminCheckIn = await invoke<{ participant: { id: string } }>(
      `game-nights/${code}/check-in`,
      {
        method: 'POST',
        adminToken: tournament.adminToken,
        body: {
          displayName: `Admin ${newDeviceId().slice(0, 6)}`,
          tokenHash: hashToken(adminPlayerToken),
        },
      },
    );
    expect(adminCheckIn.status).toBe(201);
    const adminPlayer = adminCheckIn.body.participant.id;
    const guest = await checkInOrThrow(code, `Guest ${newDeviceId().slice(0, 6)}`);
    // A plain check-in does not change who the admin's player is.
    await checkIn(code, { displayName: `Other ${newDeviceId().slice(0, 6)}` });
    await startTournament(code, tournament.adminToken);
    const adminDevice = { adminToken: tournament.adminToken, playerToken: adminPlayerToken };
    const view = await snapshot(code, adminDevice);
    expect(view.body.gameNight).toMatchObject({
      adminParticipantId: adminPlayer,
      adminSitsOut: false,
    });

    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Admin plays',
      config: { questions: [{ prompt: 'Two plus two?', answer: '4' }], secondsPerQuestion: 60 },
    });
    const eventId = created.body.event.id;
    const rosterOf = async (id: string) =>
      (await snapshot(code, adminDevice)).body.gameNight.events.find((event) => event.id === id)
        ?.roster ?? [];
    expect(
      (await rosterOf(eventId)).find((row) => row.participantId === adminPlayer),
    ).toMatchObject({
      playing: true,
    });

    // Sitting out takes the admin's player off events that start from now on.
    const sitOut = await invoke(`game-nights/${code}/admin/sit-out`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { sitOut: true },
    });
    expect(sitOut.status).toBe(200);
    expect(
      (await rosterOf(eventId)).find((row) => row.participantId === adminPlayer),
    ).toMatchObject({
      playing: false,
      reason: 'admin_sitting_out',
    });
    const byPlayer = await invoke(`game-nights/${code}/admin/sit-out`, {
      method: 'POST',
      playerToken: guest.token,
      body: { sitOut: false },
    });
    expect(byPlayer.status).toBe(401);
    await invoke(`game-nights/${code}/admin/sit-out`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { sitOut: false },
    });

    // An event whose host may not play leaves out the admin while the admin hosts it.
    const team = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice-team',
      title: 'Teams',
    });
    expect(
      (await rosterOf(team.body.event.id)).find((row) => row.participantId === adminPlayer),
    ).toMatchObject({ playing: false, reason: 'barred' });

    // The admin hosts and plays the individual event, and scores like anyone else.
    expect((await eventRoute(code, eventId, 'start', adminDevice)).status).toBe(200);
    const answered = await eventAction(code, eventId, adminDevice, {
      type: 'answer',
      payload: { text: '4' },
    });
    expect(answered.status).toBe(200);
    await eventAction(
      code,
      eventId,
      { playerToken: guest.token },
      { type: 'answer', payload: { text: '3' } },
    );
    await eventAction(code, eventId, adminDevice, { type: 'close' });
    // The other player never answered, so finishing asks the host to confirm.
    const warned = await eventRoute(code, eventId, 'finish', adminDevice);
    expect(warned.body.error?.code).toBe('FINISH_WARNING');
    expect((await eventRoute(code, eventId, 'finish', adminDevice, { confirm: true })).status).toBe(
      200,
    );
    const entry = (await scores(code)).body.entries.find(
      (row) => row.eventId === eventId && row.participantId === adminPlayer,
    );
    expect(entry).toMatchObject({ delta: 1, possible: 1 });
  });
});
