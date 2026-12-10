import { describe, expect, it } from 'vitest';
import {
  checkInOrThrow,
  createEvent,
  createTournament,
  hashToken,
  newDeviceId,
  newToken,
  startTournament,
  eventAction,
  eventRoute,
  invoke,
  scores,
  snapshot,
  tournamentWithPlayers,
  type CheckedInPlayer,
} from './helpers';
import { functionsConfigured } from './setup';

function admin(tournament: { adminToken: string }) {
  return { adminToken: tournament.adminToken };
}

function asPlayer(player: CheckedInPlayer) {
  return { playerToken: player.token };
}

async function eventIn(
  code: string,
  eventId: string,
  credentials: { adminToken: string } | { playerToken: string },
) {
  const result = await snapshot(code, credentials);
  const event = result.body.gameNight.events.find((entry) => entry.id === eventId);
  if (!event) throw new Error('The event is missing from the snapshot.');
  return event as typeof event & {
    host: {
      participantId: string | null;
      displayName: string | null;
      pendingOfferTo: string | null;
    };
  };
}

const questions = {
  questions: [{ prompt: 'Two plus two?', answer: '4' }],
  secondsPerQuestion: 60,
};

describe.skipIf(!functionsConfigured)('event hosts', () => {
  it('hands an event to a player who accepts, locks the admin out of it, and takes it back', async () => {
    const tournament = await tournamentWithPlayers(3, 'Host');
    const code = tournament.spectatorCode;
    const [alex, bea, cal] = tournament.players;
    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Hosted',
      config: questions,
    });
    const eventId = created.body.event.id;

    // Only the admin offers; only the player offered can answer; a withdrawn offer is gone.
    const byPlayer = await eventRoute(code, eventId, 'host/offer', asPlayer(bea), {
      participantId: bea.participantId,
    });
    expect(byPlayer.status).toBe(401);
    const offered = await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: alex.participantId,
    });
    expect(offered.status).toBe(200);
    expect((await eventIn(code, eventId, asPlayer(alex))).host.pendingOfferTo).toBe(
      alex.participantId,
    );
    // The admin stays host until the offer is accepted.
    expect((await eventIn(code, eventId, admin(tournament))).viewerIsHost).toBe(true);
    const wrongPlayer = await eventRoute(code, eventId, 'host/respond', asPlayer(bea), {
      accept: true,
    });
    expect(wrongPlayer.status).toBe(409);
    expect(wrongPlayer.body).toMatchObject({ error: { code: 'OFFER_WITHDRAWN' } });
    await eventRoute(code, eventId, 'host/offer', admin(tournament), { participantId: null });
    const withdrawn = await eventRoute(code, eventId, 'host/respond', asPlayer(alex), {
      accept: true,
    });
    expect(withdrawn.status).toBe(409);
    expect(withdrawn.body).toMatchObject({ error: { code: 'OFFER_WITHDRAWN' } });

    await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: alex.participantId,
    });
    const declined = await eventRoute(code, eventId, 'host/respond', asPlayer(alex), {
      accept: false,
    });
    expect(declined.body).toMatchObject({ hosting: false });
    expect((await eventIn(code, eventId, admin(tournament))).host.pendingOfferTo).toBeNull();
    await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: alex.participantId,
    });
    const accepted = await eventRoute(code, eventId, 'host/respond', asPlayer(alex), {
      accept: true,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ hosting: true });

    // The new host sees the host's view; the admin sees what a player sees.
    const hostView = await eventIn(code, eventId, asPlayer(alex));
    expect(hostView.viewerIsHost).toBe(true);
    expect(hostView.config).toBeDefined();
    expect(hostView.host).toMatchObject({
      participantId: alex.participantId,
      pendingOfferTo: null,
    });
    const adminView = await eventIn(code, eventId, admin(tournament));
    expect(adminView.viewerIsHost).toBe(false);
    expect(adminView.config).toBeUndefined();
    expect(adminView.roster).toBeUndefined();
    expect((await eventIn(code, eventId, asPlayer(cal))).host.displayName).toMatch(/^Host 1 /);

    // The admin cannot act inside the event, but still orders the list.
    expect((await eventRoute(code, eventId, 'start', admin(tournament))).status).toBe(403);
    expect(
      (await eventRoute(code, eventId, '', admin(tournament), { title: 'Mine now' })).status,
    ).toBe(403);
    expect((await eventRoute(code, eventId, 'delete', admin(tournament))).status).toBe(403);
    expect((await eventRoute(code, eventId, 'duplicate', admin(tournament))).status).toBe(403);
    expect((await eventRoute(code, eventId, '', admin(tournament), { position: 5 })).status).toBe(
      200,
    );
    expect((await eventRoute(code, eventId, '', asPlayer(alex), { position: 6 })).status).toBe(401);

    // The host runs it and keeps playing (this event type lets its host play).
    expect(
      (await eventRoute(code, eventId, '', asPlayer(alex), { title: 'Alex’s round' })).status,
    ).toBe(200);
    expect((await eventRoute(code, eventId, 'start', asPlayer(alex))).status).toBe(200);
    const running = await eventIn(code, eventId, asPlayer(alex));
    expect(running.players.map((row) => row.participantId)).toContain(alex.participantId);
    const byAdmin = await eventAction(code, eventId, admin(tournament), { type: 'close' });
    expect(byAdmin.status).toBe(403);

    // Hosting gives nothing outside the event.
    const otherEvent = await invoke(`game-nights/${code}/events`, {
      method: 'POST',
      playerToken: alex.token,
      body: { typeKey: 'practice', title: 'No' },
    });
    expect(otherEvent.status).toBe(401);
    const adjust = await invoke(`game-nights/${code}/scores/adjustments`, {
      method: 'POST',
      playerToken: alex.token,
      body: { participantId: alex.participantId, delta: 5, reason: 'mine' },
    });
    expect(adjust.status).toBe(401);

    // The admin takes the role back at once and hands it to someone else, who finishes.
    expect((await eventRoute(code, eventId, 'host/reclaim', admin(tournament))).status).toBe(200);
    expect((await eventIn(code, eventId, admin(tournament))).viewerIsHost).toBe(true);
    expect((await eventIn(code, eventId, asPlayer(alex))).viewerIsHost).toBe(false);
    await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: bea.participantId,
    });
    await eventRoute(code, eventId, 'host/respond', asPlayer(bea), { accept: true });
    expect((await eventAction(code, eventId, asPlayer(bea), { type: 'close' })).status).toBe(200);
    const finished = await eventRoute(code, eventId, 'finish', asPlayer(bea), { confirm: true });
    expect(finished.status).toBe(200);

    // The role ended with the event.
    const ended = await eventIn(code, eventId, asPlayer(bea));
    expect(ended.viewerIsHost).toBe(false);
    expect(ended.host.participantId).toBeNull();
    const next = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Next',
      config: questions,
    });
    expect((await eventRoute(code, next.body.event.id, 'start', asPlayer(bea))).status).toBe(403);
    expect(
      (
        await eventRoute(code, eventId, 'host/offer', admin(tournament), {
          participantId: cal.participantId,
        })
      ).status,
    ).toBe(409);
  });

  it('takes a host out of play where the event type’s host cannot play, with no points', async () => {
    const tournament = await tournamentWithPlayers(4, 'Barred', {
      teamMode: 'random',
      teamNameMode: 'random',
    });
    const code = tournament.spectatorCode;
    const [p1, p2, p3, p4] = tournament.players;
    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice-team',
      title: 'No playing host',
      config: questions,
    });
    const eventId = created.body.event.id;
    await eventRoute(code, eventId, 'start', admin(tournament), {
      teamCount: 2,
      placement: 'assigned',
      assignments: {
        [p1.participantId]: 0,
        [p2.participantId]: 0,
        [p3.participantId]: 1,
        [p4.participantId]: 1,
      },
    });
    await eventRoute(code, eventId, 'teams/confirm', admin(tournament));
    expect((await eventRoute(code, eventId, 'begin', admin(tournament))).status).toBe(200);

    await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: p1.participantId,
    });
    const unconfirmed = await eventRoute(code, eventId, 'host/respond', asPlayer(p1), {
      accept: true,
    });
    expect(unconfirmed.status).toBe(409);
    expect(unconfirmed.body).toMatchObject({ error: { code: 'HOST_CANNOT_PLAY' } });
    // Nothing changed: the offer stays open and p1 still plays.
    const unchanged = await eventIn(code, eventId, asPlayer(p1));
    expect(unchanged.host.pendingOfferTo).toBe(p1.participantId);
    expect(unchanged.players.find((row) => row.participantId === p1.participantId)?.left).toBe(
      false,
    );
    const confirmed = await eventRoute(code, eventId, 'host/respond', asPlayer(p1), {
      accept: true,
      confirmStopPlaying: true,
    });
    expect(confirmed.status).toBe(200);
    const hosted = await eventIn(code, eventId, asPlayer(p1));
    expect(hosted.viewerIsHost).toBe(true);
    expect(hosted.players.find((row) => row.participantId === p1.participantId)?.left).toBe(true);

    // Stepping away and coming back does not bring the host back as a player.
    for (const away of [true, false]) {
      const changed = await invoke(`game-nights/${code}/participants/${p1.participantId}/away`, {
        method: 'POST',
        playerToken: p1.token,
        body: { away },
      });
      expect(changed.status).toBe(200);
    }
    const still = await eventIn(code, eventId, asPlayer(p1));
    expect(still.players.find((row) => row.participantId === p1.participantId)?.left).toBe(true);

    for (const player of [p2, p3]) {
      await eventAction(code, eventId, asPlayer(player), {
        type: 'answer',
        payload: { text: '4' },
      });
    }
    await eventAction(code, eventId, asPlayer(p1), { type: 'close' });
    const finished = await eventRoute(code, eventId, 'finish', asPlayer(p1), { confirm: true });
    expect(finished.status).toBe(200);
    const entries = (await scores(code)).body.entries.filter((entry) => entry.eventId === eventId);
    expect(entries.some((entry) => entry.participantId === p1.participantId)).toBe(false);
    expect(entries.some((entry) => entry.participantId === p2.participantId)).toBe(true);
  });

  it('gives no points to a player who takes over hosting while the event waits on a tie', async () => {
    const tournament = await tournamentWithPlayers(4, 'Tied host', {
      teamMode: 'random',
      teamNameMode: 'random',
    });
    const code = tournament.spectatorCode;
    const [p1, p2, p3, p4] = tournament.players;
    const eventId = await tiedTeamRound(
      code,
      admin(tournament),
      [
        [p1.participantId, p2.participantId],
        [p3.participantId, p4.participantId],
      ],
      [p2, p3],
    );

    await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: p1.participantId,
    });
    const confirmed = await eventRoute(code, eventId, 'host/respond', asPlayer(p1), {
      accept: true,
      confirmStopPlaying: true,
    });
    expect(confirmed.status).toBe(200);
    const hosted = await eventIn(code, eventId, asPlayer(p1));
    expect(hosted.players.find((row) => row.participantId === p1.participantId)?.left).toBe(true);

    const stood = await eventRoute<{ status: string }>(code, eventId, 'tiebreak', asPlayer(p1), {
      group: 0,
      stand: true,
    });
    expect(stood.body.status).toBe('finished');
    const entries = (await scores(code)).body.entries.filter((entry) => entry.eventId === eventId);
    expect(entries.some((entry) => entry.participantId === p1.participantId)).toBe(false);
    expect(entries.some((entry) => entry.participantId === p2.participantId)).toBe(true);
  });

  it('gives no points to the admin’s own player when the admin takes hosting back during a tie', async () => {
    const tournament = await createTournament({ teamMode: 'random', teamNameMode: 'random' });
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
    const host = await checkInOrThrow(code, `Host ${newDeviceId().slice(0, 6)}`);
    const p2 = await checkInOrThrow(code, `Second ${newDeviceId().slice(0, 6)}`);
    const p3 = await checkInOrThrow(code, `Third ${newDeviceId().slice(0, 6)}`);
    expect((await startTournament(code, tournament.adminToken)).status).toBe(200);
    const adminDevice = { adminToken: tournament.adminToken, playerToken: adminPlayerToken };

    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice-team',
      title: 'Taken back in a tie',
      config: { ...questions, breakTies: true },
    });
    const eventId = created.body.event.id;
    await eventRoute(code, eventId, 'host/offer', adminDevice, {
      participantId: host.participantId,
    });
    await eventRoute(code, eventId, 'host/respond', asPlayer(host), {
      accept: true,
      confirmStopPlaying: true,
    });
    await eventRoute(code, eventId, 'start', asPlayer(host), {
      teamCount: 2,
      placement: 'assigned',
      assignments: { [adminPlayer]: 0, [p2.participantId]: 0, [p3.participantId]: 1 },
    });
    await eventRoute(code, eventId, 'teams/confirm', asPlayer(host));
    expect((await eventRoute(code, eventId, 'begin', asPlayer(host))).status).toBe(200);
    for (const player of [p2, p3]) {
      await eventAction(code, eventId, asPlayer(player), {
        type: 'answer',
        payload: { text: '4' },
      });
    }
    await eventAction(code, eventId, asPlayer(host), { type: 'close' });
    const tied = await eventRoute<{ status: string }>(code, eventId, 'finish', asPlayer(host), {
      confirm: true,
    });
    expect(tied.body.status).toBe('tiebreak');

    const reclaimed = await eventRoute(code, eventId, 'host/reclaim', adminDevice, {
      confirmStopPlaying: true,
    });
    expect(reclaimed.status).toBe(200);
    const stood = await eventRoute<{ status: string }>(code, eventId, 'tiebreak', adminDevice, {
      group: 0,
      stand: true,
    });
    expect(stood.body.status).toBe('finished');
    const entries = (await scores(code)).body.entries.filter((entry) => entry.eventId === eventId);
    expect(entries.some((entry) => entry.participantId === adminPlayer)).toBe(false);
    expect(entries.some((entry) => entry.participantId === p2.participantId)).toBe(true);
  });

  it('shows a player host the late arrivals waiting for their team event, and only they place them', async () => {
    const tournament = await tournamentWithPlayers(4, 'Late', {
      teamMode: 'random',
      teamNameMode: 'random',
    });
    const code = tournament.spectatorCode;
    const [p1, p2, p3, host] = tournament.players;
    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice-team',
      title: 'Late team round',
      allowLateJoin: true,
      config: questions,
    });
    const eventId = created.body.event.id;
    await eventRoute(code, eventId, 'host/offer', admin(tournament), {
      participantId: host.participantId,
    });
    const accepted = await eventRoute(code, eventId, 'host/respond', asPlayer(host), {
      accept: true,
      confirmStopPlaying: true,
    });
    expect(accepted.status).toBe(200);
    const started = await eventRoute(code, eventId, 'start', asPlayer(host), {
      teamCount: 2,
      placement: 'assigned',
      assignments: { [p1.participantId]: 0, [p2.participantId]: 0, [p3.participantId]: 1 },
    });
    expect(started.status).toBe(200);
    await eventRoute(code, eventId, 'teams/confirm', asPlayer(host));
    expect((await eventRoute(code, eventId, 'begin', asPlayer(host))).status).toBe(200);

    const newcomer = await checkInOrThrow(code, `Newcomer ${newDeviceId().slice(0, 6)}`);
    const hostView = (await snapshot(code, asPlayer(host))).body.gameNight;
    expect(hostView.pending?.lateArrivals).toEqual([newcomer.participantId]);
    expect(hostView.pending?.moveRequests).toEqual([]);
    // Other players are not told who is waiting.
    expect((await snapshot(code, asPlayer(p1))).body.gameNight.pending).toBeUndefined();

    const event = await eventIn(code, eventId, asPlayer(host));
    const byAdmin = await eventRoute(code, eventId, 'players', admin(tournament), {
      participantId: newcomer.participantId,
      teamId: event.teams[0].id,
    });
    expect(byAdmin.status).toBe(403);
    const placed = await eventRoute(code, eventId, 'players', asPlayer(host), {
      participantId: newcomer.participantId,
      teamId: event.teams[0].id,
    });
    expect(placed.status).toBe(200);
    expect((await snapshot(code, asPlayer(host))).body.gameNight.pending?.lateArrivals).toEqual([]);
  });

  it('asks the admin to confirm before taking hosting back takes their own player out', async () => {
    const tournament = await createTournament({ teamMode: 'random', teamNameMode: 'random' });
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
    const host = await checkInOrThrow(code, `Host ${newDeviceId().slice(0, 6)}`);
    const p2 = await checkInOrThrow(code, `Second ${newDeviceId().slice(0, 6)}`);
    const p3 = await checkInOrThrow(code, `Third ${newDeviceId().slice(0, 6)}`);
    expect((await startTournament(code, tournament.adminToken)).status).toBe(200);
    const adminDevice = { adminToken: tournament.adminToken, playerToken: adminPlayerToken };

    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice-team',
      title: 'Taken back',
      config: questions,
    });
    const eventId = created.body.event.id;
    await eventRoute(code, eventId, 'host/offer', adminDevice, {
      participantId: host.participantId,
    });
    await eventRoute(code, eventId, 'host/respond', asPlayer(host), {
      accept: true,
      confirmStopPlaying: true,
    });
    // With a player hosting, the admin's own player plays.
    await eventRoute(code, eventId, 'start', asPlayer(host), {
      teamCount: 2,
      placement: 'assigned',
      assignments: { [adminPlayer]: 0, [p2.participantId]: 0, [p3.participantId]: 1 },
    });
    await eventRoute(code, eventId, 'teams/confirm', asPlayer(host));
    expect((await eventRoute(code, eventId, 'begin', asPlayer(host))).status).toBe(200);
    const playing = await eventIn(code, eventId, adminDevice);
    expect(playing.players.find((row) => row.participantId === adminPlayer)?.left).toBe(false);

    const unconfirmed = await eventRoute(code, eventId, 'host/reclaim', adminDevice);
    expect(unconfirmed.status).toBe(409);
    expect(unconfirmed.body).toMatchObject({ error: { code: 'HOST_CANNOT_PLAY' } });
    const unchanged = await eventIn(code, eventId, adminDevice);
    expect(unchanged.viewerIsHost).toBe(false);
    expect(unchanged.host.participantId).toBe(host.participantId);

    const confirmed = await eventRoute(code, eventId, 'host/reclaim', adminDevice, {
      confirmStopPlaying: true,
    });
    expect(confirmed.status).toBe(200);
    const reclaimed = await eventIn(code, eventId, adminDevice);
    expect(reclaimed.viewerIsHost).toBe(true);
    expect(reclaimed.host.participantId).toBeNull();
    expect(reclaimed.players.find((row) => row.participantId === adminPlayer)?.left).toBe(true);
    expect((await eventIn(code, eventId, asPlayer(host))).viewerIsHost).toBe(false);
  });
});

/**
 * A team practice round left level: two teams, one right answer each from `answering`,
 * finished by the admin so that it waits on the tie. Resolves with the event's id.
 */
async function tiedTeamRound(
  code: string,
  host: { adminToken: string },
  teams: string[][],
  answering: CheckedInPlayer[],
) {
  const created = await createEvent(code, host.adminToken, {
    typeKey: 'practice-team',
    title: `Level round ${newDeviceId().slice(0, 6)}`,
    config: { ...questions, breakTies: true },
  });
  const eventId = created.body.event.id;
  await eventRoute(code, eventId, 'start', host, {
    teamCount: teams.length,
    placement: 'assigned',
    assignments: Object.fromEntries(
      teams.flatMap((members, team) => members.map((id) => [id, team])),
    ),
  });
  await eventRoute(code, eventId, 'teams/confirm', host);
  expect((await eventRoute(code, eventId, 'begin', host)).status).toBe(200);
  for (const player of answering) {
    await eventAction(code, eventId, asPlayer(player), {
      type: 'answer',
      payload: { text: '4' },
    });
  }
  await eventAction(code, eventId, host, { type: 'close' });
  const finished = await eventRoute<{ status: string }>(code, eventId, 'finish', host, {
    confirm: true,
  });
  expect(finished.body.status).toBe('tiebreak');
  return eventId;
}
