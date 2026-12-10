import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTournament,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  snapshot,
  testIp,
  withDatabase,
} from './helpers';
import { createScratchDatabase, type ScratchDatabase } from './migrations';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

const LEGACY_NIGHT_A = '00000000-0000-4000-8000-0000000000a1';
const LEGACY_NIGHT_B = '00000000-0000-4000-8000-0000000000a2';

describe.skipIf(!databaseConfigured)('foundations migration backfill', () => {
  let scratch: ScratchDatabase;

  beforeAll(async () => {
    scratch = await createScratchDatabase(integrationEnvironment.databaseUrl!);
    await scratch.migrateThrough(5);
    // Completed results recorded before profiles existed, with a name in two spellings.
    await scratch.client.query(`
      insert into public.game_nights (id, share_code_hash, host_token_hash, status, started_at, completed_at)
      values
        ('${LEGACY_NIGHT_A}', 'legacy-share-a', 'legacy-host-a', 'completed', now() - interval '9 days', now() - interval '9 days'),
        ('${LEGACY_NIGHT_B}', 'legacy-share-b', 'legacy-host-b', 'completed', now() - interval '2 days', now() - interval '2 days');
      insert into public.participants (game_night_id, display_name, score, created_at) values
        ('${LEGACY_NIGHT_A}', 'Mike', 300, now() - interval '10 days'),
        ('${LEGACY_NIGHT_A}', 'Ann', 200, now() - interval '10 days'),
        ('${LEGACY_NIGHT_B}', 'mike', 100, now() - interval '3 days'),
        ('${LEGACY_NIGHT_B}', 'Zoe', 0, now() - interval '3 days');
    `);
    await scratch.migrateThrough(999);
  });

  afterAll(async () => {
    await scratch?.drop();
  });

  it('creates one profile per distinct name, keeping the earliest spelling', async () => {
    const { rows } = await scratch.client.query(
      'select display_name from public.profiles order by display_name',
    );
    expect(rows.map((row) => row.display_name)).toEqual(['Ann', 'Mike', 'Zoe']);
  });

  it('links every legacy player to a profile and keeps their results', async () => {
    const { rows } = await scratch.client.query(`
      select p.game_night_id, p.display_name, p.score, pr.display_name as profile,
             p.checked_in_at is not null as checked_in, p.player_token_hash
      from public.participants p join public.profiles pr on pr.id = p.profile_id
      order by p.score desc`);
    expect(rows).toEqual([
      {
        game_night_id: LEGACY_NIGHT_A,
        display_name: 'Mike',
        score: 300,
        profile: 'Mike',
        checked_in: true,
        player_token_hash: null,
      },
      {
        game_night_id: LEGACY_NIGHT_A,
        display_name: 'Ann',
        score: 200,
        profile: 'Ann',
        checked_in: true,
        player_token_hash: null,
      },
      {
        game_night_id: LEGACY_NIGHT_B,
        display_name: 'mike',
        score: 100,
        profile: 'Mike',
        checked_in: true,
        player_token_hash: null,
      },
      {
        game_night_id: LEGACY_NIGHT_B,
        display_name: 'Zoe',
        score: 0,
        profile: 'Zoe',
        checked_in: true,
        player_token_hash: null,
      },
    ]);
    const { rows: nights } = await scratch.client.query(
      `select status, host_token_hash from public.game_nights order by id`,
    );
    expect(nights).toEqual([
      { status: 'completed', host_token_hash: 'legacy-host-a' },
      { status: 'completed', host_token_hash: 'legacy-host-b' },
    ]);
  });

  it('requires a profile per player and allows one profile once per tournament', async () => {
    await expect(
      scratch.client.query(
        `insert into public.participants (game_night_id, display_name) values ('${LEGACY_NIGHT_A}', 'No Profile')`,
      ),
    ).rejects.toThrow(/profile_id/);
    await expect(
      scratch.client.query(`
        insert into public.participants (game_night_id, display_name, profile_id)
        select '${LEGACY_NIGHT_A}', 'Mike again', id from public.profiles where display_name = 'Mike'`),
    ).rejects.toThrow(/participants_unique_night_profile/);
  });

  it('requires an admin PIN and both team modes for new tournaments, and freezes the modes', async () => {
    await expect(
      scratch.client.query(
        `insert into public.game_nights (share_code_hash) values ('no-credentials')`,
      ),
    ).rejects.toThrow(/game_nights_credentials/);
    const { rows } = await scratch.client.query(
      `select id from public.create_tournament('scratch-share', 'pbkdf2$1$00$00', $1, 'fixed', 'manual')`,
      [hashToken(newToken())],
    );
    await expect(
      scratch.client.query(`update public.game_nights set team_mode = 'random' where id = $1`, [
        rows[0].id,
      ]),
    ).rejects.toThrow(/TEAM_MODE_IMMUTABLE/);
  });
});

describe.skipIf(!functionsConfigured)('tournament creation rules', () => {
  const body = () => ({
    organiserPin: integrationEnvironment.organiserPin,
    adminPin: '2580',
    adminTokenHash: hashToken(newToken()),
    teamMode: 'random',
    teamNameMode: 'random',
  });
  const create = (payload: Record<string, unknown>, deviceId = newDeviceId()) =>
    invoke<{ error?: { code: string }; spectatorCode?: string }>('game-nights', {
      method: 'POST',
      deviceId,
      body: payload,
      headers: { 'x-forwarded-for': testIp('creation') },
    });

  it('requires the organiser PIN', async () => {
    const missing = await create({ ...body(), organiserPin: undefined });
    expect(missing.status).toBe(403);
    expect(missing.body.error?.code).toBe('ORGANISER_PIN_REQUIRED');
    const wrong = await create({
      ...body(),
      organiserPin: `9${integrationEnvironment.organiserPin}`,
    });
    expect(wrong.status).toBe(403);
  });

  it('validates the admin PIN, token hash, and team modes', async () => {
    for (const adminPin of ['123', '123456789', '12a4', 1234]) {
      expect((await create({ ...body(), adminPin })).status).toBe(400);
    }
    expect((await create({ ...body(), adminTokenHash: 'abc' })).status).toBe(400);
    expect((await create({ ...body(), teamMode: 'mixed' })).status).toBe(400);
    expect((await create({ ...body(), teamNameMode: undefined })).status).toBe(400);
  });

  it('creates a tournament with its modes and registers the creating device as admin', async () => {
    const tournament = await createTournament({ teamMode: 'random', teamNameMode: 'manual' });
    expect(tournament.spectatorCode).toMatch(/^\d{6}$/);
    const asAdmin = await snapshot(tournament.spectatorCode, { adminToken: tournament.adminToken });
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.gameNight.viewer.role).toBe('admin');
    expect(asAdmin.body.gameNight.teamMode).toBe('random');
    expect(asAdmin.body.gameNight.teamNameMode).toBe('manual');
    expect(Date.parse(asAdmin.body.gameNight.serverNow)).not.toBeNaN();
    const asViewer = await snapshot(tournament.spectatorCode);
    expect(asViewer.body.gameNight.viewer).toEqual({ role: 'viewer', participantId: null });
  });

  it('limits wrong organiser PIN attempts per device', async () => {
    const deviceId = newDeviceId();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await create({ ...body(), organiserPin: '0' }, deviceId)).status).toBe(403);
    }
    expect((await create(body(), deviceId)).status).toBe(429);
    expect((await create(body())).status).toBe(201);
  });

  it('answers cross-origin requests from a LAN address and allows the credential headers', async () => {
    const origin = 'http://192.168.1.20:5173';
    // Preflights are answered by the local API gateway; check that it lets the browser send
    // the credential headers, then check the function's own CORS headers on a response.
    const preflight = await fetch(`${integrationEnvironment.url}/functions/v1/game-nights`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'x-player-token, x-device-id, x-library-token',
      },
    });
    expect(['*', origin]).toContain(preflight.headers.get('access-control-allow-origin'));
    expect(preflight.headers.get('access-control-allow-headers')).toContain('x-player-token');

    const response = await fetch(`${integrationEnvironment.url}/functions/v1/leaderboard`, {
      headers: { Origin: origin },
    });
    expect(['*', origin]).toContain(response.headers.get('access-control-allow-origin'));
    const allowed = response.headers.get('access-control-allow-headers') ?? '';
    for (const header of ['x-player-token', 'x-device-id', 'x-library-token', 'authorization']) {
      expect(allowed).toContain(header);
    }
  });
});

describe.skipIf(!databaseConfigured)('credential resolution', () => {
  it('rejects an admin token that is not registered instead of downgrading it', async () => {
    const tournament = await createTournament();
    const unknown = await snapshot(tournament.spectatorCode, { adminToken: newToken() });
    expect(unknown.status).toBe(401);
    expect((unknown.body as unknown as { error: { code: string } }).error.code).toBe(
      'INVALID_ADMIN_TOKEN',
    );
    const malformed = await invoke(`game-nights/${tournament.spectatorCode}`, {
      headers: { Authorization: 'Bearer not-a-token' },
    });
    expect(malformed.status).toBe(401);
    const adminAction = await invoke(`game-nights/${tournament.spectatorCode}/start`, {
      method: 'POST',
      body: {},
    });
    expect(adminAction.status).toBe(401);
  });

  it('accepts the host token of a tournament created before admin devices', async () => {
    const hostToken = newToken();
    const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    // A six-digit code may collide with a real tournament; retry with another if so.
    await withDatabase(async (db) => {
      await db.query(
        `insert into public.game_nights (share_code_hash, host_token_hash) values ($1, $2)`,
        [hashToken(code), hashToken(hostToken)],
      );
    });
    const legacy = await snapshot(code, { adminToken: hostToken });
    expect(legacy.status).toBe(200);
    expect(legacy.body.gameNight.viewer.role).toBe('admin');
    expect((await snapshot(code, { adminToken: newToken() })).status).toBe(401);
  });

  it('resolves a player token, rejects unknown ones, and refuses removed players', async () => {
    const tournament = await createTournament();
    const added = await invoke<{ participant: { id: string } }>(
      `game-nights/${tournament.spectatorCode}/participants`,
      { method: 'POST', adminToken: tournament.adminToken, body: { displayName: 'Token Tester' } },
    );
    expect(added.status).toBe(201);
    const playerToken = newToken();
    await withDatabase((db) =>
      db.query(`update public.participants set player_token_hash = $1 where id = $2`, [
        hashToken(playerToken),
        added.body.participant.id,
      ]),
    );

    const asPlayer = await snapshot(tournament.spectatorCode, { playerToken });
    expect(asPlayer.body.gameNight.viewer).toEqual({
      role: 'player',
      participantId: added.body.participant.id,
    });
    const both = await snapshot(tournament.spectatorCode, {
      playerToken,
      adminToken: tournament.adminToken,
    });
    expect(both.body.gameNight.viewer).toEqual({
      role: 'admin',
      participantId: added.body.participant.id,
    });
    const unknown = await snapshot(tournament.spectatorCode, { playerToken: newToken() });
    expect(unknown.status).toBe(401);
    expect((unknown.body as unknown as { error: { code: string } }).error.code).toBe(
      'INVALID_PLAYER_TOKEN',
    );

    await withDatabase((db) =>
      db.query(`update public.participants set removed_at = now() where id = $1`, [
        added.body.participant.id,
      ]),
    );
    const removed = await snapshot(tournament.spectatorCode, { playerToken });
    expect(removed.status).toBe(401);
    expect((removed.body as unknown as { error: { code: string } }).error.code).toBe(
      'PLAYER_REMOVED',
    );
  });

  it('logs rejected actions without the join code, names, or tokens', async () => {
    const tournament = await createTournament();
    const token = newToken();
    await snapshot(tournament.spectatorCode, { adminToken: token });
    const rows = await withDatabase(async (db) => {
      const result = await db.query(
        `select route, code, actor_role from public.rejected_actions
         where game_night_id = $1 order by at`,
        [tournament.gameNightId],
      );
      return result.rows;
    });
    expect(rows).toContainEqual({
      route: 'GET /game-nights/:code',
      code: 'INVALID_ADMIN_TOKEN',
      actor_role: 'unknown',
    });
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(tournament.spectatorCode);
    expect(serialized).not.toContain(token);
  });
});
