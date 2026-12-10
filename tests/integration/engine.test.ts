import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  checkIn,
  checkInOrThrow,
  createEvent,
  eventAction,
  eventRoute,
  eventView,
  invoke,
  newDeviceId,
  scores,
  snapshot,
  startPracticeEvent,
  tickEvent,
  tournamentWithPlayers,
  withDatabase,
} from './helpers';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function admin(tournament: { adminToken: string }) {
  return { adminToken: tournament.adminToken };
}

async function eventFromSnapshot(code: string, eventId: string, credentials = {}) {
  const result = await snapshot(code, credentials);
  const event = result.body.gameNight.events.find((entry) => entry.id === eventId);
  if (!event) throw new Error('The event is missing from the snapshot.');
  return event;
}

describe.skipIf(!functionsConfigured)('event engine', () => {
  it('lists the practice event in both forms under the test flag', async () => {
    const tournament = await tournamentWithPlayers(1);
    const result = await snapshot(tournament.spectatorCode);
    const keys = result.body.gameNight.eventTypes.map((type) => type.key);
    expect(keys).toEqual(expect.arrayContaining(['practice', 'practice-team']));
    const kinds = Object.fromEntries(result.body.gameNight.eventTypes.map((t) => [t.key, t.kind]));
    expect(kinds).toMatchObject({ practice: 'individual', 'practice-team': 'team' });
  });

  it('runs an event from creation to results on the ledger', async () => {
    const tournament = await tournamentWithPlayers(3);
    const code = tournament.spectatorCode;
    const [alex, bea, cal] = tournament.players;

    const unknown = await createEvent(code, tournament.adminToken, { typeKey: 'nope', title: 'X' });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toMatchObject({ error: { code: 'UNKNOWN_EVENT_TYPE' } });
    const byPlayer = await invoke(`game-nights/${code}/events`, {
      method: 'POST',
      playerToken: alex.token,
      body: { typeKey: 'practice', title: 'Nope' },
    });
    expect(byPlayer.status).toBe(401);

    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Round one',
      config: { questions: [{ prompt: 'Two plus two?', answer: '4' }], secondsPerQuestion: 60 },
    });
    expect(created.status).toBe(201);
    const eventId = created.body.event.id;
    expect(created.body.event.status).toBe('pending');

    const badConfig = await eventRoute(code, eventId, '', admin(tournament), {
      config: { questions: [], secondsPerQuestion: 5 },
    });
    expect(badConfig.status).toBe(400);
    const renamed = await eventRoute(code, eventId, '', admin(tournament), {
      title: 'Warm-up',
      config: {
        questions: [
          { prompt: 'Two plus two?', answer: '4' },
          { prompt: 'Capital of France?', answer: 'Paris' },
        ],
        secondsPerQuestion: 60,
      },
    });
    expect(renamed.status).toBe(200);

    // The host sees the pre-start roster with reasons; others see no config or roster.
    const excluded = await eventRoute(code, eventId, 'excluded', admin(tournament), {
      participantIds: [cal.participantId],
    });
    expect(excluded.status).toBe(200);
    const hostEvent = await eventFromSnapshot(code, eventId, admin(tournament));
    expect(hostEvent.viewerIsHost).toBe(true);
    expect(hostEvent.config).toBeDefined();
    expect(hostEvent.roster).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ participantId: alex.participantId, playing: true, reason: null }),
        expect.objectContaining({
          participantId: cal.participantId,
          playing: false,
          reason: 'excluded',
        }),
      ]),
    );
    const playerEvent = await eventFromSnapshot(code, eventId, { playerToken: alex.token });
    expect(playerEvent.viewerIsHost).toBe(false);
    expect(playerEvent.config).toBeUndefined();
    expect(playerEvent.roster).toBeUndefined();

    const notActive = await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      {
        type: 'answer',
        payload: { text: '4' },
      },
    );
    expect(notActive.status).toBe(409);
    expect(notActive.body).toMatchObject({ error: { code: 'EVENT_NOT_ACTIVE' } });

    const startedByPlayer = await eventRoute(code, eventId, 'start', { playerToken: alex.token });
    expect(startedByPlayer.status).toBe(403);
    const started = await eventRoute(code, eventId, 'start', admin(tournament));
    expect(started.status).toBe(200);
    const again = await eventRoute(code, eventId, 'start', admin(tournament));
    expect(again.status).toBe(409);

    // Only one event runs at a time, and the tournament cannot complete meanwhile.
    const second = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Next',
    });
    const secondStart = await eventRoute(code, second.body.event.id, 'start', admin(tournament));
    expect(secondStart.status).toBe(409);
    expect(secondStart.body).toMatchObject({ error: { code: 'EVENT_ACTIVE' } });
    const complete = await invoke(`game-nights/${code}/complete`, {
      method: 'POST',
      ...admin(tournament),
      body: {},
    });
    expect(complete.status).toBe(409);
    expect(complete.body).toMatchObject({ error: { code: 'EVENT_ACTIVE' } });
    const editRunning = await eventRoute(code, eventId, '', admin(tournament), { title: 'Late' });
    expect(editRunning.status).toBe(409);
    const deleteRunning = await eventRoute(code, eventId, 'delete', admin(tournament));
    expect(deleteRunning.status).toBe(409);

    const running = await eventFromSnapshot(code, eventId, admin(tournament));
    expect(running.status).toBe('active');
    expect(running.players.map((player) => player.participantId).sort()).toEqual(
      [alex.participantId, bea.participantId].sort(),
    );

    // Rules are the event type's: a player cannot close, a non-player cannot answer.
    const closeByPlayer = await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'close' },
    );
    expect(closeByPlayer.status).toBe(403);
    expect(closeByPlayer.body).toMatchObject({ error: { code: 'ACTION_NOT_ALLOWED' } });
    const outsider = await eventAction(
      code,
      eventId,
      { playerToken: cal.token },
      {
        type: 'answer',
        payload: { text: '4' },
      },
    );
    expect(outsider.status).toBe(403);
    const invalid = await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'dance' },
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ error: { code: 'INVALID_ACTION' } });

    expect(
      (
        await eventAction(
          code,
          eventId,
          { playerToken: alex.token },
          { type: 'answer', payload: { text: '4' } },
        )
      ).status,
    ).toBe(200);
    const last = await eventAction(
      code,
      eventId,
      { playerToken: bea.token },
      {
        type: 'answer',
        payload: { text: '5' },
      },
    );
    expect(last.body.view).toMatchObject({ closed: true, myAnswer: '5', correct: '4' });
    const moved = await eventAction(code, eventId, admin(tournament), { type: 'next' });
    expect(moved.status).toBe(200);
    const early = await eventRoute(code, eventId, 'finish', admin(tournament));
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ error: { code: 'EVENT_NOT_READY' } });
    await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'answer', payload: { text: 'paris ' } },
    );
    await eventAction(code, eventId, admin(tournament), { type: 'close' });

    const finished = await eventRoute(code, eventId, 'finish', admin(tournament));
    expect(finished.status).toBe(200);
    const ledger = await scores(code);
    const entries = ledger.body.entries.filter((entry) => entry.eventId === eventId);
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.participantId === alex.participantId)).toMatchObject({
      source: 'event',
      delta: 2,
      possible: 2,
    });
    expect(entries.find((entry) => entry.participantId === bea.participantId)).toMatchObject({
      delta: 0,
      possible: 2,
    });
    const publicView = await eventFromSnapshot(code, eventId);
    expect(publicView.status).toBe('finished');
    expect(publicView.results?.players[alex.participantId]).toEqual({ points: 2, possible: 2 });
    expect(publicView.view).toBeNull();
    const participants = (await snapshot(code)).body.gameNight.participants;
    expect(participants.find((row) => row.id === alex.participantId)?.score).toBe(2);

    expect((await eventRoute(code, eventId, 'cancel', admin(tournament))).status).toBe(409);
    expect((await eventRoute(code, eventId, 'finish', admin(tournament))).status).toBe(409);

    // Pending events can be duplicated, reordered, and deleted; cancelling scores nothing.
    const copy = await eventRoute<{ event: { id: string; position: number } }>(
      code,
      second.body.event.id,
      'duplicate',
      admin(tournament),
    );
    expect(copy.status).toBe(201);
    expect(copy.body.event.position).toBeGreaterThan(second.body.event.position);
    expect((await eventRoute(code, copy.body.event.id, 'delete', admin(tournament))).status).toBe(
      200,
    );
    await eventRoute(code, second.body.event.id, 'start', admin(tournament));
    expect((await eventRoute(code, second.body.event.id, 'cancel', admin(tournament))).status).toBe(
      200,
    );
    const after = await scores(code);
    expect(
      after.body.entries.filter((entry) => entry.eventId === second.body.event.id),
    ).toHaveLength(0);
  });

  it('refuses starts outside the player and team limits', async () => {
    const tournament = await tournamentWithPlayers(1);
    const code = tournament.spectatorCode;
    const solo = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Solo',
    });
    const refused = await eventRoute(code, solo.body.event.id, 'start', admin(tournament));
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { code: 'PLAYER_LIMIT' } });

    // A phoneless player is not on an individual event that needs phones.
    await invoke(`game-nights/${code}/participants`, {
      method: 'POST',
      ...admin(tournament),
      body: { displayName: `No Phone ${newDeviceId().slice(0, 6)}` },
    });
    const roster =
      (await eventFromSnapshot(code, solo.body.event.id, admin(tournament))).roster ?? [];
    expect(roster.filter((row) => row.playing)).toHaveLength(1);
    expect(roster.some((row) => row.reason === 'no_phone')).toBe(true);
    expect((await eventRoute(code, solo.body.event.id, 'start', admin(tournament))).status).toBe(
      409,
    );

    const team = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice-team',
      title: 'Teams',
    });
    expect(team.status).toBe(201);
    // A team event must be told how many teams to form, within its limits.
    const teamStart = await eventRoute(code, team.body.event.id, 'start', admin(tournament));
    expect(teamStart.status).toBe(400);
    expect(teamStart.body).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    const tooMany = await eventRoute(code, team.body.event.id, 'start', admin(tournament), {
      teamCount: 5,
      placement: 'random',
    });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toMatchObject({ error: { code: 'TEAM_LIMIT' } });
  });

  it('applies thirty simultaneous actions exactly once each, in arrival order', async () => {
    const tournament = await tournamentWithPlayers(31, 'Crowd');
    const code = tournament.spectatorCode;
    const eventId = await startPracticeEvent(tournament);
    const before = await eventView(code, eventId, admin(tournament));
    const base = before.body.version;

    // Thirty players answer at once; one of them sends the same action twice.
    const answering = tournament.players.slice(0, 30);
    const duplicateKey = `dup-${newDeviceId()}`;
    const requests = answering.map((player, index) =>
      eventAction(
        code,
        eventId,
        { playerToken: player.token },
        {
          type: 'answer',
          payload: { text: `answer ${index}` },
          ...(index === 0 ? { idempotencyKey: duplicateKey } : {}),
        },
      ),
    );
    requests.push(
      eventAction(
        code,
        eventId,
        { playerToken: answering[0].token },
        {
          type: 'answer',
          payload: { text: 'answer 0' },
          idempotencyKey: duplicateKey,
        },
      ),
    );
    const results = await Promise.all(requests);
    expect(results.map((result) => result.status)).toEqual(results.map(() => 200));

    // A repeated key (the duplicate, or a request sent again after the server was cut off
    // before answering) is answered with the current state, not its own version. Every
    // request answered on its first attempt with a key nobody else used applied its own
    // action, so those versions are all different.
    const fresh = results.slice(0, 30);
    const versions = results.map((result) => result.body.version);
    expect(versions.every((version) => version > base && version <= base + 30)).toBe(true);
    const ownVersions = fresh
      .slice(1)
      .filter((result) => result.attempts === 1)
      .map((result) => result.body.version);
    expect(new Set(ownVersions).size).toBe(ownVersions.length);
    // Each response was projected right after its action was applied (or, for a repeat, at
    // the moment it was answered): the answers it shows are exactly those applied before
    // it, so the version order is the order of application.
    for (const [index, result] of fresh.entries()) {
      const answered = result.body.view.answeredIds as string[];
      expect(answered).toHaveLength(result.body.version - base);
      expect(answered).toContain(answering[index].participantId);
    }
    const byVersion = [...fresh].sort((a, b) => a.body.version - b.body.version);
    for (let index = 1; index < byVersion.length; index += 1) {
      const earlier = byVersion[index - 1].body.view.answeredIds as string[];
      const later = byVersion[index].body.view.answeredIds as string[];
      expect(earlier.every((id) => later.includes(id))).toBe(true);
    }

    const host = await eventView(code, eventId, admin(tournament));
    expect(host.body.version).toBe(base + 30);
    const answers = host.body.view?.answers as Record<string, string>;
    expect(Object.keys(answers)).toHaveLength(30);
    expect(answers[answering[0].participantId]).toBe('answer 0');
  });

  it('applies a passed deadline through tick within two seconds', async () => {
    const tournament = await tournamentWithPlayers(2);
    const code = tournament.spectatorCode;
    const eventId = await startPracticeEvent(tournament, { secondsPerQuestion: 2 });
    const first = await eventView(code, eventId);
    expect(first.body.wakeAt).not.toBeNull();
    const early = await tickEvent(code, eventId);
    expect(early.body).toEqual({ applied: false, version: first.body.version });

    const deadline = Date.parse(first.body.wakeAt as string);
    await sleep(Math.max(0, deadline - Date.now()) + 50);
    const ticked = await tickEvent(code, eventId);
    expect(ticked.status).toBe(200);
    expect(ticked.body.applied).toBe(true);
    const closed = await eventView(code, eventId);
    expect(closed.body.view).toMatchObject({ closed: true, correct: '4' });
    expect(closed.body.wakeAt).toBeNull();
    expect(Date.now() - deadline).toBeLessThan(2000);

    const repeated = await tickEvent(code, eventId);
    expect(repeated.body).toEqual({ applied: false, version: closed.body.version });
    const late = await eventAction(
      code,
      eventId,
      { playerToken: tournament.players[0].token },
      {
        type: 'answer',
        payload: { text: '4' },
      },
    );
    expect(late.status).toBe(400);
  });

  it('projects state for each role and never leaks private answers', async () => {
    const tournament = await tournamentWithPlayers(3);
    const code = tournament.spectatorCode;
    const [alex, bea] = tournament.players;
    const eventId = await startPracticeEvent(tournament);
    const secret = `Secret-${newDeviceId().slice(0, 8)}`;
    await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'answer', payload: { text: secret } },
    );

    const host = await eventView(code, eventId, admin(tournament));
    expect(host.body.view).toMatchObject({ role: 'host', correct: '4' });
    expect((host.body.view?.answers as Record<string, string>)[alex.participantId]).toBe(secret);

    const own = await eventView(code, eventId, { playerToken: alex.token });
    expect(own.body.view).toMatchObject({ role: 'player', myAnswer: secret, correct: null });
    expect(own.body.view).not.toHaveProperty('answers');

    for (const credentials of [{ playerToken: bea.token }, {}]) {
      const view = await eventView(code, eventId, credentials);
      const snap = await snapshot(code, credentials);
      for (const body of [view.body, snap.body]) {
        const text = JSON.stringify(body);
        expect(text).not.toContain(secret);
        expect(text).not.toContain('"correct":"4"');
      }
      expect(view.body.view?.answeredIds).toEqual([alex.participantId]);
    }
    const viewer = await eventView(code, eventId);
    expect(viewer.body.view).toMatchObject({ role: 'viewer' });
    expect(viewer.body.attention?.participantIds.sort()).toEqual(
      tournament.players
        .map((player) => player.participantId)
        .filter((id) => id !== alex.participantId)
        .sort(),
    );
  });

  it('keeps results for players who leave mid-event and closes on those remaining', async () => {
    const tournament = await tournamentWithPlayers(3);
    const code = tournament.spectatorCode;
    const [alex, bea, cal] = tournament.players;
    const eventId = await startPracticeEvent(tournament, {
      questions: [{ prompt: 'Two plus two?', answer: '4' }],
    });
    await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'answer', payload: { text: '4' } },
    );
    await eventAction(
      code,
      eventId,
      { playerToken: bea.token },
      { type: 'answer', payload: { text: '4' } },
    );

    const away = await invoke(`game-nights/${code}/participants/${alex.participantId}/away`, {
      method: 'POST',
      playerToken: alex.token,
      body: { away: true },
    });
    expect(away.status).toBe(200);
    const removed = await invoke(`game-nights/${code}/participants/${cal.participantId}/remove`, {
      method: 'POST',
      ...admin(tournament),
      body: {},
    });
    expect(removed.status).toBe(200);

    const event = await eventFromSnapshot(code, eventId, admin(tournament));
    const left = Object.fromEntries(
      event.players.map((player) => [player.participantId, player.left]),
    );
    expect(left).toEqual({
      [alex.participantId]: true,
      [bea.participantId]: false,
      [cal.participantId]: true,
    });
    // Cal was the only one still to answer, so the question closed when Cal left.
    expect(event.view).toMatchObject({ closed: true });
    const gone = await eventAction(code, eventId, { playerToken: alex.token }, { type: 'next' });
    expect(gone.status).toBe(403);

    expect((await eventRoute(code, eventId, 'finish', admin(tournament))).status).toBe(200);
    const entries = (await scores(code)).body.entries.filter((entry) => entry.eventId === eventId);
    expect(entries.find((entry) => entry.participantId === alex.participantId)).toMatchObject({
      delta: 1,
      possible: 1,
    });
    expect(entries).toHaveLength(3);
  });

  it('adds late arrivals to a running individual event that allows it', async () => {
    const tournament = await tournamentWithPlayers(2);
    const code = tournament.spectatorCode;
    const eventId = await startPracticeEvent(tournament);
    const late = await checkInOrThrow(code, `Late ${newDeviceId().slice(0, 6)}`);
    const event = await eventFromSnapshot(code, eventId, admin(tournament));
    expect(event.players).toContainEqual(
      expect.objectContaining({ participantId: late.participantId, joinedLate: true, left: false }),
    );
    const answered = await eventAction(
      code,
      eventId,
      { playerToken: late.token },
      {
        type: 'answer',
        payload: { text: '4' },
      },
    );
    expect(answered.status).toBe(200);
    const pending = (await snapshot(code, admin(tournament))).body.gameNight.pending;
    expect(pending?.lateArrivals).toEqual([]);

    // Retrying the same check-in does not add the player twice.
    const retry = await checkIn(
      code,
      { displayName: 'ignored' },
      { token: late.token, deviceId: late.deviceId },
    );
    expect([201, 409]).toContain(retry.status);
    const again = await eventFromSnapshot(code, eventId, admin(tournament));
    expect(
      again.players.filter((player) => player.participantId === late.participantId),
    ).toHaveLength(1);

    await eventAction(code, eventId, admin(tournament), { type: 'close' });
    // The first two players never answered, so finishing needs the host's confirmation.
    const finished = await eventRoute(code, eventId, 'finish', admin(tournament), {
      confirm: true,
    });
    expect(finished.status).toBe(200);
    const closedEvent = await startPracticeEvent(
      tournament,
      {},
      { allowLateJoin: false, title: 'Closed' },
    );
    const outsider = await checkInOrThrow(code, `Later ${newDeviceId().slice(0, 6)}`);
    const closed = await eventFromSnapshot(code, closedEvent, admin(tournament));
    expect(closed.players.map((player) => player.participantId)).not.toContain(
      outsider.participantId,
    );
  });

  it('lets a player who went away return, and warns before finishing without everyone', async () => {
    const tournament = await tournamentWithPlayers(3);
    const code = tournament.spectatorCode;
    const [alex, bea, cal] = tournament.players;
    const eventId = await startPracticeEvent(tournament, {
      questions: [{ prompt: 'Two plus two?', answer: '4' }],
    });
    await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'answer', payload: { text: '4' } },
    );
    const setAway = (away: boolean) =>
      invoke(`game-nights/${code}/participants/${bea.participantId}/away`, {
        method: 'POST',
        playerToken: bea.token,
        body: { away },
      });
    expect((await setAway(true)).status).toBe(200);
    expect(
      (await eventFromSnapshot(code, eventId, admin(tournament))).players.find(
        (player) => player.participantId === bea.participantId,
      ),
    ).toMatchObject({ left: true });
    expect((await setAway(false)).status).toBe(200);
    expect(
      (await eventFromSnapshot(code, eventId, admin(tournament))).players.find(
        (player) => player.participantId === bea.participantId,
      ),
    ).toMatchObject({ left: false });
    const answered = await eventAction(
      code,
      eventId,
      { playerToken: bea.token },
      { type: 'answer', payload: { text: '4' } },
    );
    expect(answered.status).toBe(200);

    await eventAction(code, eventId, admin(tournament), { type: 'close' });
    const warned = await eventRoute(code, eventId, 'finish', admin(tournament));
    expect(warned.status).toBe(409);
    expect(warned.body.error?.code).toBe('FINISH_WARNING');
    const calName = (await snapshot(code)).body.gameNight.participants.find(
      (participant) => participant.id === cal.participantId,
    )?.displayName;
    expect(warned.body.error?.message).toContain(calName);
    expect((await eventFromSnapshot(code, eventId, admin(tournament))).status).toBe('active');

    const finished = await eventRoute(code, eventId, 'finish', admin(tournament), {
      confirm: true,
    });
    expect(finished.status).toBe(200);
    const entries = (await scores(code)).body.entries.filter((entry) => entry.eventId === eventId);
    expect(entries).toHaveLength(3);
    expect(entries.find((entry) => entry.participantId === bea.participantId)).toMatchObject({
      delta: 1,
    });
  });

  it.skipIf(!databaseConfigured)(
    'marks players as having played once they are on a started event',
    async () => {
      const tournament = await tournamentWithPlayers(2);
      await startPracticeEvent(tournament);
      const undo = await invoke(`game-nights/${tournament.spectatorCode}/check-in/undo`, {
        method: 'POST',
        playerToken: tournament.players[0].token,
        body: {},
      });
      expect(undo.status).toBe(409);
      await withDatabase(async (client) => {
        const { rows } = await client.query(
          'select count(*)::int as count from participants where game_night_id = $1 and has_played',
          [tournament.gameNightId],
        );
        expect(rows[0].count).toBe(2);
      });
    },
  );
});

describe.skipIf(!functionsConfigured)('event live updates', () => {
  const clients: ReturnType<typeof createClient>[] = [];
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.removeAllChannels()));
  });

  async function listen(code: string) {
    const client = createClient(
      integrationEnvironment.url as string,
      integrationEnvironment.publishableKey as string,
    );
    clients.push(client);
    const received: Record<string, unknown>[] = [];
    const topic = `game-night:${createHash('sha256').update(code).digest('hex')}`;
    const channel = client.channel(topic, { config: { private: true } });
    channel.on('broadcast', { event: 'state_changed' }, (message) =>
      received.push(message.payload),
    );
    const status = await new Promise<string>((resolve) =>
      channel.subscribe((state) => {
        if (state !== 'CLOSED') resolve(state);
      }),
    );
    return { channel, received, status };
  }

  it('sends one message per change with the version and public view, and none for no change', async () => {
    const tournament = await tournamentWithPlayers(2);
    const code = tournament.spectatorCode;
    const [alex, bea] = tournament.players;
    const eventId = await startPracticeEvent(tournament);
    const listener = await listen(code);
    expect(listener.status).toBe('SUBSCRIBED');
    await sleep(500);

    const answered = await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      {
        type: 'answer',
        payload: { text: 'private text' },
      },
    );
    await sleep(1500);
    const eventMessages = () => listener.received.filter((payload) => payload.scope === 'event');
    expect(eventMessages()).toHaveLength(1);
    expect(eventMessages()[0]).toMatchObject({
      scope: 'event',
      eventId,
      version: answered.body.version,
      public: {
        view: { role: 'viewer', index: 0, answeredIds: [alex.participantId], closed: false },
      },
    });
    // Only the audiences whose own view changed reload: the answerer and the host.
    const changed = eventMessages()[0].changed as string[];
    expect(changed).toEqual(expect.arrayContaining(['host', alex.participantId.slice(0, 8)]));
    expect(changed).not.toContain(bea.participantId.slice(0, 8));
    expect(JSON.stringify(listener.received)).not.toContain('private text');
    // The answer carries the answerer's own view and how it differs from the public one.
    expect(answered.body).toMatchObject({
      audience: alex.participantId,
      privateView: { set: { role: 'player', myAnswer: 'private text' } },
    });

    // Unchanged state: a repeated close, an early tick, a replayed action.
    await eventAction(code, eventId, admin(tournament), { type: 'close' });
    await sleep(1000);
    const count = eventMessages().length;
    await eventAction(code, eventId, admin(tournament), { type: 'close' });
    await tickEvent(code, eventId);
    await sleep(1500);
    expect(eventMessages()).toHaveLength(count);

    // Screens cannot send on the channel.
    const forger = await listen(code);
    await forger.channel.send({
      type: 'broadcast',
      event: 'state_changed',
      payload: { scope: 'all', forged: true },
    });
    await sleep(1500);
    expect(listener.received.some((payload) => payload.forged)).toBe(false);
  });

  it('holds back a change made too soon after the last message, and sends it on request', async () => {
    const tournament = await tournamentWithPlayers(2);
    const code = tournament.spectatorCode;
    const [alex, bea] = tournament.players;
    const eventId = await startPracticeEvent(tournament);
    const listener = await listen(code);
    await sleep(500);
    const eventMessages = () => listener.received.filter((payload) => payload.scope === 'event');

    const first = await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      {
        type: 'answer',
        payload: { text: 'one' },
      },
    );
    const second = await eventAction(
      code,
      eventId,
      { playerToken: bea.token },
      {
        type: 'answer',
        payload: { text: 'two' },
      },
    );
    expect(first.body).toMatchObject({ deferred: false });
    expect(second.body).toMatchObject({ deferred: true, version: first.body.version + 1 });
    await sleep(1000);
    expect(eventMessages().map((message) => message.version)).toEqual([first.body.version]);

    // Asking sends the latest state once; asking again sends nothing more.
    let flushed: { sent: boolean; retryInMs: number | null } = { sent: false, retryInMs: 0 };
    for (let attempt = 0; attempt < 10 && !flushed.sent; attempt += 1) {
      flushed = (
        await invoke<typeof flushed>(`game-nights/${code}/events/${eventId}/flush`, {
          method: 'POST',
        })
      ).body;
      if (!flushed.sent) await sleep(flushed.retryInMs ?? 100);
    }
    expect(flushed.sent).toBe(true);
    const again = await invoke<typeof flushed>(`game-nights/${code}/events/${eventId}/flush`, {
      method: 'POST',
    });
    expect(again.body).toEqual({ sent: false, retryInMs: null });
    await sleep(1000);
    const messages = eventMessages();
    expect(messages.map((message) => message.version)).toEqual([
      first.body.version,
      second.body.version,
    ]);
    expect(messages[1]).toMatchObject({
      since: first.body.version,
      public: { view: { answeredIds: [alex.participantId, bea.participantId].sort() } },
    });
    expect(messages[1].changed).toEqual(
      expect.arrayContaining(['host', bea.participantId.slice(0, 8)]),
    );
    expect(JSON.stringify(messages)).not.toMatch(/"one"|"two"/);
  });
});
