import { describe, expect, it } from 'vitest';
import {
  checkInOrThrow,
  createEvent,
  eventRoute,
  invoke,
  snapshot,
  tickEvent,
  tournamentWithPlayers,
  withDatabase,
  type CheckedInPlayer,
  type TestTournament,
} from './helpers';
import { databaseConfigured, functionsConfigured } from './setup';

type Credentials = { adminToken: string } | { playerToken: string };

function admin(tournament: { adminToken: string }) {
  return { adminToken: tournament.adminToken };
}

function asPlayer(player: CheckedInPlayer) {
  return { playerToken: player.token };
}

async function eventFromSnapshot(code: string, eventId: string, credentials: Credentials) {
  const result = await snapshot(code, credentials);
  const event = result.body.gameNight.events.find((entry) => entry.id === eventId);
  if (!event) throw new Error('The event is missing from the snapshot.');
  return { event, gameNight: result.body.gameNight };
}

async function createTeamEvent(
  tournament: TestTournament,
  options: { allowLateJoin?: boolean; title?: string } = {},
) {
  const created = await createEvent(tournament.spectatorCode, tournament.adminToken, {
    typeKey: 'practice-team',
    title: options.title ?? 'Team round',
    allowLateJoin: options.allowLateJoin,
    config: { questions: [{ prompt: 'Two plus two?', answer: '4' }], secondsPerQuestion: 60 },
  });
  if (created.status !== 201) throw new Error(`Could not create the event: ${created.status}`);
  return created.body.event.id;
}

function teamRoute(
  code: string,
  teamId: string,
  route: string,
  player: CheckedInPlayer,
  body: unknown,
) {
  return invoke<Record<string, unknown> & { error?: { code: string } }>(
    `game-nights/${code}/teams/${teamId}/${route}`,
    { method: 'POST', playerToken: player.token, body },
  );
}

/** Starts, confirms and (for manual names) closes the vote, then begins the event. */
async function formAndBegin(
  tournament: TestTournament,
  eventId: string,
  assignments: Record<string, number>,
  teamCount: number,
) {
  const code = tournament.spectatorCode;
  const started = await eventRoute(code, eventId, 'start', admin(tournament), {
    teamCount,
    placement: 'assigned',
    assignments,
  });
  expect(started.status).toBe(200);
  expect(started.body).toMatchObject({ status: 'forming' });
  const confirmed = await eventRoute<{ stage: string }>(
    code,
    eventId,
    'teams/confirm',
    admin(tournament),
  );
  expect(confirmed.status).toBe(200);
  if (confirmed.body.stage === 'naming') {
    expect((await eventRoute(code, eventId, 'naming/close', admin(tournament))).status).toBe(200);
  }
  const begun = await eventRoute(code, eventId, 'begin', admin(tournament));
  expect(begun.status).toBe(200);
  expect(begun.body).toMatchObject({ status: 'active' });
}

async function finish(tournament: TestTournament, eventId: string) {
  const closed = await eventRoute(tournament.spectatorCode, eventId, 'actions', admin(tournament), {
    type: 'close',
    payload: {},
    idempotencyKey: crypto.randomUUID(),
  });
  expect(closed.status).toBe(200);
  const finished = await eventRoute(
    tournament.spectatorCode,
    eventId,
    'finish',
    admin(tournament),
    {
      confirm: true,
    },
  );
  expect(finished.body).toMatchObject({ status: 'finished' });
}

describe.skipIf(!functionsConfigured)('teams and naming', () => {
  it('forms teams in a private draft, runs the name vote and begins the event', async () => {
    const tournament = await tournamentWithPlayers(4, 'Teamer', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const [p1, p2, p3, p4] = tournament.players;
    const eventId = await createTeamEvent(tournament);

    // A team event needs the number of teams and how to place players.
    const noBody = await eventRoute(code, eventId, 'start', admin(tournament));
    expect(noBody.status).toBe(400);
    const started = await eventRoute(code, eventId, 'start', admin(tournament), {
      teamCount: 2,
      placement: 'assigned',
      assignments: {
        [p1.participantId]: 0,
        [p2.participantId]: 0,
        [p3.participantId]: 1,
        [p4.participantId]: 1,
      },
    });
    expect(started.status).toBe(200);
    expect(started.body).toMatchObject({ status: 'forming' });

    // The host sees the draft; players see that teams are being formed, not the draft.
    const hostView = (await eventFromSnapshot(code, eventId, admin(tournament))).event;
    expect(hostView.status).toBe('forming');
    expect(hostView.teamSet?.stage).toBe('draft');
    const [teamA, teamB] = hostView.teamSet!.teams;
    expect(teamA.memberIds.sort()).toEqual([p1.participantId, p2.participantId].sort());
    expect(teamB.memberIds.sort()).toEqual([p3.participantId, p4.participantId].sort());
    const playerView = (await eventFromSnapshot(code, eventId, asPlayer(p1))).event;
    expect(playerView.teamSet?.stage).toBe('draft');
    expect(playerView.teamSet?.teams).toEqual([]);
    expect(playerView.teamSet?.myTeam).toBeUndefined();

    // Moving in the draft is for the host only.
    const byPlayer = await eventRoute(code, eventId, 'teams/move', asPlayer(p1), {
      participantId: p2.participantId,
      teamId: teamB.id,
    });
    expect(byPlayer.status).toBe(403);
    const moved = await eventRoute(code, eventId, 'teams/move', admin(tournament), {
      participantId: p2.participantId,
      teamId: teamB.id,
    });
    expect(moved.status).toBe(200);
    let draft = (await eventFromSnapshot(code, eventId, admin(tournament))).event.teamSet!;
    expect(draft.teams[1].memberIds).toContain(p2.participantId);
    await eventRoute(code, eventId, 'teams/move', admin(tournament), {
      participantId: p2.participantId,
      teamId: teamA.id,
    });
    draft = (await eventFromSnapshot(code, eventId, admin(tournament))).event.teamSet!;
    expect(draft.teams[0].memberIds).toContain(p2.participantId);

    const confirmed = await eventRoute<{ stage: string }>(
      code,
      eventId,
      'teams/confirm',
      admin(tournament),
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.stage).toBe('naming');
    const locked = await eventRoute(code, eventId, 'teams/move', admin(tournament), {
      participantId: p2.participantId,
      teamId: teamB.id,
    });
    expect(locked.status).toBe(409);
    expect(locked.body).toMatchObject({ error: { code: 'TEAMS_LOCKED' } });

    // Members suggest names for their own team only, without repeats.
    const owls = await teamRoute(code, teamA.id, 'names', p1, { name: 'Night Owls' });
    expect(owls.status).toBe(201);
    const owlsId = (owls.body.option as { id: string }).id;
    const outsider = await teamRoute(code, teamA.id, 'names', p3, { name: 'Sneaky' });
    expect(outsider.status).toBe(403);
    expect(outsider.body).toMatchObject({ error: { code: 'NOT_ON_TEAM' } });
    const repeat = await teamRoute(code, teamA.id, 'names', p2, { name: 'night owls' });
    expect(repeat.status).toBe(409);
    expect(repeat.body).toMatchObject({ error: { code: 'DUPLICATE_TEAM_NAME' } });
    const generated = await teamRoute(code, teamA.id, 'names', p2, { generate: true });
    expect(generated.status).toBe(201);
    const generatedId = (generated.body.option as { id: string }).id;
    const hawks = await teamRoute(code, teamB.id, 'names', p3, { name: 'Hawks' });
    const hawksId = (hawks.body.option as { id: string }).id;

    // A member sees their own team's names and the live standing; the host sees every team's.
    const p1Saved = await teamRoute(code, teamA.id, 'ballot', p1, { ranking: [owlsId] });
    expect(p1Saved.status).toBe(200);
    expect(p1Saved.body).toMatchObject({ lockedIn: false, closed: false });
    const mine = (await eventFromSnapshot(code, eventId, asPlayer(p1))).event.teamSet!;
    expect(mine.stage).toBe('naming');
    expect(mine.myTeam?.teamId).toBe(teamA.id);
    expect(mine.myTeam?.options?.map((option) => option.id).sort()).toEqual(
      [owlsId, generatedId].sort(),
    );
    expect(mine.myTeam?.myRanking).toEqual([owlsId]);
    expect(mine.myTeam?.standing?.leaderOptionId).toBe(owlsId);
    expect(mine.teams.every((team) => team.options === undefined)).toBe(true);
    const hostNaming = (await eventFromSnapshot(code, eventId, admin(tournament))).event.teamSet!;
    expect(hostNaming.teams[1].options?.map((option) => option.id)).toEqual([hawksId]);

    const badRanking = await teamRoute(code, teamA.id, 'ballot', p1, { ranking: [hawksId] });
    expect(badRanking.status).toBe(400);

    // Locking in is final; once every member with a phone is locked in, the vote closes.
    expect(
      (await teamRoute(code, teamA.id, 'ballot', p1, { ranking: [owlsId], lockIn: true })).status,
    ).toBe(200);
    const relock = await teamRoute(code, teamA.id, 'ballot', p1, { ranking: [generatedId] });
    expect(relock.status).toBe(409);
    expect(relock.body).toMatchObject({ error: { code: 'BALLOT_LOCKED' } });
    await teamRoute(code, teamA.id, 'ballot', p2, { ranking: [owlsId, generatedId], lockIn: true });
    await teamRoute(code, teamB.id, 'ballot', p3, { ranking: [hawksId], lockIn: true });
    const last = await teamRoute(code, teamB.id, 'ballot', p4, {
      ranking: [hawksId],
      lockIn: true,
    });
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({ lockedIn: true, closed: true });

    const revealed = (await eventFromSnapshot(code, eventId, asPlayer(p4))).event.teamSet!;
    expect(revealed.stage).toBe('reveal');
    expect(revealed.teams.map((team) => team.name)).toEqual(['Night Owls', 'Hawks']);
    const late = await teamRoute(code, teamA.id, 'names', p1, { name: 'Too Late' });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ error: { code: 'NAMING_CLOSED' } });

    const begun = await eventRoute(code, eventId, 'begin', admin(tournament));
    expect(begun.status).toBe(200);
    const active = (await eventFromSnapshot(code, eventId, asPlayer(p1))).event;
    expect(active.status).toBe('active');
    expect(active.teams.map((team) => team.name)).toEqual(['Night Owls', 'Hawks']);
    const placed = Object.fromEntries(active.players.map((row) => [row.participantId, row.teamId]));
    expect(placed[p1.participantId]).toBe(teamA.id);
    expect(placed[p4.participantId]).toBe(teamB.id);
  });

  it.skipIf(!databaseConfigured)(
    'closes the vote at the deadline, and the host can extend it',
    async () => {
      const tournament = await tournamentWithPlayers(2, 'Deadline', { teamMode: 'random' });
      const code = tournament.spectatorCode;
      const [p1, p2] = tournament.players;
      const eventId = await createTeamEvent(tournament);
      await eventRoute(code, eventId, 'start', admin(tournament), {
        teamCount: 2,
        placement: 'random',
      });
      const confirmed = await eventRoute(code, eventId, 'teams/confirm', admin(tournament));
      expect(confirmed.body).toMatchObject({ stage: 'naming' });
      const before = (await eventFromSnapshot(code, eventId, admin(tournament))).event.teamSet!;
      const extended = await eventRoute<{ namingDeadline: string }>(
        code,
        eventId,
        'naming/extend',
        admin(tournament),
      );
      expect(extended.status).toBe(200);
      expect(new Date(extended.body.namingDeadline).getTime()).toBeGreaterThan(
        new Date(before.namingDeadline!).getTime(),
      );
      expect((await eventRoute(code, eventId, 'naming/extend', asPlayer(p1))).status).toBe(403);

      const myTeam = (await eventFromSnapshot(code, eventId, asPlayer(p1))).event.teamSet!.myTeam!;
      await teamRoute(code, myTeam.teamId, 'names', p1, { name: 'Early Birds' });

      // Not yet due: the tick changes nothing.
      expect((await tickEvent(code, eventId)).body).toMatchObject({ applied: false });
      // The deadline passes: the set's deadline and the event's wake time move into the past.
      await withDatabase(async (client) => {
        await client.query(
          `update public.team_sets set naming_deadline = now() - interval '1 second' where id = $1`,
          [before.id],
        );
        await client.query(
          `update public.events set wake_at = now() - interval '1 second' where id = $1`,
          [eventId],
        );
      });
      expect((await tickEvent(code, eventId)).body).toMatchObject({ applied: true });

      const revealed = (await eventFromSnapshot(code, eventId, asPlayer(p2))).event.teamSet!;
      expect(revealed.stage).toBe('reveal');
      const names = revealed.teams.map((team) => team.name);
      // A team with no rankings (or no options) when the vote ends receives a generated name.
      expect(names).not.toContain('Early Birds');
      expect(names.every((name) => typeof name === 'string' && name.length > 0)).toBe(true);
      expect(new Set(names.map((name) => name!.toLowerCase())).size).toBe(2);
      const closedAgain = await eventRoute(code, eventId, 'naming/close', admin(tournament));
      expect(closedAgain.status).toBe(409);
      expect(closedAgain.body).toMatchObject({ error: { code: 'NAMING_CLOSED' } });
    },
  );

  it('reuses fixed teams, asks for newcomers to be placed, and leaves out absent teams', async () => {
    const tournament = await tournamentWithPlayers(6, 'Fixed', {
      teamMode: 'fixed',
      teamNameMode: 'random',
    });
    const code = tournament.spectatorCode;
    const players = tournament.players;
    const first = await createTeamEvent(tournament, { title: 'First' });
    await formAndBegin(
      tournament,
      first,
      Object.fromEntries(players.map((player, index) => [player.participantId, index % 3])),
      3,
    );
    await finish(tournament, first);

    const { gameNight } = await eventFromSnapshot(code, first, asPlayer(players[0]));
    expect(gameNight.fixedTeams?.teams).toHaveLength(3);
    const fixedIds = gameNight.fixedTeams!.teams.map((team) => team.id);
    expect(gameNight.fixedTeams!.teams[0].memberIds.sort()).toEqual(
      [players[0].participantId, players[3].participantId].sort(),
    );

    // The second event starts straight away with the same teams.
    const second = await createTeamEvent(tournament, { title: 'Second' });
    const again = await eventRoute(code, second, 'start', admin(tournament));
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ status: 'active' });
    const running = (await eventFromSnapshot(code, second, asPlayer(players[1]))).event;
    expect(running.teams.map((team) => team.id).sort()).toEqual([...fixedIds].sort());
    await finish(tournament, second);

    // A newcomer must be put on a team before the next event starts.
    const newcomer = await checkInOrThrow(
      code,
      `Newcomer ${Math.random().toString(36).slice(2, 7)}`,
    );
    const third = await createTeamEvent(tournament, { title: 'Third' });
    const refused = await eventRoute(code, third, 'start', admin(tournament));
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      error: { code: 'UNPLACED_PLAYERS', participantIds: [newcomer.participantId] },
    });
    const byPlayer = await invoke(`game-nights/${code}/teams/move`, {
      method: 'POST',
      playerToken: newcomer.token,
      body: { participantId: newcomer.participantId, teamId: fixedIds[0] },
    });
    expect(byPlayer.status).toBe(401);
    const placed = await invoke(`game-nights/${code}/teams/move`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { participantId: newcomer.participantId, teamId: fixedIds[0] },
    });
    expect(placed.status).toBe(200);

    // A team with nobody present sits the event out.
    for (const player of [players[2], players[5]]) {
      const away = await invoke(`game-nights/${code}/participants/${player.participantId}/away`, {
        method: 'POST',
        playerToken: player.token,
        body: { away: true },
      });
      expect(away.status).toBe(200);
    }
    const started = await eventRoute(code, third, 'start', admin(tournament));
    expect(started.status).toBe(200);
    const third_ = (await eventFromSnapshot(code, third, admin(tournament))).event;
    expect(third_.teams.map((team) => team.id).sort()).toEqual([fixedIds[0], fixedIds[1]].sort());
    expect(third_.players.find((row) => row.participantId === newcomer.participantId)?.teamId).toBe(
      fixedIds[0],
    );

    // Fixed teams cannot change while an event runs.
    const duringEvent = await invoke(`game-nights/${code}/teams/move`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { participantId: newcomer.participantId, teamId: fixedIds[1] },
    });
    expect(duringEvent.status).toBe(409);
    expect(duringEvent.body).toMatchObject({ error: { code: 'TEAMS_LOCKED' } });
  });

  it.skipIf(!databaseConfigured)(
    'places late arrivals on a team, forms new teams per event in random mode, and discards a cancelled draft',
    async () => {
      const tournament = await tournamentWithPlayers(4, 'Random', {
        teamMode: 'random',
        teamNameMode: 'random',
      });
      const code = tournament.spectatorCode;
      const [p1, p2, p3, p4] = tournament.players;
      const assignments = {
        [p1.participantId]: 0,
        [p2.participantId]: 1,
        [p3.participantId]: 0,
        [p4.participantId]: 1,
      };
      const first = await createTeamEvent(tournament, { allowLateJoin: true });
      await formAndBegin(tournament, first, assignments, 2);
      const firstEvent = (await eventFromSnapshot(code, first, admin(tournament))).event;
      const teamIds = firstEvent.teams.map((team) => team.id);

      const late = await checkInOrThrow(
        code,
        `Latecomer ${Math.random().toString(36).slice(2, 7)}`,
      );
      const wrongTeam = await eventRoute(code, first, 'players', admin(tournament), {
        participantId: late.participantId,
        teamId: late.participantId,
      });
      expect(wrongTeam.status).toBe(400);
      const placed = await eventRoute(code, first, 'players', admin(tournament), {
        participantId: late.participantId,
        teamId: teamIds[1],
      });
      expect(placed.status).toBe(200);
      const afterPlacing = (await eventFromSnapshot(code, first, asPlayer(late))).event;
      expect(
        afterPlacing.players.find((row) => row.participantId === late.participantId),
      ).toMatchObject({ teamId: teamIds[1], joinedLate: true });
      const membership = await withDatabase((client) =>
        client.query(`select team_id from public.set_team_members where participant_id = $1`, [
          late.participantId,
        ]),
      );
      expect(membership.rows).toEqual([{ team_id: teamIds[1] }]);
      await finish(tournament, first);

      // Random mode: the next event forms its own teams, and there are no fixed teams.
      const second = await createTeamEvent(tournament, { title: 'Second' });
      const noBody = await eventRoute(code, second, 'start', admin(tournament));
      expect(noBody.status).toBe(400);
      const started = await eventRoute(code, second, 'start', admin(tournament), {
        teamCount: 2,
        placement: 'random',
      });
      expect(started.status).toBe(200);
      const { event: forming, gameNight } = await eventFromSnapshot(
        code,
        second,
        admin(tournament),
      );
      expect(gameNight.fixedTeams).toBeNull();
      expect(forming.teamSet?.stage).toBe('draft');
      const sizes = forming.teamSet!.teams.map((team) => team.memberIds.length).sort();
      expect(sizes).toEqual([2, 3]);
      expect(forming.teamSet!.teams.every((team) => !teamIds.includes(team.id))).toBe(true);

      const cancelled = await eventRoute(code, second, 'cancel', admin(tournament));
      expect(cancelled.status).toBe(200);
      const remaining = await withDatabase((client) =>
        client.query(`select id from public.team_sets where id = $1`, [forming.teamSet!.id]),
      );
      expect(remaining.rows).toEqual([]);
      // The finished event keeps its teams.
      const kept = (await eventFromSnapshot(code, first, asPlayer(p1))).event;
      expect(kept.teams.map((team) => team.id)).toEqual(teamIds);
    },
  );

  it('refuses an empty team at confirmation and a team count beyond the players', async () => {
    const tournament = await tournamentWithPlayers(3, 'Empty', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const [p1, p2, p3] = tournament.players;
    const eventId = await createTeamEvent(tournament);
    const tooMany = await eventRoute(code, eventId, 'start', admin(tournament), {
      teamCount: 4,
      placement: 'random',
    });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toMatchObject({ error: { code: 'TEAM_LIMIT' } });
    const partial = await eventRoute(code, eventId, 'start', admin(tournament), {
      teamCount: 2,
      placement: 'assigned',
      assignments: { [p1.participantId]: 0, [p2.participantId]: 0 },
    });
    expect(partial.status).toBe(400);
    await eventRoute(code, eventId, 'start', admin(tournament), {
      teamCount: 2,
      placement: 'assigned',
      assignments: { [p1.participantId]: 0, [p2.participantId]: 0, [p3.participantId]: 1 },
    });
    const draft = (await eventFromSnapshot(code, eventId, admin(tournament))).event.teamSet!;
    await eventRoute(code, eventId, 'teams/move', admin(tournament), {
      participantId: p3.participantId,
      teamId: draft.teams[0].id,
    });
    const confirm = await eventRoute(code, eventId, 'teams/confirm', admin(tournament));
    expect(confirm.status).toBe(409);
    expect(confirm.body).toMatchObject({ error: { code: 'EMPTY_TEAM' } });
  });
});
