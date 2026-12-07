import { describe, expect, it } from 'vitest';
import {
  checkIn,
  checkInOrThrow,
  createTournament,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  snapshot,
  withDatabase,
} from './helpers';
import { databaseConfigured, functionsConfigured } from './setup';

type ErrorBody = { error: { code: string } };
type ProfileRow = {
  id: string;
  displayName: string;
  tournamentsAttended: number;
  wins: number;
  status: 'available' | 'checked_in' | 'removed';
};

function uniqueName(label: string) {
  return `${label} ${Math.random().toString(36).slice(2, 8)}`;
}

function search(code: string, q: string, deviceId = newDeviceId()) {
  return invoke<{ profiles: ProfileRow[] } & Partial<ErrorBody>>(
    `game-nights/${code}/profiles?q=${encodeURIComponent(q)}`,
    { deviceId },
  );
}

function rosterAction(
  code: string,
  adminToken: string,
  participantId: string,
  action: string,
  body: unknown = {},
) {
  return invoke<{
    participant: { id: string; away: boolean; removed: boolean; hasDevice: boolean };
  }>(`game-nights/${code}/participants/${participantId}/${action}`, {
    method: 'POST',
    adminToken,
    body,
  });
}

describe.skipIf(!functionsConfigured)('check-in', () => {
  it('checks in a new name, then finds that profile by search', async () => {
    const tournament = await createTournament();
    const name = uniqueName('Searchable');
    const player = await checkInOrThrow(tournament.spectatorCode, name);

    const found = await search(tournament.spectatorCode, name);
    expect(found.status).toBe(200);
    const row = found.body.profiles.find((profile) => profile.id === player.profileId);
    expect(row).toMatchObject({ displayName: name, status: 'checked_in' });

    const tooShort = await search(tournament.spectatorCode, 'a');
    expect(tooShort.status).toBe(400);
  });

  it('returns the same check-in when the same device retries', async () => {
    const tournament = await createTournament();
    const name = uniqueName('Retry');
    const first = await checkIn(tournament.spectatorCode, { displayName: name });
    expect(first.status).toBe(201);
    const again = await checkIn(
      tournament.spectatorCode,
      { profileId: first.body.participant.profileId },
      { token: first.token, deviceId: first.deviceId },
    );
    expect(again.status).toBe(201);
    expect(again.body.participant.id).toBe(first.body.participant.id);

    const view = await snapshot(tournament.spectatorCode, { playerToken: first.token });
    expect(view.status).toBe(200);
    expect(view.body.gameNight.viewer).toEqual({
      role: 'player',
      participantId: first.body.participant.id,
    });
  });

  it('refuses a profile that another device already holds', async () => {
    const tournament = await createTournament();
    const holder = await checkInOrThrow(tournament.spectatorCode, uniqueName('Holder'));
    const other = await checkIn(tournament.spectatorCode, { profileId: holder.profileId });
    expect(other.status).toBe(409);
    expect((other.body as unknown as ErrorBody).error.code).toBe('PROFILE_ALREADY_CHECKED_IN');
  });

  it('refuses a device that is already checked in as another player', async () => {
    const tournament = await createTournament();
    const first = await checkInOrThrow(tournament.spectatorCode, uniqueName('First'));
    const second = await checkIn(
      tournament.spectatorCode,
      { displayName: uniqueName('Second') },
      { token: first.token },
    );
    expect(second.status).toBe(409);
    expect((second.body as unknown as ErrorBody).error.code).toBe('DEVICE_ALREADY_CHECKED_IN');
  });

  it('lets exactly one of two simultaneous check-ins of one profile succeed', async () => {
    const tournament = await createTournament();
    // A phoneless player gives both devices the same existing profile to claim.
    const added = await invoke<{ participant: { id: string; profileId: string } }>(
      `game-nights/${tournament.spectatorCode}/participants`,
      {
        method: 'POST',
        adminToken: tournament.adminToken,
        body: { displayName: uniqueName('Race') },
      },
    );
    expect(added.status).toBe(201);
    const profileId = added.body.participant.profileId;

    const results = await Promise.all(
      Array.from({ length: 4 }, () => checkIn(tournament.spectatorCode, { profileId })),
    );
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409]);
    const winner = results.find((result) => result.status === 201)!;
    expect(winner.body.participant.id).toBe(added.body.participant.id);
    for (const loser of results.filter((result) => result.status === 409)) {
      expect((loser.body as unknown as ErrorBody).error.code).toBe('PROFILE_ALREADY_CHECKED_IN');
    }
  });

  it('refuses a removed player and their old device, and lets the admin restore them', async () => {
    const tournament = await createTournament();
    const name = uniqueName('Removed');
    const player = await checkInOrThrow(tournament.spectatorCode, name);
    const removed = await rosterAction(
      tournament.spectatorCode,
      tournament.adminToken,
      player.participantId,
      'remove',
    );
    expect(removed.status).toBe(200);
    expect(removed.body.participant.removed).toBe(true);

    const again = await checkIn(tournament.spectatorCode, { profileId: player.profileId });
    expect(again.status).toBe(409);
    expect((again.body as unknown as ErrorBody).error.code).toBe('PROFILE_REMOVED');

    const oldDevice = await snapshot(tournament.spectatorCode, { playerToken: player.token });
    expect(oldDevice.status).toBe(401);
    expect((oldDevice.body as unknown as ErrorBody).error.code).toBe('PLAYER_REMOVED');

    const listed = await search(tournament.spectatorCode, name);
    expect(listed.body.profiles.find((row) => row.id === player.profileId)?.status).toBe('removed');

    const restored = await rosterAction(
      tournament.spectatorCode,
      tournament.adminToken,
      player.participantId,
      'restore',
    );
    expect(restored.status).toBe(200);
    expect(restored.body.participant.removed).toBe(false);
  });

  it('only lets the admin or that player change away status', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Away'));
    const other = await checkInOrThrow(tournament.spectatorCode, uniqueName('Other'));
    const path = `game-nights/${tournament.spectatorCode}/participants/${player.participantId}/away`;

    const byOther = await invoke<ErrorBody>(path, {
      method: 'POST',
      playerToken: other.token,
      body: { away: true },
    });
    expect(byOther.status).toBe(401);

    const bySelf = await invoke<{ participant: { away: boolean } }>(path, {
      method: 'POST',
      playerToken: player.token,
      body: { away: true },
    });
    expect(bySelf.status).toBe(200);
    expect(bySelf.body.participant.away).toBe(true);

    const byAdmin = await invoke<{ participant: { away: boolean } }>(path, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { away: false },
    });
    expect(byAdmin.status).toBe(200);
    expect(byAdmin.body.participant.away).toBe(false);
  });

  it('moves a player to a new phone only after the admin approves', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Mover'));
    const newPhoneToken = newToken();
    const newPhoneHash = hashToken(newPhoneToken);
    const base = `game-nights/${tournament.spectatorCode}/check-in/move`;

    const requested = await invoke<{ status: string; participantId: string }>(base, {
      method: 'POST',
      body: { profileId: player.profileId, tokenHash: newPhoneHash },
    });
    expect(requested.status).toBe(200);
    expect(requested.body).toEqual({ status: 'pending', participantId: player.participantId });

    const pendingStatus = await invoke<{ status: string }>(`${base}?tokenHash=${newPhoneHash}`);
    expect(pendingStatus.body.status).toBe('pending');

    const adminView = await snapshot(tournament.spectatorCode, {
      adminToken: tournament.adminToken,
    });
    expect(adminView.body.gameNight.pending?.moveRequests).toContain(player.participantId);
    const publicView = await snapshot(tournament.spectatorCode);
    expect(publicView.body.gameNight.pending).toBeUndefined();

    const approved = await rosterAction(
      tournament.spectatorCode,
      tournament.adminToken,
      player.participantId,
      'move',
      { approve: true },
    );
    expect(approved.status).toBe(200);

    const approvedStatus = await invoke<{ status: string }>(`${base}?tokenHash=${newPhoneHash}`);
    expect(approvedStatus.body.status).toBe('approved');

    const newPhone = await snapshot(tournament.spectatorCode, { playerToken: newPhoneToken });
    expect(newPhone.body.gameNight.viewer.participantId).toBe(player.participantId);
    const oldPhone = await snapshot(tournament.spectatorCode, { playerToken: player.token });
    expect(oldPhone.status).toBe(401);
    expect((oldPhone.body as unknown as ErrorBody).error.code).toBe('INVALID_PLAYER_TOKEN');
  });

  it('drops a move request the admin denies', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Denied'));
    const newPhoneHash = hashToken(newToken());
    const base = `game-nights/${tournament.spectatorCode}/check-in/move`;
    await invoke(base, {
      method: 'POST',
      body: { profileId: player.profileId, tokenHash: newPhoneHash },
    });
    const denied = await rosterAction(
      tournament.spectatorCode,
      tournament.adminToken,
      player.participantId,
      'move',
      { approve: false },
    );
    expect(denied.status).toBe(200);
    const status = await invoke<{ status: string }>(`${base}?tokenHash=${newPhoneHash}`);
    expect(status.body.status).toBe('none');
    const stillOld = await snapshot(tournament.spectatorCode, { playerToken: player.token });
    expect(stillOld.body.gameNight.viewer.participantId).toBe(player.participantId);

    const noRequest = await rosterAction(
      tournament.spectatorCode,
      tournament.adminToken,
      player.participantId,
      'move',
      { approve: true },
    );
    expect(noRequest.status).toBe(409);
  });

  it('lets a player undo a check-in until they have played', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Undo'));
    const undo = await invoke<{ undone: boolean }>(
      `game-nights/${tournament.spectatorCode}/check-in/undo`,
      { method: 'POST', playerToken: player.token, body: {} },
    );
    expect(undo.status).toBe(200);
    const view = await snapshot(tournament.spectatorCode);
    expect(view.body.gameNight.participants.map((row) => row.id)).not.toContain(
      player.participantId,
    );
  });

  it.skipIf(!databaseConfigured)('refuses undo once the player has played', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Played'));
    await withDatabase((client) =>
      client.query('update public.participants set has_played = true where id = $1', [
        player.participantId,
      ]),
    );
    const undo = await invoke<ErrorBody>(`game-nights/${tournament.spectatorCode}/check-in/undo`, {
      method: 'POST',
      playerToken: player.token,
      body: {},
    });
    expect(undo.status).toBe(409);
    expect(undo.body.error.code).toBe('ALREADY_PLAYED');
  });

  it('refuses check-in once the tournament is completed', async () => {
    const tournament = await createTournament();
    await checkInOrThrow(tournament.spectatorCode, uniqueName('Early'));
    const started = await invoke(`game-nights/${tournament.spectatorCode}/start`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: {},
    });
    expect(started.status).toBe(200);
    const completed = await invoke(`game-nights/${tournament.spectatorCode}/complete`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { confirmed: true },
    });
    expect(completed.status).toBe(200);
    const late = await checkIn(tournament.spectatorCode, { displayName: uniqueName('Late') });
    expect(late.status).toBe(409);
    expect((late.body as unknown as ErrorBody).error.code).toBe('NIGHT_COMPLETED');
  });

  it('limits check-ins to six per device per five minutes', async () => {
    const tournament = await createTournament();
    const deviceId = newDeviceId();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const result = await checkIn(
        tournament.spectatorCode,
        { displayName: uniqueName('Burst') },
        { deviceId },
      );
      statuses.push(result.status);
    }
    expect(statuses.slice(0, 6)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(statuses[6]).toBe(429);
    // Another device in the same tournament is unaffected.
    const other = await checkIn(tournament.spectatorCode, { displayName: uniqueName('Calm') });
    expect(other.status).toBe(201);
  });

  it('limits profile searches to thirty per device per five minutes', async () => {
    const tournament = await createTournament();
    const deviceId = newDeviceId();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 31; attempt += 1) {
      statuses.push((await search(tournament.spectatorCode, 'zz', deviceId)).status);
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(30);
    expect(statuses[30]).toBe(429);
  });
});
