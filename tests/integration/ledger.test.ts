import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adjustScore,
  checkInOrThrow,
  createTournament,
  invoke,
  newDeviceId,
  scores,
  snapshot,
  withDatabase,
  type TestTournament,
} from './helpers';
import { createScratchDatabase, type ScratchDatabase } from './migrations';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

type ErrorBody = { error: { code: string } };

function uniqueName(label: string) {
  return `${label} ${Math.random().toString(36).slice(2, 8)}`;
}

async function activeTournamentWithPlayers(count: number) {
  const tournament = await createTournament();
  const players = [];
  for (let index = 0; index < count; index += 1) {
    players.push(await checkInOrThrow(tournament.spectatorCode, uniqueName(`Ledger ${index}`)));
  }
  const started = await invoke(`game-nights/${tournament.spectatorCode}/start`, {
    method: 'POST',
    adminToken: tournament.adminToken,
    body: {},
  });
  expect(started.status).toBe(200);
  return { tournament, players };
}

async function totals(tournament: TestTournament) {
  const view = await snapshot(tournament.spectatorCode);
  return new Map(view.body.gameNight.participants.map((row) => [row.id, row.score]));
}

describe.skipIf(!functionsConfigured)('score ledger', () => {
  it('keeps every total equal to the sum of its entries, each showing its origin', async () => {
    const { tournament, players } = await activeTournamentWithPlayers(2);
    const [first, second] = players;
    const steps: Array<[string, number, string]> = [
      [first.participantId, 300, 'Won the warm-up'],
      [second.participantId, 150, 'Best costume'],
      [first.participantId, -50, 'Penalty'],
      [second.participantId, 10000, 'Upper bound'],
      [second.participantId, -10000, 'Lower bound'],
    ];
    for (const [participantId, delta, reason] of steps) {
      const result = await adjustScore(tournament.spectatorCode, tournament.adminToken, {
        participantId,
        delta,
        reason,
      });
      expect(result.status).toBe(201);
      expect(result.body.entry).toMatchObject({ participantId, delta, reason, source: 'admin' });
    }

    const ledger = await scores(tournament.spectatorCode);
    expect(ledger.status).toBe(200);
    expect(ledger.body.entries).toHaveLength(steps.length);
    for (const entry of ledger.body.entries) {
      expect(entry).toMatchObject({ source: 'admin', eventId: null, possible: null });
    }
    const sums = new Map<string, number>();
    for (const entry of ledger.body.entries) {
      sums.set(entry.participantId, (sums.get(entry.participantId) ?? 0) + entry.delta);
    }
    const current = await totals(tournament);
    expect(current.get(first.participantId)).toBe(250);
    expect(current.get(second.participantId)).toBe(150);
    for (const [participantId, sum] of sums) expect(current.get(participantId)).toBe(sum);

    // Spectators and players can read the breakdown too.
    const asPlayer = await scores(tournament.spectatorCode);
    expect(asPlayer.body.entries.map((entry) => entry.id)).toEqual(
      ledger.body.entries.map((entry) => entry.id),
    );
  });

  it('applies a retried adjustment only once', async () => {
    const { tournament, players } = await activeTournamentWithPlayers(1);
    const body = {
      participantId: players[0].participantId,
      delta: 75,
      reason: 'Retry check',
      idempotencyKey: newDeviceId(),
    };
    const first = await adjustScore(tournament.spectatorCode, tournament.adminToken, body);
    const again = await adjustScore(tournament.spectatorCode, tournament.adminToken, body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body.entry.id).toBe(first.body.entry.id);
    expect((await scores(tournament.spectatorCode)).body.entries).toHaveLength(1);
    expect((await totals(tournament)).get(players[0].participantId)).toBe(75);
  });

  it('rejects adjustments outside the bounds or without a reason', async () => {
    const { tournament, players } = await activeTournamentWithPlayers(1);
    const participantId = players[0].participantId;
    const invalid: Array<Record<string, unknown>> = [
      { delta: 0, reason: 'Zero' },
      { delta: 10001, reason: 'Too much' },
      { delta: -10001, reason: 'Too little' },
      { delta: 1.5, reason: 'Fraction' },
      { delta: '5', reason: 'Text' },
      { delta: 5, reason: '' },
      { delta: 5, reason: '   ' },
      { delta: 5, reason: 'x'.repeat(121) },
      { delta: 5 },
    ];
    for (const body of invalid) {
      const result = await invoke<ErrorBody>(
        `game-nights/${tournament.spectatorCode}/scores/adjustments`,
        {
          method: 'POST',
          adminToken: tournament.adminToken,
          body: { participantId, idempotencyKey: newDeviceId(), ...body },
        },
      );
      expect(result.status, JSON.stringify(body)).toBe(400);
      expect(result.body.error.code).toBe('VALIDATION_ERROR');
    }
    const unknownPlayer = await adjustScore(tournament.spectatorCode, tournament.adminToken, {
      participantId: '00000000-0000-4000-8000-000000000000',
      delta: 5,
      reason: 'Nobody',
    });
    expect(unknownPlayer.status).toBe(404);
    expect((await scores(tournament.spectatorCode)).body.entries).toHaveLength(0);
  });

  it('refuses score changes from players and spectators, and the old open endpoint is gone', async () => {
    const { tournament, players } = await activeTournamentWithPlayers(1);
    const path = `game-nights/${tournament.spectatorCode}/scores/adjustments`;
    const body = {
      participantId: players[0].participantId,
      delta: 100,
      reason: 'Self-awarded',
      idempotencyKey: newDeviceId(),
    };
    const asSpectator = await invoke<ErrorBody>(path, { method: 'POST', body });
    expect(asSpectator.status).toBe(401);
    const asPlayer = await invoke<ErrorBody>(path, {
      method: 'POST',
      playerToken: players[0].token,
      body,
    });
    expect(asPlayer.status).toBe(401);

    const oldEndpoint = await invoke<ErrorBody>(
      `game-nights/${tournament.spectatorCode}/participants/${players[0].participantId}/score`,
      { method: 'POST', body: { delta: 100, idempotencyKey: newDeviceId() } },
    );
    expect(oldEndpoint.status).toBe(404);
    expect((await totals(tournament)).get(players[0].participantId)).toBe(0);
  });

  it('accepts adjustments only while the tournament is active', async () => {
    const tournament = await createTournament();
    const player = await checkInOrThrow(tournament.spectatorCode, uniqueName('Early'));
    const beforeStart = await adjustScore(tournament.spectatorCode, tournament.adminToken, {
      participantId: player.participantId,
      delta: 5,
      reason: 'Too soon',
    });
    expect(beforeStart.status).toBe(409);
    expect((beforeStart.body as unknown as ErrorBody).error.code).toBe('NIGHT_NOT_ACTIVE');

    await invoke(`game-nights/${tournament.spectatorCode}/start`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: {},
    });
    const during = await adjustScore(tournament.spectatorCode, tournament.adminToken, {
      participantId: player.participantId,
      delta: 5,
      reason: 'On time',
    });
    expect(during.status).toBe(201);
    const completed = await invoke(`game-nights/${tournament.spectatorCode}/complete`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { confirmed: true },
    });
    expect(completed.status).toBe(200);
    const afterwards = await adjustScore(tournament.spectatorCode, tournament.adminToken, {
      participantId: player.participantId,
      delta: 5,
      reason: 'Too late',
    });
    expect(afterwards.status).toBe(409);
    expect((afterwards.body as unknown as ErrorBody).error.code).toBe('NIGHT_COMPLETED');
    expect((await totals(tournament)).get(player.participantId)).toBe(5);
  });

  it('refuses "Not me" once points are recorded, even if they cancel out', async () => {
    const { tournament, players } = await activeTournamentWithPlayers(1);
    for (const delta of [20, -20]) {
      await adjustScore(tournament.spectatorCode, tournament.adminToken, {
        participantId: players[0].participantId,
        delta,
        reason: 'Back and forth',
      });
    }
    const undo = await invoke<ErrorBody>(`game-nights/${tournament.spectatorCode}/check-in/undo`, {
      method: 'POST',
      playerToken: players[0].token,
      body: {},
    });
    expect(undo.status).toBe(409);
    expect(undo.body.error.code).toBe('ALREADY_PLAYED');
  });

  it.skipIf(!databaseConfigured)(
    'enforces the ledger in the database: totals, append-only entries, completed tournaments',
    async () => {
      const { tournament, players } = await activeTournamentWithPlayers(1);
      const participantId = players[0].participantId;
      await adjustScore(tournament.spectatorCode, tournament.adminToken, {
        participantId,
        delta: 40,
        reason: 'Seed',
      });
      await withDatabase(async (client) => {
        await expect(
          client.query('update public.participants set score = 999 where id = $1', [participantId]),
        ).rejects.toThrow(/SCORE_LEDGER_ONLY/);
        await expect(
          client.query('update public.score_entries set delta = 999 where participant_id = $1', [
            participantId,
          ]),
        ).rejects.toThrow(/SCORE_ENTRIES_APPEND_ONLY/);
        await expect(
          client.query('delete from public.score_entries where participant_id = $1', [
            participantId,
          ]),
        ).rejects.toThrow(/SCORE_ENTRIES_APPEND_ONLY/);
        await expect(
          client.query(
            `insert into public.score_entries (game_night_id, participant_id, source, delta, reason)
             values ($1, $2, 'admin', 0, 'zero')`,
            [tournament.gameNightId, participantId],
          ),
        ).rejects.toThrow(/score_entries_non_zero/);
        await expect(
          client.query(
            `insert into public.score_entries (game_night_id, participant_id, source, delta)
             values ($1, $2, 'event', 5)`,
            [tournament.gameNightId, participantId],
          ),
        ).rejects.toThrow(/score_entries_event_link/);
      });

      await invoke(`game-nights/${tournament.spectatorCode}/complete`, {
        method: 'POST',
        adminToken: tournament.adminToken,
        body: { confirmed: true },
      });
      await withDatabase(async (client) => {
        await expect(
          client.query(
            `insert into public.score_entries (game_night_id, participant_id, source, delta, reason)
             values ($1, $2, 'admin', 5, 'After the end')`,
            [tournament.gameNightId, participantId],
          ),
        ).rejects.toThrow(/NIGHT_COMPLETED/);
      });
      expect((await totals(tournament)).get(participantId)).toBe(40);
    },
  );
});

const LEGACY_DONE = '00000000-0000-4000-8000-0000000000b1';
const LEGACY_LIVE = '00000000-0000-4000-8000-0000000000b2';

describe.skipIf(!databaseConfigured)('ledger migration backfill', () => {
  let scratch: ScratchDatabase;

  beforeAll(async () => {
    scratch = await createScratchDatabase(integrationEnvironment.databaseUrl!);
    await scratch.migrateThrough(7);
    await scratch.client.query(`
      insert into public.game_nights (id, share_code_hash, host_token_hash, status, started_at, completed_at)
      values
        ('${LEGACY_DONE}', 'ledger-share-a', 'ledger-host-a', 'completed', now() - interval '5 days', now() - interval '5 days'),
        ('${LEGACY_LIVE}', 'ledger-share-b', 'ledger-host-b', 'active', now() - interval '1 hour', null);
      insert into public.profiles (id, display_name) values
        ('00000000-0000-4000-8000-0000000000c1', 'Ada'),
        ('00000000-0000-4000-8000-0000000000c2', 'Bo'),
        ('00000000-0000-4000-8000-0000000000c3', 'Cy');
      insert into public.participants (game_night_id, profile_id, display_name, score) values
        ('${LEGACY_DONE}', '00000000-0000-4000-8000-0000000000c1', 'Ada', 700),
        ('${LEGACY_DONE}', '00000000-0000-4000-8000-0000000000c2', 'Bo', -100),
        ('${LEGACY_DONE}', '00000000-0000-4000-8000-0000000000c3', 'Cy', 0),
        ('${LEGACY_LIVE}', '00000000-0000-4000-8000-0000000000c1', 'Ada', 250);
    `);
    await scratch.migrateThrough(8);
  });

  afterAll(async () => {
    await scratch?.drop();
  });

  it('records one legacy entry per non-zero total, so every total equals its entries', async () => {
    const { rows } = await scratch.client.query(`
      select p.display_name, p.game_night_id, p.score,
             coalesce(sum(e.delta), 0)::int as ledger_total,
             count(e.id)::int as entries,
             bool_and(e.source = 'legacy') as all_legacy
      from public.participants p
      left join public.score_entries e on e.participant_id = p.id
      group by p.id
      order by p.game_night_id, p.score desc`);
    expect(rows).toEqual([
      expect.objectContaining({ display_name: 'Ada', score: 700, ledger_total: 700, entries: 1 }),
      expect.objectContaining({ display_name: 'Cy', score: 0, ledger_total: 0, entries: 0 }),
      expect.objectContaining({ display_name: 'Bo', score: -100, ledger_total: -100, entries: 1 }),
      expect.objectContaining({ display_name: 'Ada', score: 250, ledger_total: 250, entries: 1 }),
    ]);
    for (const row of rows.filter((item) => item.entries > 0)) expect(row.all_legacy).toBe(true);
  });

  it('keeps completed results and counts new entries once after the backfill', async () => {
    const { rows: done } = await scratch.client.query(
      `select score from public.participants where game_night_id = $1 order by score desc`,
      [LEGACY_DONE],
    );
    expect(done.map((row) => row.score)).toEqual([700, 0, -100]);

    const { rows: live } = await scratch.client.query(
      `select id from public.participants where game_night_id = $1`,
      [LEGACY_LIVE],
    );
    await scratch.client.query(
      `insert into public.score_entries (game_night_id, participant_id, source, delta, reason)
       values ($1, $2, 'admin', 50, 'After the upgrade')`,
      [LEGACY_LIVE, live[0].id],
    );
    const { rows: after } = await scratch.client.query(
      `select score from public.participants where id = $1`,
      [live[0].id],
    );
    expect(after[0].score).toBe(300);
  });
});
