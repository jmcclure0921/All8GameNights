import { describe, expect, it } from 'vitest';
import { checkInOrThrow, createTournament, invoke, newDeviceId, snapshot } from './helpers';
import { functionsConfigured, integrationEnvironment } from './setup';

type ErrorBody = { error: { code: string } };
type ProfileBody = { profile: { id: string; displayName: string; anonymised: boolean } };

function uniqueName(label: string) {
  return `${label} ${Math.random().toString(36).slice(2, 8)}`;
}

function profileAction(
  profileId: string,
  action: string,
  body: unknown,
  adminToken?: string,
  deviceId = newDeviceId(),
) {
  return invoke<ProfileBody & ErrorBody & { deleted?: boolean }>(
    `profiles/${profileId}/${action}`,
    { method: 'POST', adminToken, body, deviceId },
  );
}

function search(code: string, q: string) {
  return invoke<{ profiles: { id: string; displayName: string }[] }>(
    `game-nights/${code}/profiles?q=${encodeURIComponent(q)}`,
  );
}

describe.skipIf(!functionsConfigured)('profiles', () => {
  it('lets a tournament admin rename a profile, and the new name shows everywhere', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Tpyo'));
    const newName = uniqueName('Typo');

    const refused = await profileAction(player.profileId, 'rename', {
      code: tournament.spectatorCode,
      displayName: newName,
    });
    expect(refused.status).toBe(401);

    const renamed = await profileAction(
      player.profileId,
      'rename',
      { code: tournament.spectatorCode, displayName: `  ${newName}  ` },
      tournament.adminToken,
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.profile.displayName).toBe(newName);

    const view = await snapshot(tournament.spectatorCode);
    expect(
      view.body.gameNight.participants.find((row) => row.id === player.participantId)?.displayName,
    ).toBe(newName);

    const invalid = await profileAction(
      player.profileId,
      'rename',
      { code: tournament.spectatorCode, displayName: '   ' },
      tournament.adminToken,
    );
    expect(invalid.status).toBe(400);
  });

  it('deletes only a profile with no participation', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Kept'));
    const withHistory = await profileAction(
      player.profileId,
      'delete',
      { code: tournament.spectatorCode },
      tournament.adminToken,
    );
    expect(withHistory.status).toBe(409);
    expect(withHistory.body.error.code).toBe('PROFILE_HAS_HISTORY');

    // A player who checked in under a misspelt new name is switched to their real
    // profile (from an earlier tournament), which leaves the misspelt one unused.
    const earlier = await createTournament();
    const real = await checkInOrThrow(earlier.spectatorCode, uniqueName('Real'));
    const mistaken = await checkInOrThrow(tournament.spectatorCode, uniqueName('Raal'));
    const switched = await invoke(
      `game-nights/${tournament.spectatorCode}/participants/${mistaken.participantId}/profile`,
      { method: 'POST', adminToken: tournament.adminToken, body: { profileId: real.profileId } },
    );
    expect(switched.status).toBe(200);

    const deleted = await profileAction(
      mistaken.profileId,
      'delete',
      { code: tournament.spectatorCode },
      tournament.adminToken,
    );
    expect(deleted.status).toBe(200);
    expect(deleted.body.deleted).toBe(true);
    const again = await profileAction(
      mistaken.profileId,
      'delete',
      { code: tournament.spectatorCode },
      tournament.adminToken,
    );
    expect(again.status).toBe(404);
  });

  it('lets the organiser anonymise a profile with history, keeping its results', async () => {
    const tournament = await createTournament();
    const name = uniqueName('Private');
    const player = await checkInOrThrow(tournament.spectatorCode, name);

    const wrongPin = await profileAction(player.profileId, 'anonymise', { organiserPin: '000000' });
    expect(wrongPin.status).toBe(403);
    expect(wrongPin.body.error.code).toBe('ORGANISER_PIN_REQUIRED');

    const done = await profileAction(player.profileId, 'anonymise', {
      organiserPin: integrationEnvironment.organiserPin,
    });
    expect(done.status).toBe(200);
    expect(done.body.profile).toEqual({
      id: player.profileId,
      displayName: 'Former player',
      anonymised: true,
    });

    const found = await search(tournament.spectatorCode, name);
    expect(found.body.profiles.map((row) => row.id)).not.toContain(player.profileId);
    const view = await snapshot(tournament.spectatorCode);
    const row = view.body.gameNight.participants.find((item) => item.id === player.participantId);
    expect(row?.displayName).toBe('Former player');

    const renameAfter = await profileAction(
      player.profileId,
      'rename',
      { code: tournament.spectatorCode, displayName: name },
      tournament.adminToken,
    );
    expect(renameAfter.status).toBe(404);
  });
});
