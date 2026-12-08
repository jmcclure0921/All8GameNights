import { describe, expect, it } from 'vitest';
import {
  invoke,
  newDeviceId,
  scores,
  snapshot,
  testIp,
  tournamentWithPlayers,
  withDatabase,
  type CheckedInPlayer,
} from './helpers';
import { databaseConfigured, functionsConfigured } from './setup';

type ErrorBody = { error?: { code: string; message: string } };

/**
 * A finished team event with its results in the ledger: two teams of the given players,
 * each player scoring `points` out of 10.
 */
async function finishedTeamEvent(
  gameNightId: string,
  teams: { players: CheckedInPlayer[]; points: number }[],
) {
  return withDatabase(async (db) => {
    const set = await db.query<{ id: string }>(
      `insert into public.team_sets (game_night_id, stage) values ($1, 'ready') returning id`,
      [gameNightId],
    );
    const teamIds: string[] = [];
    for (const [position] of teams.entries()) {
      const team = await db.query<{ id: string }>(
        `insert into public.set_teams (team_set_id, game_night_id, position, name)
         values ($1, $2, $3, $4) returning id`,
        [
          set.rows[0].id,
          gameNightId,
          position,
          `Team ${position + 1} ${set.rows[0].id.slice(0, 6)}`,
        ],
      );
      teamIds.push(team.rows[0].id);
    }
    const event = await db.query<{ id: string }>(
      `insert into public.events
         (game_night_id, type_key, title, allow_late_join, status, state, results,
          team_set_id, started_at, finished_at)
       values ($1, 'practice-team', 'Teams', false, 'finished', '{}', $2, $3, now(), now())
       returning id`,
      [
        gameNightId,
        JSON.stringify({
          players: {},
          teams: Object.fromEntries(teams.map((team, index) => [teamIds[index], team.points])),
        }),
        set.rows[0].id,
      ],
    );
    const eventId = event.rows[0].id;
    for (const [index, team] of teams.entries()) {
      for (const player of team.players) {
        await db.query(
          `insert into public.event_players (event_id, game_night_id, participant_id, team_id)
           values ($1, $2, $3, $4)`,
          [eventId, gameNightId, player.participantId, teamIds[index]],
        );
        await db.query(
          `insert into public.score_entries (game_night_id, participant_id, source, event_id, delta, possible)
           values ($1, $2, 'event', $3, $4, 10)`,
          [gameNightId, player.participantId, eventId, team.points],
        );
      }
    }
    return { eventId, teamIds };
  });
}

function correct(code: string, adminToken: string | undefined, eventId: string, body: unknown) {
  return invoke<ErrorBody & { corrected?: number }>(
    `game-nights/${code}/events/${eventId}/corrections`,
    { method: 'POST', adminToken, body },
  );
}

function housekeeping(
  code: string,
  adminToken: string,
  action: 'reopen' | 'delete',
  adminPin: string,
  deviceId = newDeviceId(),
) {
  return invoke<ErrorBody>(`game-nights/${code}/${action}`, {
    method: 'POST',
    adminToken,
    deviceId,
    body: { adminPin },
  });
}

describe.skipIf(!functionsConfigured || !databaseConfigured)('fixing mistakes', () => {
  it('corrects a player or a whole team without touching points possible or the team result', async () => {
    const night = await tournamentWithPlayers(4, 'Fix');
    const [alex, bea, cy, dee] = night.players;
    const code = night.spectatorCode;
    const { eventId, teamIds } = await finishedTeamEvent(night.gameNightId, [
      { players: [alex, bea], points: 6 },
      { players: [cy, dee], points: 4 },
    ]);

    // One player, with a reason.
    const single = await correct(code, night.adminToken, eventId, {
      participantId: cy.participantId,
      delta: 2,
      reason: 'Marked wrongly',
    });
    expect(single.status).toBe(201);
    expect(single.body.corrected).toBe(1);

    // A whole team: each member who played gets the delta.
    const team = await correct(code, night.adminToken, eventId, {
      teamId: teamIds[0],
      delta: -1,
    });
    expect(team.status).toBe(201);
    expect(team.body.corrected).toBe(2);

    const totals = new Map(
      (await snapshot(code)).body.gameNight.participants.map((person) => [person.id, person.score]),
    );
    expect(totals.get(alex.participantId)).toBe(5);
    expect(totals.get(bea.participantId)).toBe(5);
    expect(totals.get(cy.participantId)).toBe(6);
    expect(totals.get(dee.participantId)).toBe(4);

    const entries = (await scores(code)).body.entries.filter((entry) => entry.eventId === eventId);
    const corrections = entries.filter((entry) => entry.source === 'correction');
    expect(corrections).toHaveLength(3);
    expect(corrections.every((entry) => entry.possible === null)).toBe(true);
    expect(corrections.find((entry) => entry.participantId === cy.participantId)?.reason).toBe(
      'Marked wrongly',
    );
    const stored = await withDatabase((db) =>
      db.query<{ results: { teams: Record<string, number> } }>(
        'select results from public.events where id = $1',
        [eventId],
      ),
    );
    expect(stored.rows[0].results.teams[teamIds[0]]).toBe(6);

    // Refusals: players only, a player not in the event, zero, both or neither target.
    const outsider = await correct(code, night.adminToken, eventId, {
      participantId: crypto.randomUUID(),
      delta: 1,
    });
    expect(outsider.status).toBe(409);
    expect(outsider.body.error?.code).toBe('NOT_IN_EVENT');
    expect(
      (await correct(code, undefined, eventId, { participantId: alex.participantId, delta: 1 }))
        .status,
    ).toBe(401);
    for (const body of [
      { participantId: alex.participantId, delta: 0 },
      { participantId: alex.participantId, teamId: teamIds[0], delta: 1 },
      { delta: 1 },
      { participantId: alex.participantId, delta: 1, reason: 'x'.repeat(121) },
    ]) {
      expect((await correct(code, night.adminToken, eventId, body)).status).toBe(400);
    }
  });

  it('reopens a completed tournament with the PIN, then allows corrections again', async () => {
    const night = await tournamentWithPlayers(2, 'Reopen', { adminPin: '24680' });
    const [alex] = night.players;
    const code = night.spectatorCode;
    const { eventId } = await finishedTeamEvent(night.gameNightId, [
      { players: [alex], points: 3 },
      { players: [night.players[1]], points: 1 },
    ]);
    const completed = await invoke(`game-nights/${code}/complete`, {
      method: 'POST',
      adminToken: night.adminToken,
      body: { ties: 'joint' },
    });
    expect(completed.status).toBe(200);

    const whileCompleted = await correct(code, night.adminToken, eventId, {
      participantId: alex.participantId,
      delta: 1,
    });
    expect(whileCompleted.status).toBe(409);
    expect(whileCompleted.body.error?.code).toBe('NIGHT_COMPLETED');

    const wrong = await housekeeping(code, night.adminToken, 'reopen', '11111');
    expect(wrong.status).toBe(403);
    expect(wrong.body.error?.code).toBe('WRONG_PIN');
    expect((await snapshot(code)).body.gameNight.status).toBe('completed');

    const reopened = await housekeeping(code, night.adminToken, 'reopen', '24680');
    expect(reopened.status).toBe(200);
    expect((await snapshot(code)).body.gameNight.status).toBe('active');
    const hall = await invoke<{ entries: { gameNightId: string }[] }>('leaderboard');
    expect(hall.body.entries.some((entry) => entry.gameNightId === night.gameNightId)).toBe(false);

    expect(
      (
        await correct(code, night.adminToken, eventId, {
          participantId: alex.participantId,
          delta: 1,
        })
      ).status,
    ).toBe(201);
    const again = await housekeeping(code, night.adminToken, 'reopen', '24680');
    expect(again.status).toBe(409);
  });

  it('deletes a tournament and everything it owns, keeping profiles', async () => {
    const night = await tournamentWithPlayers(2, 'Delete', { adminPin: '13579' });
    const code = night.spectatorCode;
    await finishedTeamEvent(night.gameNightId, [
      { players: [night.players[0]], points: 2 },
      { players: [night.players[1]], points: 0 },
    ]);
    expect((await housekeeping(code, night.adminToken, 'delete', '97531')).status).toBe(403);
    expect((await snapshot(code)).status).toBe(200);

    const deleted = await housekeeping(code, night.adminToken, 'delete', '13579');
    expect(deleted.status).toBe(200);
    // A fresh address, so the per-address throttle on unknown codes does not answer first.
    expect(
      (await snapshot(code, { headers: { 'x-forwarded-for': testIp('deleted') } })).status,
    ).toBe(404);

    const left = await withDatabase(async (db) => {
      const counts: Record<string, number> = {};
      for (const table of [
        'participants',
        'events',
        'event_players',
        'score_entries',
        'team_sets',
        'set_teams',
        'admin_devices',
      ]) {
        const result = await db.query<{ count: string }>(
          `select count(*) from public.${table} where game_night_id = $1`,
          [night.gameNightId],
        );
        counts[table] = Number(result.rows[0].count);
      }
      const profiles = await db.query<{ count: string }>(
        'select count(*) from public.profiles where id = any($1)',
        [night.players.map((player) => player.profileId)],
      );
      counts.profiles = Number(profiles.rows[0].count);
      return counts;
    });
    expect(left).toEqual({
      participants: 0,
      events: 0,
      event_players: 0,
      score_entries: 0,
      team_sets: 0,
      set_teams: 0,
      admin_devices: 0,
      profiles: 2,
    });
  });

  it('records no winner for a completed tournament in which nobody scored', async () => {
    const night = await tournamentWithPlayers(2, 'Zero');
    const completed = await invoke<{ gameNight: { winners: unknown[] } }>(
      `game-nights/${night.spectatorCode}/complete`,
      { method: 'POST', adminToken: night.adminToken, body: { ties: 'joint' } },
    );
    expect(completed.status).toBe(200);
    expect(completed.body.gameNight.winners).toEqual([]);
  });
});
