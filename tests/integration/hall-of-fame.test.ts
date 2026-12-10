import { describe, expect, it } from 'vitest';
import {
  adjustScore,
  invoke,
  newDeviceId,
  tournamentWithPlayers,
  withDatabase,
  type CheckedInPlayer,
} from './helpers';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

interface Hall {
  entries: {
    gameNightId: string;
    participants: { profileId: string; displayName: string; score: number }[];
    winners: { profileId: string; displayName: string; score: number }[];
  }[];
  allTime: {
    profileId: string;
    displayName: string;
    wins: number;
    tournamentsAttended: number;
    pointsEarned: number;
    pointsPossible: number;
  }[];
  eventRecords: {
    typeKey: string;
    name: string;
    top: {
      profileId: string;
      eventsPlayed: number;
      pointsEarned: number;
      pointsPossible: number;
    }[];
  }[];
}

/** A finished practice event with the given results, written straight to the ledger. */
async function recordEvent(
  gameNightId: string,
  results: { player: CheckedInPlayer; points: number; possible: number; correction?: number }[],
) {
  return withDatabase(async (db) => {
    const event = await db.query<{ id: string }>(
      `insert into public.events
         (game_night_id, type_key, title, allow_late_join, status, state, results, started_at, finished_at)
       values ($1, 'practice', 'Recorded', false, 'finished', '{}', '{"players": {}}', now(), now())
       returning id`,
      [gameNightId],
    );
    const eventId = event.rows[0].id;
    for (const result of results) {
      await db.query(
        `insert into public.score_entries (game_night_id, participant_id, source, event_id, delta, possible)
         values ($1, $2, 'event', $3, $4, $5)`,
        [gameNightId, result.player.participantId, eventId, result.points, result.possible],
      );
      if (result.correction) {
        await db.query(
          `insert into public.score_entries (game_night_id, participant_id, source, event_id, delta, reason)
           values ($1, $2, 'correction', $3, $4, 'Marked wrongly')`,
          [gameNightId, result.player.participantId, eventId, result.correction],
        );
      }
    }
    return eventId;
  });
}

function complete(code: string, adminToken: string) {
  return invoke(`game-nights/${code}/complete`, {
    method: 'POST',
    adminToken,
    body: { ties: 'joint' },
  });
}

async function hall() {
  const response = await invoke<Hall>('leaderboard');
  expect(response.status).toBe(200);
  return response.body;
}

describe.skipIf(!functionsConfigured || !databaseConfigured)('Hall of Fame', () => {
  it('ranks by wins, then by share of possible points, and corrections leave possible alone', async () => {
    const night = await tournamentWithPlayers(4, 'Hall');
    const [alex, bea, cy, dee] = night.players;
    await recordEvent(night.gameNightId, [
      { player: alex, points: 8, possible: 10 },
      { player: bea, points: 8, possible: 10, correction: 2 },
      { player: cy, points: 2, possible: 10 },
    ]);
    // An admin adjustment counts toward points earned but nothing toward possible.
    await adjustScore(night.spectatorCode, night.adminToken, {
      participantId: cy.participantId,
      delta: 1,
      reason: 'Bonus',
    });
    await adjustScore(night.spectatorCode, night.adminToken, {
      participantId: dee.participantId,
      delta: 5,
      reason: 'Snacks',
    });
    expect((await complete(night.spectatorCode, night.adminToken)).status).toBe(200);

    const body = await hall();
    const entry = body.entries.find((row) => row.gameNightId === night.gameNightId);
    expect(entry?.winners.map((row) => row.profileId)).toEqual([bea.profileId]);
    expect(entry?.winners[0].score).toBe(10);

    const mine = [alex, bea, cy, dee].map((player) => player.profileId);
    const table = body.allTime.filter((row) => mine.includes(row.profileId));
    // Bea won; Alex (8 of 10) beats Cy (3 of 10); Dee has points but none possible.
    expect(table.map((row) => row.profileId)).toEqual([
      bea.profileId,
      alex.profileId,
      cy.profileId,
      dee.profileId,
    ]);
    expect(table[0]).toMatchObject({
      wins: 1,
      tournamentsAttended: 1,
      pointsEarned: 10,
      pointsPossible: 10,
    });
    expect(table[2]).toMatchObject({ wins: 0, pointsEarned: 3, pointsPossible: 10 });
    expect(table[3]).toMatchObject({ wins: 0, pointsEarned: 5, pointsPossible: 0 });

    // The API lists the top few per type, best share first.
    const practice = body.eventRecords.find((record) => record.typeKey === 'practice');
    expect(practice?.name).toBe('Practice round');
    expect(practice?.top.length).toBeLessThanOrEqual(5);
    const shares = (practice?.top ?? []).map((row) =>
      row.pointsPossible > 0 ? row.pointsEarned / row.pointsPossible : -1,
    );
    expect(shares).toEqual([...shares].sort((left, right) => right - left));

    // Event records count the correction toward earned but not possible, and leave out
    // admin adjustments and anyone who did not play the event type.
    const records = await withDatabase(async (db) => {
      const result = await db.query<{
        profile_id: string;
        events_played: number;
        points_earned: number;
        points_possible: number;
      }>(
        `select profile_id, events_played, points_earned, points_possible
         from public.hall_event_records where type_key = 'practice' and profile_id = any($1)`,
        [mine],
      );
      return new Map(result.rows.map((row) => [row.profile_id, row]));
    });
    expect(records.get(bea.profileId)).toMatchObject({
      events_played: 1,
      points_earned: 10,
      points_possible: 10,
    });
    expect(records.get(cy.profileId)).toMatchObject({ points_earned: 2, points_possible: 10 });
    expect(records.has(dee.profileId)).toBe(false);
  });

  it('counts legacy results toward wins and attendance only, and gives no winner when nobody scored', async () => {
    const legacy = await tournamentWithPlayers(2, 'Legacy');
    await withDatabase((db) =>
      db.query(
        `insert into public.score_entries (game_night_id, participant_id, source, delta)
         values ($1, $2, 'legacy', 50)`,
        [legacy.gameNightId, legacy.players[0].participantId],
      ),
    );
    expect((await complete(legacy.spectatorCode, legacy.adminToken)).status).toBe(200);

    const empty = await tournamentWithPlayers(2, 'Nobody');
    expect((await complete(empty.spectatorCode, empty.adminToken)).status).toBe(200);
    const emptySnapshot = await invoke<{ gameNight: { winners: unknown[] } }>(
      `game-nights/${empty.spectatorCode}`,
    );
    expect(emptySnapshot.body.gameNight.winners).toEqual([]);

    const body = await hall();
    const legacyEntry = body.entries.find((row) => row.gameNightId === legacy.gameNightId);
    expect(legacyEntry?.winners.map((row) => row.profileId)).toEqual([legacy.players[0].profileId]);
    expect(body.allTime.find((row) => row.profileId === legacy.players[0].profileId)).toMatchObject(
      { wins: 1, tournamentsAttended: 1, pointsEarned: 0, pointsPossible: 0 },
    );
    expect(body.entries.find((row) => row.gameNightId === empty.gameNightId)?.winners).toEqual([]);
    for (const player of empty.players) {
      expect(body.allTime.find((row) => row.profileId === player.profileId)).toMatchObject({
        wins: 0,
        tournamentsAttended: 1,
      });
    }
  });

  it('keeps an anonymised player in past results by their new name but not in the tables', async () => {
    const night = await tournamentWithPlayers(2, 'Gone');
    const [stay, gone] = night.players;
    await recordEvent(night.gameNightId, [
      { player: stay, points: 3, possible: 5 },
      { player: gone, points: 4, possible: 5 },
    ]);
    expect((await complete(night.spectatorCode, night.adminToken)).status).toBe(200);
    const anonymised = await invoke(`profiles/${gone.profileId}/anonymise`, {
      method: 'POST',
      deviceId: newDeviceId(),
      body: { organiserPin: integrationEnvironment.organiserPin },
    });
    expect(anonymised.status).toBe(200);

    const body = await hall();
    const entry = body.entries.find((row) => row.gameNightId === night.gameNightId);
    expect(entry?.participants.find((row) => row.profileId === gone.profileId)?.displayName).toBe(
      'Former player',
    );
    expect(body.allTime.some((row) => row.profileId === gone.profileId)).toBe(false);
    const goneRecords = await withDatabase((db) =>
      db.query('select 1 from public.hall_event_records where profile_id = $1', [gone.profileId]),
    );
    expect(goneRecords.rowCount).toBe(0);
    expect(body.allTime.some((row) => row.profileId === stay.profileId)).toBe(true);
  });
});
