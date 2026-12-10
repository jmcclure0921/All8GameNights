// Who may play in an event, and so score in it, through every way into an event and at every
// status (the rule is `playBlock` in supabase/functions/_shared/events/engine.ts, with
// `mayNotScore` when results are recorded). Each case brings one participant to one entry
// path and asserts they are kept out, or let back in where the rule says so. The host
// changes during a tie are in hosts.test.ts.
import { describe, expect, it } from 'vitest';
import {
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
  withDatabase,
  type CheckedInPlayer,
  type SnapshotEvent,
} from './helpers';
import { databaseConfigured, functionsConfigured } from './setup';

const questions = {
  questions: [{ prompt: 'Two plus two?', answer: '4' }],
  secondsPerQuestion: 60,
};

type Credentials = { adminToken: string } | { playerToken: string };

interface World {
  code: string;
  admin: { adminToken: string };
  /** The admin's own player, checked in from the admin's device; null without one. */
  adminPlayer: string | null;
  players: CheckedInPlayer[];
}

/** A started tournament with four players and, unless left out, the admin's own player. */
async function world(
  options: { teamMode?: 'fixed' | 'random'; teamNameMode?: 'manual' | 'random' } = {},
  adminPlays = true,
): Promise<World> {
  const tournament = await createTournament({
    teamMode: options.teamMode ?? 'random',
    teamNameMode: options.teamNameMode ?? 'random',
  });
  const code = tournament.spectatorCode;
  const admin = { adminToken: tournament.adminToken };
  const adminPlayer = adminPlays ? await checkInAdmin(code, admin) : null;
  const players: CheckedInPlayer[] = [];
  for (const name of ['Ana', 'Ben', 'Cal', 'Dee']) {
    players.push(await checkInOrThrow(code, `${name} ${newDeviceId().slice(0, 6)}`));
  }
  expect((await startTournament(code, tournament.adminToken)).status).toBe(200);
  return { code, admin, adminPlayer, players };
}

async function checkInAdmin(code: string, admin: { adminToken: string }) {
  const checked = await invoke<{ participant: { id: string } }>(`game-nights/${code}/check-in`, {
    method: 'POST',
    adminToken: admin.adminToken,
    body: { displayName: `Admin ${newDeviceId().slice(0, 6)}`, tokenHash: hashToken(newToken()) },
  });
  expect(checked.status).toBe(201);
  return checked.body.participant.id;
}

function asPlayer(player: CheckedInPlayer) {
  return { playerToken: player.token };
}

async function setAway(w: World, participantId: string, away: boolean) {
  const changed = await invoke(`game-nights/${w.code}/participants/${participantId}/away`, {
    method: 'POST',
    adminToken: w.admin.adminToken,
    body: { away },
  });
  expect(changed.status).toBe(200);
}

async function sitOut(w: World, on: boolean) {
  const changed = await invoke(`game-nights/${w.code}/admin/sit-out`, {
    method: 'POST',
    adminToken: w.admin.adminToken,
    body: { sitOut: on },
  });
  expect(changed.status).toBe(200);
}

async function addEvent(
  w: World,
  typeKey: 'practice' | 'practice-team',
  extra: { allowLateJoin?: boolean; config?: Record<string, unknown> } = {},
) {
  const created = await createEvent(w.code, w.admin.adminToken, {
    typeKey,
    title: `Round ${newDeviceId().slice(0, 6)}`,
    allowLateJoin: extra.allowLateJoin,
    config: { ...questions, ...extra.config },
  });
  expect(created.status).toBe(201);
  return created.body.event.id;
}

/** The admin offers hosting to `player`, who accepts (confirming where asked). */
async function handHostingTo(w: World, eventId: string, player: CheckedInPlayer, confirm = false) {
  expect(
    (
      await eventRoute(w.code, eventId, 'host/offer', w.admin, {
        participantId: player.participantId,
      })
    ).status,
  ).toBe(200);
  const accepted = await eventRoute(w.code, eventId, 'host/respond', asPlayer(player), {
    accept: true,
    ...(confirm ? { confirmStopPlaying: true } : {}),
  });
  expect(accepted.status).toBe(200);
}

/** Starts a team event with a random draw of two teams; the draft stays open. */
async function draft(w: World, eventId: string, host: Credentials) {
  const started = await eventRoute(w.code, eventId, 'start', host, {
    teamCount: 2,
    placement: 'random',
  });
  expect(started.status).toBe(200);
}

/** Confirms the draft (random names go straight to the reveal) and begins play. */
async function confirmAndBegin(w: World, eventId: string, host: Credentials) {
  expect((await eventRoute(w.code, eventId, 'teams/confirm', host)).status).toBe(200);
  expect((await eventRoute(w.code, eventId, 'begin', host)).status).toBe(200);
}

async function eventOf(w: World, eventId: string): Promise<SnapshotEvent> {
  const event = (await snapshot(w.code, w.admin)).body.gameNight.events.find(
    (entry) => entry.id === eventId,
  );
  if (!event) throw new Error('The event is missing from the snapshot.');
  return event;
}

/** Whether the participant plays in the running event now (on its roster and not left). */
async function playsIn(w: World, eventId: string, participantId: string) {
  return (await eventOf(w, eventId)).players.some(
    (row) => row.participantId === participantId && !row.left,
  );
}

/** The players in the team draft, as its host sees them (nobody else is shown the draft). */
async function draftMembers(w: World, eventId: string, host: Credentials) {
  const event = (await snapshot(w.code, host)).body.gameNight.events.find(
    (entry) => entry.id === eventId,
  );
  const members = (event?.teamSet?.teams ?? []).flatMap((team) => team.memberIds);
  expect(members.length).toBeGreaterThan(0);
  return members;
}

/**
 * Hands the event to the last player, who confirms giving up their own place, so the admin
 * does not host it: where the event type's host cannot play, a hosting admin never plays.
 */
async function aPlayerHosts(w: World, eventId: string) {
  const host = w.players[w.players.length - 1];
  await handHostingTo(w, eventId, host, true);
  return asPlayer(host);
}

/** Closes the question and finishes the event as `host`; resolves with the score entries. */
async function finish(w: World, eventId: string, host: Credentials) {
  await eventAction(w.code, eventId, host, { type: 'close' });
  const finished = await eventRoute<{ status: string }>(w.code, eventId, 'finish', host, {
    confirm: true,
  });
  expect(finished.status).toBe(200);
  expect(finished.body.status).toBe('finished');
  return (await scores(w.code)).body.entries.filter((entry) => entry.eventId === eventId);
}

function scored(entries: { participantId: string }[], participantId: string) {
  return entries.some((entry) => entry.participantId === participantId);
}

interface Case {
  status: 'pending' | 'forming' | 'naming' | 'active' | 'tiebreak' | 'finished';
  path: string;
  who: string;
  run(): Promise<void>;
  needsDatabase?: boolean;
}

const cases: Case[] = [
  {
    status: 'pending',
    path: 'roster at the start',
    who: 'a player who took over hosting while away and came back',
    async run() {
      const w = await world();
      const [host] = w.players;
      const eventId = await addEvent(w, 'practice-team');
      await setAway(w, host.participantId, true);
      await handHostingTo(w, eventId, host);
      await setAway(w, host.participantId, false);
      const roster = (await snapshot(w.code, asPlayer(host))).body.gameNight.events.find(
        (entry) => entry.id === eventId,
      )?.roster;
      expect(roster?.find((row) => row.participantId === host.participantId)).toMatchObject({
        playing: false,
        reason: 'barred',
      });
      await draft(w, eventId, asPlayer(host));
      expect(await draftMembers(w, eventId, asPlayer(host))).not.toContain(host.participantId);
      await confirmAndBegin(w, eventId, asPlayer(host));
      expect(await playsIn(w, eventId, host.participantId)).toBe(false);
      expect(scored(await finish(w, eventId, asPlayer(host)), host.participantId)).toBe(false);
    },
  },
  {
    status: 'pending',
    path: 'roster at the start',
    who: 'the admin sitting out',
    async run() {
      const w = await world();
      await sitOut(w, true);
      const eventId = await addEvent(w, 'practice');
      expect((await eventRoute(w.code, eventId, 'start', w.admin)).status).toBe(200);
      expect(await playsIn(w, eventId, w.adminPlayer!)).toBe(false);
      expect(scored(await finish(w, eventId, w.admin), w.adminPlayer!)).toBe(false);
    },
  },
  {
    status: 'pending',
    path: 'roster at the start',
    who: 'a player left out of the event',
    async run() {
      const w = await world();
      const [left] = w.players;
      const eventId = await addEvent(w, 'practice');
      const excluded = await eventRoute(w.code, eventId, 'excluded', w.admin, {
        participantIds: [left.participantId],
      });
      expect(excluded.status).toBe(200);
      expect((await eventRoute(w.code, eventId, 'start', w.admin)).status).toBe(200);
      expect(await playsIn(w, eventId, left.participantId)).toBe(false);
    },
  },
  {
    status: 'pending',
    path: 'hosting handed on before the start',
    who: 'a host who never stopped playing by confirmation (plays again)',
    async run() {
      const w = await world();
      const [first, second] = w.players;
      const eventId = await addEvent(w, 'practice-team');
      await setAway(w, first.participantId, true);
      await handHostingTo(w, eventId, first);
      await setAway(w, first.participantId, false);
      // Hosting moves on to a second player, who confirms giving up their own place.
      await handHostingTo(w, eventId, second, true);
      await draft(w, eventId, asPlayer(second));
      const members = await draftMembers(w, eventId, asPlayer(second));
      expect(members).toContain(first.participantId);
      expect(members).not.toContain(second.participantId);
    },
  },
  {
    status: 'pending',
    path: 'hosting taken back before the start',
    who: 'a host who stopped playing by confirmation (stays out)',
    async run() {
      const w = await world();
      const [host] = w.players;
      const eventId = await addEvent(w, 'practice-team');
      await handHostingTo(w, eventId, host, true);
      // The admin takes hosting back; the admin's own player confirms giving up their place.
      const reclaimed = await eventRoute(w.code, eventId, 'host/reclaim', w.admin, {
        confirmStopPlaying: true,
      });
      expect(reclaimed.status).toBe(200);
      await draft(w, eventId, w.admin);
      const members = await draftMembers(w, eventId, w.admin);
      expect(members).not.toContain(host.participantId);
      expect(members).not.toContain(w.adminPlayer);
    },
  },
  {
    status: 'forming',
    path: 'return from away during the draft',
    who: 'the admin sitting out',
    async run() {
      const w = await world();
      await sitOut(w, true);
      await setAway(w, w.adminPlayer!, true);
      const eventId = await addEvent(w, 'practice-team');
      const host = await aPlayerHosts(w, eventId);
      await draft(w, eventId, host);
      await setAway(w, w.adminPlayer!, false);
      expect(await draftMembers(w, eventId, host)).not.toContain(w.adminPlayer);
      await confirmAndBegin(w, eventId, host);
      expect(await playsIn(w, eventId, w.adminPlayer!)).toBe(false);
    },
  },
  {
    status: 'forming',
    path: 'check-in during the draft',
    who: 'the admin sitting out',
    async run() {
      const w = await world({}, false);
      await sitOut(w, true);
      const eventId = await addEvent(w, 'practice-team');
      const host = await aPlayerHosts(w, eventId);
      await draft(w, eventId, host);
      const adminPlayer = await checkInAdmin(w.code, w.admin);
      expect(await draftMembers(w, eventId, host)).not.toContain(adminPlayer);
    },
  },
  {
    status: 'forming',
    path: 'return from away during the draft',
    who: 'a player who took over hosting while away',
    async run() {
      const w = await world();
      const [host] = w.players;
      await setAway(w, host.participantId, true);
      const eventId = await addEvent(w, 'practice-team');
      await draft(w, eventId, w.admin);
      await handHostingTo(w, eventId, host);
      await setAway(w, host.participantId, false);
      expect(await draftMembers(w, eventId, asPlayer(host))).not.toContain(host.participantId);
    },
  },
  {
    status: 'naming',
    path: 'begin after naming',
    who: 'the admin who chose to sit out while the teams were named',
    async run() {
      const w = await world({ teamNameMode: 'manual' });
      const eventId = await addEvent(w, 'practice-team');
      const host = await aPlayerHosts(w, eventId);
      await draft(w, eventId, host);
      expect(await draftMembers(w, eventId, host)).toContain(w.adminPlayer);
      expect((await eventRoute(w.code, eventId, 'teams/confirm', host)).status).toBe(200);
      await sitOut(w, true);
      expect((await eventRoute(w.code, eventId, 'naming/close', host)).status).toBe(200);
      expect((await eventRoute(w.code, eventId, 'begin', host)).status).toBe(200);
      expect(await playsIn(w, eventId, w.adminPlayer!)).toBe(false);
      expect(scored(await finish(w, eventId, host), w.adminPlayer!)).toBe(false);
    },
  },
  {
    status: 'naming',
    path: 'begin after naming',
    who: 'a team member who took over hosting by confirmation',
    async run() {
      const w = await world({ teamNameMode: 'manual' });
      const [host] = w.players;
      const eventId = await addEvent(w, 'practice-team');
      await draft(w, eventId, w.admin);
      expect((await eventRoute(w.code, eventId, 'teams/confirm', w.admin)).status).toBe(200);
      await handHostingTo(w, eventId, host, true);
      expect((await eventRoute(w.code, eventId, 'naming/close', asPlayer(host))).status).toBe(200);
      expect((await eventRoute(w.code, eventId, 'begin', asPlayer(host))).status).toBe(200);
      expect(await playsIn(w, eventId, host.participantId)).toBe(false);
    },
  },
  {
    status: 'active',
    path: 'late arrival placed on a team',
    who: 'a player who took over hosting while away',
    async run() {
      const w = await world();
      const [host] = w.players;
      await setAway(w, host.participantId, true);
      const eventId = await addEvent(w, 'practice-team', { allowLateJoin: true });
      await draft(w, eventId, w.admin);
      await confirmAndBegin(w, eventId, w.admin);
      await handHostingTo(w, eventId, host);
      await setAway(w, host.participantId, false);
      const pending = (await snapshot(w.code, asPlayer(host))).body.gameNight.pending;
      expect(pending?.lateArrivals ?? []).not.toContain(host.participantId);
      const event = await eventOf(w, eventId);
      const placed = await eventRoute(w.code, eventId, 'players', asPlayer(host), {
        participantId: host.participantId,
        teamId: event.teams[0].id,
      });
      expect(placed.status).toBe(409);
      expect(await playsIn(w, eventId, host.participantId)).toBe(false);
    },
  },
  {
    status: 'active',
    path: 'late arrival joining an individual event',
    who: 'the admin sitting out',
    async run() {
      const w = await world();
      await sitOut(w, true);
      await setAway(w, w.adminPlayer!, true);
      const eventId = await addEvent(w, 'practice', { allowLateJoin: true });
      expect((await eventRoute(w.code, eventId, 'start', w.admin)).status).toBe(200);
      await setAway(w, w.adminPlayer!, false);
      expect(await playsIn(w, eventId, w.adminPlayer!)).toBe(false);
    },
  },
  {
    status: 'active',
    path: 'return from away',
    who: 'a player who took over hosting while away',
    async run() {
      const w = await world();
      const [host] = w.players;
      const eventId = await addEvent(w, 'practice-team');
      await draft(w, eventId, w.admin);
      await confirmAndBegin(w, eventId, w.admin);
      expect(await playsIn(w, eventId, host.participantId)).toBe(true);
      await setAway(w, host.participantId, true);
      await handHostingTo(w, eventId, host);
      await setAway(w, host.participantId, false);
      expect(await playsIn(w, eventId, host.participantId)).toBe(false);
      expect(scored(await finish(w, eventId, asPlayer(host)), host.participantId)).toBe(false);
    },
  },
  {
    status: 'active',
    path: 'start with fixed teams',
    who: 'the admin sitting out',
    async run() {
      const w = await world({ teamMode: 'fixed' });
      const first = await addEvent(w, 'practice-team');
      const firstHost = await aPlayerHosts(w, first);
      await draft(w, first, firstHost);
      await confirmAndBegin(w, first, firstHost);
      expect(await playsIn(w, first, w.adminPlayer!)).toBe(true);
      await finish(w, first, firstHost);
      await sitOut(w, true);
      const second = await addEvent(w, 'practice-team');
      const host = await aPlayerHosts(w, second);
      const started = await eventRoute<{ status: string }>(w.code, second, 'start', host, {});
      expect(started.body.status).toBe('active');
      expect(await playsIn(w, second, w.adminPlayer!)).toBe(false);
    },
  },
  {
    status: 'tiebreak',
    path: 'tie-breaker roster',
    who: 'a tied player who took over hosting during the tie',
    async run() {
      const w = await world({}, false);
      const [host, partner, rival, other] = w.players;
      const eventId = await addEvent(w, 'practice-team', { config: { breakTies: true } });
      const started = await eventRoute(w.code, eventId, 'start', w.admin, {
        teamCount: 2,
        placement: 'assigned',
        assignments: {
          [host.participantId]: 0,
          [partner.participantId]: 0,
          [rival.participantId]: 1,
          [other.participantId]: 1,
        },
      });
      expect(started.status).toBe(200);
      await confirmAndBegin(w, eventId, w.admin);
      for (const player of [partner, rival]) {
        await eventAction(w.code, eventId, asPlayer(player), {
          type: 'answer',
          payload: { text: '4' },
        });
      }
      await eventAction(w.code, eventId, w.admin, { type: 'close' });
      const tied = await eventRoute<{ status: string }>(w.code, eventId, 'finish', w.admin, {
        confirm: true,
      });
      expect(tied.body.status).toBe('tiebreak');
      await handHostingTo(w, eventId, host, true);
      const breaker = await eventRoute<{ tiebreakEventId: string }>(
        w.code,
        eventId,
        'tiebreak',
        asPlayer(host),
        { group: 0, typeKey: 'host-decides' },
      );
      expect(breaker.status).toBe(200);
      const child = await eventOf(w, breaker.body.tiebreakEventId);
      expect(child.players.map((row) => row.participantId)).not.toContain(host.participantId);
      expect(child.players.map((row) => row.participantId)).toContain(partner.participantId);
    },
  },
  {
    status: 'finished',
    path: 'results recorded (last line of defence)',
    who: 'the current host, even with a player row an earlier path let in',
    needsDatabase: true,
    async run() {
      const w = await world();
      const [host, teammate] = w.players;
      await setAway(w, host.participantId, true);
      const eventId = await addEvent(w, 'practice-team');
      await draft(w, eventId, w.admin);
      await confirmAndBegin(w, eventId, w.admin);
      await handHostingTo(w, eventId, host);
      // Simulates a way in that forgot the rule: the host plays on a team, not barred.
      await withDatabase((client) =>
        client.query(
          `insert into public.event_players (event_id, game_night_id, participant_id, team_id)
           select event_id, game_night_id, $2, team_id from public.event_players
           where event_id = $1 and participant_id = $3`,
          [eventId, host.participantId, teammate.participantId],
        ),
      );
      expect(await playsIn(w, eventId, host.participantId)).toBe(true);
      const entries = await finish(w, eventId, asPlayer(host));
      expect(scored(entries, host.participantId)).toBe(false);
      expect(scored(entries, teammate.participantId)).toBe(true);
    },
  },
];

const row = (entry: Case) => [entry.status, entry.path, entry.who, entry] as const;

describe.skipIf(!functionsConfigured)('who may play in and score from an event', () => {
  it.each(cases.filter((entry) => !entry.needsDatabase).map(row))(
    '%s, %s: %s',
    async (_status, _path, _who, entry) => entry.run(),
    60_000,
  );
});

describe.skipIf(!databaseConfigured)('who may score, with a row written directly', () => {
  it.each(cases.filter((entry) => entry.needsDatabase).map(row))(
    '%s, %s: %s',
    async (_status, _path, _who, entry) => entry.run(),
    60_000,
  );
});
