// Challenges against the real stack: the equipment list beside the library, the carry-over
// of the original eight challenges, who may do what, one clock from a burst of Start
// presses, time limits applied by the tick, nothing undealt in any view, usage and points
// at finish and cancel, and thirty phones following many clocks at once. Every challenge
// here is original sample text made up for the test.
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createEvent,
  eventAction,
  eventRoute,
  eventView,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  scores,
  tickEvent,
  tournamentWithPlayers,
  type CheckedInPlayer,
} from './helpers';
import { createScratchDatabase } from './migrations';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

type Credentials = { adminToken: string } | { playerToken: string } | Record<string, never>;

interface ChallengeData {
  name: string;
  instructions: string;
  form: 'solo' | 'matched';
  sideSize: number | null;
  equipment: string[];
  attempts: number;
  passesNeeded: number;
  timeLimitSeconds: number | null;
}

interface LibraryItem {
  id: string;
  data: ChallengeData;
  used: boolean;
  archived: boolean;
}

interface ListRecord {
  key: string;
  name: string;
  maxLength: number;
  names: { name: string; usedBy: number }[];
}

interface ChallengeWire {
  holder: string;
  name: string;
  side: number;
  phase: string;
  clock?: { deadline: number | null; timedOut: boolean };
  played?: { passed: boolean | null }[];
  result?: { passed: boolean };
  opponents?: string[];
}

interface View {
  open: boolean;
  players: { id: string; teamId: string | null }[];
  teams: { id: string; passed: number; recorded: number }[];
  challenges: ChallengeWire[];
  without: string[];
  host?: unknown;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const tag = () => randomBytes(3).toString('hex');

async function libraryToken() {
  const token = newToken();
  const opened = await invoke('library/session', {
    method: 'POST',
    body: { pin: integrationEnvironment.organiserPin, tokenHash: hashToken(token) },
  });
  expect(opened.status).toBe(201);
  return token;
}

function library<T>(route: string, token: string, body?: unknown) {
  return invoke<T & { error?: { code: string; message: string } }>(`library/challenges/${route}`, {
    libraryToken: token,
    ...(body === undefined ? {} : { method: 'POST', body }),
  });
}

async function libraryState(token: string) {
  const listed = await library<{ items: LibraryItem[]; lists: ListRecord[] }>('items', token);
  expect(listed.status).toBe(200);
  return listed.body;
}

function challenge(name: string, extra: Partial<ChallengeData> = {}): ChallengeData {
  return {
    name,
    instructions: `Sample instructions for ${name}.`,
    form: 'solo',
    sideSize: null,
    equipment: [],
    attempts: 1,
    passesNeeded: 1,
    timeLimitSeconds: null,
    ...extra,
  };
}

/** Challenges this file added, archived at the end so later runs do not deal them. */
const madeHere: { token: string | null; ids: string[] } = { token: null, ids: [] };

async function addChallenges(token: string, items: ChallengeData[]) {
  madeHere.token ??= token;
  const ids: string[] = [];
  for (const data of items) {
    const added = await library<{ item: { id: string } }>('items', token, { data });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    ids.push(added.body.item.id);
    madeHere.ids.push(added.body.item.id);
  }
  return ids;
}

afterAll(async () => {
  const token = madeHere.token;
  if (!token) return;
  await Promise.all(
    madeHere.ids.map((id) => library(`items/${id}/archive`, token, {}).catch(() => undefined)),
  );
}, 60_000);

/**
 * Creates and starts a Challenges event dealing only `keep` (every other challenge in the
 * shared library is left out), with players placed in teams by turn.
 */
async function startChallenges(
  tournament: { spectatorCode: string; adminToken: string; players: CheckedInPlayer[] },
  token: string,
  keep: string[],
  options: { teamCount: number; title: string },
) {
  const code = tournament.spectatorCode;
  const host = { adminToken: tournament.adminToken };
  const created = await createEvent(code, tournament.adminToken, {
    typeKey: 'challenges',
    title: options.title,
    config: { passPoints: 100, teamBonus: 100, defaultTimeLimitSeconds: 60 },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const eventId = created.body.event.id;
  const { items } = await libraryState(token);
  const leftOut = items
    .filter((item) => !item.archived && !keep.includes(item.id))
    .map((item) => item.id);
  const saved = await eventRoute(code, eventId, 'setup', host, { setup: { leftOut } });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const assignments = Object.fromEntries(
    tournament.players.map((player, index) => [player.participantId, index % options.teamCount]),
  );
  const started = await eventRoute(code, eventId, 'start', host, {
    teamCount: options.teamCount,
    placement: 'assigned',
    assignments,
  });
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const confirmed = await eventRoute<{ stage: string }>(code, eventId, 'teams/confirm', host);
  expect(confirmed.status).toBe(200);
  if (confirmed.body.stage === 'naming') {
    expect((await eventRoute(code, eventId, 'naming/close', host)).status).toBe(200);
  }
  const begun = await eventRoute(code, eventId, 'begin', host);
  expect(begun.status, JSON.stringify(begun.body)).toBe(200);
  return eventId;
}

async function viewOf(code: string, eventId: string, credentials: Credentials = {}) {
  const result = await eventView(code, eventId, credentials);
  expect(result.status).toBe(200);
  return result.body.view as unknown as View;
}

function act(
  code: string,
  eventId: string,
  credentials: Credentials,
  type: string,
  payload: unknown = {},
) {
  return eventAction(code, eventId, credentials, { type, payload });
}

async function ok(
  code: string,
  eventId: string,
  credentials: Credentials,
  type: string,
  payload: unknown = {},
) {
  const result = await act(code, eventId, credentials, type, payload);
  expect(result.status, `${type}: ${JSON.stringify(result.body)}`).toBe(200);
  return result.body.view as unknown as View;
}

describe.skipIf(!functionsConfigured)('challenges library', () => {
  it('keeps an equipment list: respells and adds names on save, renames, merges and removes', async () => {
    const token = await libraryToken();
    const t = tag();
    const kazoo = `Kazoo ${t}`;
    const bell = `Bell ${t}`;
    const spare = `Spare ${t}`;
    const equipment = (lists: ListRecord[]) => lists.find((list) => list.key === 'equipment')!;
    const named = (lists: ListRecord[], name: string) =>
      equipment(lists).names.find((entry) => entry.name === name);

    const added = await library<{ lists: ListRecord[] }>('lists/equipment', token, { add: kazoo });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect(named(added.body.lists, kazoo)).toEqual({ name: kazoo, usedBy: 0 });
    const twice = await library('lists/equipment', token, { add: `  kazoo   ${t} ` });
    expect(twice.status).toBe(409);

    // Saving respells a known name and adds an unknown one.
    const [itemId] = await addChallenges(token, [
      challenge(`Tune Relay ${t}`, { equipment: [`KAZOO ${t}`, bell] }),
    ]);
    let state = await libraryState(token);
    expect(state.items.find((item) => item.id === itemId)?.data.equipment).toEqual([kazoo, bell]);
    expect(named(state.lists, kazoo)?.usedBy).toBe(1);
    expect(named(state.lists, bell)?.usedBy).toBe(1);

    const needed = await library('lists/equipment', token, { remove: bell });
    expect(needed.status).toBe(409);
    expect(needed.body.error?.message).toContain('1 item uses it');

    // Merging the kazoo into the bell rewrites the challenge, keeping one bell.
    const merged = await library<{ lists: ListRecord[] }>('lists/equipment', token, {
      rename: kazoo,
      to: bell.toUpperCase(),
    });
    expect(merged.status, JSON.stringify(merged.body)).toBe(200);
    expect(named(merged.body.lists, kazoo)).toBeUndefined();
    expect(named(merged.body.lists, bell)?.usedBy).toBe(1);
    state = await libraryState(token);
    expect(state.items.find((item) => item.id === itemId)?.data.equipment).toEqual([bell]);

    expect((await library('lists/equipment', token, { add: spare })).status).toBe(200);
    const removed = await library<{ lists: ListRecord[] }>('lists/equipment', token, {
      remove: spare,
    });
    expect(removed.status).toBe(200);
    expect(named(removed.body.lists, spare)).toBeUndefined();
    expect((await library('lists/nothing', token, { add: 'x' })).status).toBe(404);

    // Tidy up: the unused challenge goes, then its name.
    expect((await library(`items/${itemId}/delete`, token, {})).status).toBe(200);
    expect((await library('lists/equipment', token, { remove: bell })).status).toBe(200);
  });

  it('previews pasted lines with the equipment names they would add', async () => {
    const token = await libraryToken();
    const t = tag();
    const drum = `Drum ${t}`;
    const preview = await library<{
      results: { status: string; reason?: string; newNames?: Record<string, string[]> }[];
      saved: number;
    }>('import', token, {
      dryRun: true,
      lines: [
        `Drum Roll ${t}|solo|1:30|2 of 3|${drum}|Keep a steady beat.`,
        `Drum Duel ${t}|1v1||| drum ${t} |Match the other drummer.`,
        `Drum Roll ${t}|solo||||Again.`,
        `Bad Form ${t}|2v3||||Uneven.`,
      ],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const [first, second, duplicate, bad] = preview.body.results;
    expect(first).toMatchObject({ status: 'new', newNames: { equipment: [drum] } });
    expect(second.status).toBe('new');
    expect(second.newNames).toBeUndefined();
    expect(duplicate).toMatchObject({ status: 'refused' });
    expect(duplicate.reason).toContain('Duplicate');
    expect(bad.status).toBe('invalid');
    expect(preview.body.saved).toBe(0);
    const state = await libraryState(token);
    expect(
      state.lists.find((list) => list.key === 'equipment')!.names.some((n) => n.name === drum),
    ).toBe(false);
  });
});

describe.skipIf(!databaseConfigured)('challenges carry-over migration', () => {
  it('carries the eight original challenges into the library once', async () => {
    const scratch = await createScratchDatabase(integrationEnvironment.databaseUrl!);
    try {
      await scratch.migrateThrough(19);
      await scratch.client.query(`
        update public.challenges set enabled = false where name = 'Low-Level Victory';
        insert into public.library_items (type_key, data)
        values ('challenges', '{"name": "speedrun  sprint", "instructions": "Kept."}');
      `);
      await scratch.migrateThrough(20);
      const sql = readFileSync(
        path.resolve(process.cwd(), 'supabase/migrations/020_challenges_library.sql'),
        'utf8',
      );
      await scratch.client.query(sql);
      const { rows } = await scratch.client.query<{
        data: ChallengeData;
        archived: boolean;
      }>(
        `select data, archived_at is not null as archived from public.library_items
         where type_key = 'challenges' order by data ->> 'name'`,
      );
      expect(rows).toHaveLength(8);
      const byName = new Map(rows.map((row) => [row.data.name, row]));
      expect(byName.get('speedrun  sprint')?.data.instructions).toBe('Kept.');
      expect(byName.has('Speedrun Sprint')).toBe(false);
      expect(byName.get('Mirror Match')?.data).toMatchObject({ form: 'matched', sideSize: 1 });
      expect(byName.get('No-HUD Run')?.data).toMatchObject({
        form: 'solo',
        sideSize: null,
        equipment: [],
        attempts: 1,
        passesNeeded: 1,
        timeLimitSeconds: null,
      });
      expect(byName.get('Low-Level Victory')?.archived).toBe(true);
      expect(byName.get('No-HUD Run')?.archived).toBe(false);
      // The old table is left as it was.
      const old = await scratch.client.query('select count(*)::int as n from public.challenges');
      expect(old.rows[0].n).toBe(8);
    } finally {
      await scratch.drop();
    }
  });
});

describe.skipIf(!functionsConfigured)('challenges event', () => {
  it('enforces who may do what, keeps one clock per burst, applies time limits, and records usage at finish', async () => {
    const token = await libraryToken();
    const t = tag();
    const names = Array.from({ length: 6 }, (_, index) => `Quick Feat ${index + 1} ${t}`);
    const ids = await addChallenges(
      token,
      names.map((name) => challenge(name, { timeLimitSeconds: 5 })),
    );
    const tournament = await tournamentWithPlayers(4, 'Doer', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const admin = { adminToken: tournament.adminToken };
    const eventId = await startChallenges(tournament, token, ids, {
      teamCount: 2,
      title: 'Feats',
    });
    const [a, b, teammate, other] = [0, 1, 2, 3].map((index) => tournament.players[index]);
    // Teams by turn: a and teammate (0, 2) are together, b and other (1, 3) together.
    const as = (player: CheckedInPlayer) => ({ playerToken: player.token });

    // Nothing undealt reaches any view; the host alone has the host block.
    const first = await viewOf(code, eventId, admin);
    const dealt = new Set(first.challenges.map((entry) => entry.name));
    expect(dealt.size).toBe(4);
    const undealt = names.filter((name) => !dealt.has(name));
    expect(undealt).toHaveLength(2);
    for (const credentials of [{}, admin, ...tournament.players.map(as)] as Credentials[]) {
      const view = await viewOf(code, eventId, credentials);
      const text = JSON.stringify(view);
      for (const name of undealt) expect(text).not.toContain(name);
      for (const id of ids) expect(text).not.toContain(id);
      expect('host' in view).toBe(credentials === admin);
    }

    // Before play opens nobody starts.
    const early = await act(code, eventId, as(a), 'start');
    expect(early.status).toBe(403);
    expect(early.body.error?.message).toBe('Play has not opened yet.');
    await ok(code, eventId, admin, 'openPlay');

    // Who may do what (SC-006).
    const refused = async (credentials: Credentials, type: string, payload: unknown = {}) => {
      const result = await act(code, eventId, credentials, type, payload);
      expect(result.status, `${type} ${JSON.stringify(result.body)}`).not.toBe(200);
      return (result.body as { error?: { message: string } }).error?.message;
    };
    expect(await refused({}, 'start', { holder: a.participantId })).toBeDefined();
    expect(await refused(as(a), 'openPlay')).toBe('Only the host can do that.');
    expect(await refused(as(a), 'setResult', { holder: b.participantId, passed: true })).toBe(
      'Only the host can do that.',
    );
    expect(await refused(as(teammate), 'start', { holder: a.participantId })).toBe(
      'That is not yours to do.',
    );
    expect(await refused(as(other), 'start', { holder: a.participantId })).toBe(
      'That is not yours to do.',
    );
    await ok(code, eventId, as(a), 'start');
    expect(await refused(as(other), 'done', { holder: a.participantId })).toBe(
      'That is not yours to do.',
    );
    await ok(code, eventId, as(teammate), 'done', { holder: a.participantId });
    expect(await refused(as(teammate), 'outcome', { holder: a.participantId, passed: true })).toBe(
      'That is not yours to do.',
    );
    let view = await ok(code, eventId, as(a), 'outcome', { passed: true });
    const ofA = view.challenges.find((entry) => entry.holder === a.participantId)!;
    expect(ofA.phase).toBe('done');
    expect(ofA.result?.passed).toBe(true);
    view = await ok(code, eventId, admin, 'setResult', { holder: a.participantId, passed: false });
    expect(view.challenges.find((entry) => entry.holder === a.participantId)?.result?.passed).toBe(
      false,
    );

    // Twenty Start presses at once leave one clock (SC-005).
    const presses = await Promise.all(
      Array.from({ length: 20 }, () => act(code, eventId, as(b), 'start')),
    );
    expect(presses.filter((result) => result.status === 200)).toHaveLength(1);
    expect(presses.every((result) => [200, 403, 409].includes(result.status))).toBe(true);
    view = await viewOf(code, eventId);
    const ofB = view.challenges.find((entry) => entry.holder === b.participantId)!;
    expect(ofB.phase).toBe('running');
    const deadline = ofB.clock!.deadline!;

    // The time limit is applied by the tick within two seconds, with no result recorded.
    await sleep(Math.max(0, deadline - Date.now()) + 300);
    const ticked = await tickEvent(code, eventId);
    expect(ticked.status).toBe(200);
    view = await viewOf(code, eventId);
    const seenAt = Date.now();
    const out = view.challenges.find((entry) => entry.holder === b.participantId)!;
    expect(out.phase).toBe('stopped');
    expect(out.clock?.timedOut).toBe(true);
    expect(out.result).toBeUndefined();
    expect(seenAt - deadline).toBeLessThan(2000);

    // Finishing with challenges unplayed warns first.
    const warned = await eventRoute(code, eventId, 'finish', admin, {});
    expect(warned.status).toBe(409);
    expect(warned.body.error?.code).toBe('FINISH_WARNING');
    const finished = await eventRoute(code, eventId, 'finish', admin, { confirm: true });
    expect(finished.status, JSON.stringify(finished.body)).toBe(200);

    const used = new Map((await libraryState(token)).items.map((item) => [item.id, item.used]));
    const started = new Set([ofA.name, ofB.name]);
    names.forEach((name, index) => {
      expect(used.get(ids[index]), name).toBe(started.has(name));
    });
    const entries = (await scores(code)).body.entries.filter((e) => e.eventId === eventId);
    expect(entries.find((e) => e.participantId === a.participantId)).toMatchObject({
      delta: 0,
      possible: 100,
    });
  }, 120_000);

  it('gives no points entry to a player without a challenge, and marks only started ones used on cancel', async () => {
    const token = await libraryToken();
    const t = tag();
    // Five players in three teams by turn: two, two and one. A two-a-side challenge is
    // playable by the teams of two only, so the player on their own has none.
    const ids = await addChallenges(token, [
      challenge(`Pair Hop ${t}`, { form: 'matched', sideSize: 2 }),
    ]);
    const tournament = await tournamentWithPlayers(5, 'Hopper', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const admin = { adminToken: tournament.adminToken };
    let eventId = await startChallenges(tournament, token, ids, { teamCount: 3, title: 'Hops' });
    let view = await ok(code, eventId, admin, 'openPlay');
    const alone = tournament.players[2].participantId;
    expect(view.without).toEqual([alone]);
    expect(view.challenges).toHaveLength(4);
    // The host records one result; only the players it scores for get a points entry.
    const scored = view.challenges.find(
      (entry) => entry.holder === tournament.players[0].participantId,
    )!;
    await ok(code, eventId, admin, 'setResult', { holder: scored.holder, passed: true });
    expect((await eventRoute(code, eventId, 'finish', admin, { confirm: true })).status).toBe(200);
    const entries = (await scores(code)).body.entries.filter((e) => e.eventId === eventId);
    expect(entries.some((e) => e.participantId === alone)).toBe(false);
    expect(entries.find((e) => e.participantId === scored.holder)).toMatchObject({
      delta: 100,
      possible: 100,
    });
    // Their teammate shares the team bonus; the other team recorded nothing, so has nothing.
    expect(
      entries.find((e) => e.participantId === tournament.players[3].participantId),
    ).toMatchObject({
      delta: 100,
      possible: 100,
    });
    for (const index of [1, 4]) {
      expect(entries.some((e) => e.participantId === tournament.players[index].participantId)).toBe(
        false,
      );
    }

    // A second game, cancelled after one clock started.
    const more = await addChallenges(token, [
      challenge(`Side Step ${t}`),
      challenge(`Back Step ${t}`),
      challenge(`Toe Step ${t}`),
    ]);
    eventId = await startChallenges(tournament, token, more, { teamCount: 2, title: 'Steps' });
    view = await ok(code, eventId, admin, 'openPlay');
    const starter = view.challenges[0];
    const starterPlayer = tournament.players.find((p) => p.participantId === starter.holder)!;
    await ok(code, eventId, { playerToken: starterPlayer.token }, 'start');
    expect((await eventRoute(code, eventId, 'cancel', admin)).status).toBe(200);
    const items = new Map((await libraryState(token)).items.map((item) => [item.id, item]));
    for (const id of more) {
      expect(items.get(id)?.used, items.get(id)?.data.name).toBe(
        items.get(id)?.data.name === starter.name,
      );
    }
  }, 120_000);
});

// ---- Thirty phones, many clocks -------------------------------------------------------

const PHONES = 30;
/** As the app: how long before a phone reloads its view, and asks for a held-back message. */
const VIEW_DEBOUNCE_MS = 60;
const FLUSH_AFTER_MS = 550;
/** The longest the server waits between two live messages for one event (engine.ts). */
const PACE_LIMIT_MS = 5000;

interface Sighting {
  at: number;
  version: number;
}

interface Phone {
  player: CheckedInPlayer;
  channel: RealtimeChannel;
  messages: Sighting[];
  views: Sighting[];
  held: number;
  reloads: number;
  flushes: number;
  duplicates: number;
  failedReloads: number;
  flushing?: ReturnType<typeof setTimeout>;
}

const clients: ReturnType<typeof createClient>[] = [];

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
}

function firstSeen(sightings: Sighting[], version: number): number | null {
  let best: number | null = null;
  for (const sighting of sightings) {
    if (sighting.version >= version && (best === null || sighting.at < best)) best = sighting.at;
  }
  return best;
}

function flushLater(phone: Phone, code: string, eventId: string, delay: number) {
  if (phone.flushing) return;
  phone.flushing = setTimeout(() => {
    phone.flushing = undefined;
    phone.flushes += 1;
    void invoke<{ retryInMs: number | null }>(`game-nights/${code}/events/${eventId}/flush`, {
      method: 'POST',
      playerToken: phone.player.token,
    })
      .then((result) => {
        if (result.body.retryInMs !== null) {
          flushLater(phone, code, eventId, result.body.retryInMs + 50);
        }
      })
      .catch(() => undefined);
  }, delay);
}

/** One phone: live messages as the app takes them, reloading its view only when told. */
async function connect(code: string, eventId: string, player: CheckedInPlayer): Promise<Phone> {
  const phone: Phone = {
    player,
    channel: undefined as unknown as RealtimeChannel,
    messages: [],
    views: [],
    held: 0,
    reloads: 0,
    flushes: 0,
    duplicates: 0,
    failedReloads: 0,
  };
  let reload: ReturnType<typeof setTimeout> | undefined;
  const scheduleReload = () => {
    if (reload) return;
    reload = setTimeout(() => {
      reload = undefined;
      phone.reloads += 1;
      void eventView(code, eventId, { playerToken: player.token })
        .then((result) => {
          if (result.status !== 200) throw new Error(`status ${result.status}`);
          phone.held = Math.max(phone.held, result.body.version);
          phone.views.push({ at: performance.now(), version: result.body.version });
        })
        // As the app does, a failed reload is tried again.
        .catch(() => {
          phone.failedReloads += 1;
          scheduleReload();
        });
    }, VIEW_DEBOUNCE_MS);
  };
  const topic = `game-night:${createHash('sha256').update(code).digest('hex')}`;
  const client = createClient(
    integrationEnvironment.url as string,
    integrationEnvironment.publishableKey as string,
  );
  clients.push(client);
  phone.channel = client.channel(topic, { config: { private: true } });
  phone.channel.on('broadcast', { event: 'state_changed' }, ({ payload }) => {
    const at = performance.now();
    if (payload?.scope !== 'event' || payload.eventId !== eventId) return;
    if (phone.messages.some((message) => message.version === payload.version)) {
      phone.duplicates += 1;
    }
    phone.messages.push({ at, version: payload.version });
    if (!payload.public) {
      scheduleReload();
      return;
    }
    if (payload.version <= phone.held) return;
    const missed = phone.held < (payload.since ?? payload.version - 1);
    phone.held = payload.version;
    phone.views.push({ at, version: payload.version });
    if (missed || (payload.changed ?? []).includes(player.participantId.slice(0, 8))) {
      scheduleReload();
    }
  });
  await new Promise<void>((resolve, reject) => {
    phone.channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') resolve();
      else if (state !== 'CLOSED') reject(new Error(`Live updates did not connect: ${state}`));
    });
  });
  return phone;
}

describe.skipIf(!functionsConfigured)('challenges with thirty phones', () => {
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.removeAllChannels()));
  });

  it('keeps every phone prompt and every change applied once while many clocks run', async () => {
    const token = await libraryToken();
    const t = tag();
    const ids = await addChallenges(token, [
      ...Array.from({ length: 15 }, (_, index) =>
        challenge(`Face Off ${index + 1} ${t}`, { form: 'matched', sideSize: 1 }),
      ),
      ...Array.from({ length: 15 }, (_, index) => challenge(`Solo Feat ${index + 1} ${t}`)),
    ]);
    const tournament = await tournamentWithPlayers(PHONES, 'Phone', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const admin = { adminToken: tournament.adminToken };
    const eventId = await startChallenges(tournament, token, ids, {
      teamCount: 6,
      title: 'Thirty phones',
    });
    const phones: Phone[] = [];
    for (const player of tournament.players) phones.push(await connect(code, eventId, player));
    await Promise.all(
      phones.map(async (phone) => {
        phone.held = (
          await eventView(code, eventId, { playerToken: phone.player.token })
        ).body.version;
      }),
    );
    await sleep(500);
    const byId = new Map(phones.map((phone) => [phone.player.participantId, phone]));

    interface Sent {
      at: number;
      version: number;
      replayed: boolean;
    }
    const sent: Sent[] = [];
    const replays: { first: number; again: number | null }[] = [];
    let busyRetries = 0;
    let cutOffs = 0;

    /** One tap from a phone; a quarter are sent twice with the same key, as after a cut-off. */
    async function tap(id: string, type: string, payload: unknown = {}) {
      const phone = byId.get(id)!;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const key = newDeviceId();
        const at = performance.now();
        // A send cut off by the server is sent again with the same key, as the app does.
        let result: Awaited<ReturnType<typeof eventAction>> | null = null;
        for (let cut = 0; result === null; cut += 1) {
          try {
            result = await eventAction(
              code,
              eventId,
              { playerToken: phone.player.token },
              { type, payload, idempotencyKey: key },
            );
          } catch (error) {
            if (cut >= 4) throw error;
            cutOffs += 1;
            await sleep(300 * (cut + 1));
          }
        }
        if (result.status === 200) {
          const version = result.body.version;
          sent.push({ at, version, replayed: false });
          if ((result.body as { deferred?: boolean }).deferred) {
            flushLater(phone, code, eventId, FLUSH_AFTER_MS);
          }
          if (version > phone.held) {
            phone.held = version;
            phone.views.push({ at: performance.now(), version });
          }
          if (Math.random() < 0.25) {
            const again = await eventAction(
              code,
              eventId,
              { playerToken: phone.player.token },
              { type, payload, idempotencyKey: key },
            ).catch(() => null);
            if (again) {
              replays.push({
                first: version,
                again: again.status === 200 ? again.body.version : null,
              });
            }
          }
          return;
        }
        // Someone on the clock is busy elsewhere: try again shortly, as a person would.
        expect(result.status, `${type}: ${JSON.stringify(result.body)}`).toBe(403);
        busyRetries += 1;
        await sleep(400);
      }
      throw new Error(`${type} was never accepted`);
    }

    /** The slowest phone's time to show `version`, from `at`; Infinity if one never did. */
    const slowestPhone = (version: number, at: number) =>
      Math.max(
        ...phones.map((phone) => {
          const seen = firstSeen(phone.views, version);
          return seen === null ? Infinity : seen - at;
        }),
      );
    const caughtUp = async (version: number) => {
      for (let waited = 0; waited < 30_000; waited += 250) {
        if (phones.every((phone) => firstSeen(phone.views, version) !== null)) return;
        await sleep(250);
      }
    };

    // ---- A rush: every challenge played at once, as fast as people could tap.
    const before = (await eventView(code, eventId, admin)).body.version;
    const opened = await ok(code, eventId, admin, 'openPlay');
    expect(opened.challenges).toHaveLength(PHONES);
    const viewChars = JSON.stringify(await viewOf(code, eventId, {})).length;
    const started = performance.now();
    let mostRunning = 0;
    const watcher = setInterval(() => {
      void eventView(code, eventId, {})
        .then((result) => {
          const view = result.body.view as unknown as View | null;
          const running = view?.challenges.filter((entry) => entry.phase === 'running').length ?? 0;
          mostRunning = Math.max(mostRunning, running);
        })
        .catch(() => undefined);
    }, 500);

    try {
      await Promise.all(
        opened.challenges.map(async (entry) => {
          const holder = entry.holder;
          await sleep(Math.random() * 1500);
          if (entry.side === 0) {
            await tap(holder, 'start');
            await sleep(1000 + Math.random() * 2000);
            await tap(holder, 'done');
            await tap(holder, 'outcome', { passed: Math.random() < 0.5 });
            return;
          }
          const opponent = entry.opponents![0];
          await tap(holder, 'ready');
          await tap(opponent, 'start', { holder });
          await sleep(1000 + Math.random() * 2000);
          await tap(holder, 'done', { holder });
          await Promise.all([
            tap(holder, 'answer', { holder, winner: 'holder' }),
            tap(opponent, 'answer', { holder, winner: 'holder' }),
          ]);
        }),
      );
    } finally {
      clearInterval(watcher);
    }
    const playMs = performance.now() - started;
    await caughtUp(Math.max(...sent.map((entry) => entry.version)));
    const delays = sent.map((entry) => slowestPhone(entry.version, entry.at));
    const missing = delays.filter((delay) => delay === Infinity).length;
    const reloads = phones.reduce((sum, phone) => sum + phone.reloads, 0);
    const flushes = phones.reduce((sum, phone) => sum + phone.flushes, 0);
    const duplicates = phones.reduce((sum, phone) => sum + phone.duplicates, 0);
    const failedReloads = phones.reduce((sum, phone) => sum + phone.failedReloads, 0);
    const p50 = percentile(delays, 0.5);
    const p95 = percentile(delays, 0.95);

    // Exactly once: a repeated tap is answered without being applied again, so the event's
    // version moved once for opening play and once per accepted tap.
    for (const replay of replays) expect(replay.again).toBeGreaterThanOrEqual(replay.first);
    expect(new Set(sent.map((entry) => entry.version)).size).toBe(sent.length);
    expect((await eventView(code, eventId, admin)).body.version).toBe(before + 1 + sent.length);
    expect(duplicates).toBe(0);
    const final = await viewOf(code, eventId, {});
    expect(final.challenges.every((entry) => entry.phase === 'done')).toBe(true);
    expect(final.challenges.every((entry) => entry.played?.length === 1)).toBe(true);
    expect(final.teams.reduce((sum, team) => sum + team.recorded, 0)).toBe(PHONES);
    expect(mostRunning).toBeGreaterThan(3);
    // Every phone shows every change, and only the host's own view differs from everyone's,
    // so no phone needs to reload. In a rush the live messages are paced to the live-update
    // service's budget (at most one every five seconds), which bounds the wait.
    expect(missing).toBe(0);
    expect(reloads).toBe(0);
    expect(p95).toBeLessThanOrEqual(PACE_LIMIT_MS + 1000);

    // ---- Ordinary play: changes a few seconds apart, each on every phone within a second.
    const quiet: number[] = [];
    for (const [index, entry] of final.challenges.slice(0, 4).entries()) {
      await sleep(PACE_LIMIT_MS + 500);
      const at = performance.now();
      const result = await eventAction(code, eventId, admin, {
        type: 'setResult',
        payload: { holder: entry.holder, passed: index % 2 === 0 },
      });
      expect(result.status).toBe(200);
      await caughtUp(result.body.version);
      quiet.push(slowestPhone(result.body.version, at));
    }

    console.log(
      [
        '---- Challenges with thirty phones ----',
        `Public view ${viewChars} characters with ${PHONES} challenges dealt.`,
        `Rush: ${sent.length} changes accepted in ${(playMs / 1000).toFixed(1)} s; up to ${mostRunning} clocks running at once; ${busyRetries} taps waited for a busy player.`,
        `  every phone showing a change: median ${Math.round(p50)} ms, slowest 5% ${Math.round(p95)} ms, slowest ${Math.round(Math.max(...delays))} ms.`,
        `  ${cutOffs} sends were cut off by the server and sent again; ${failedReloads} reloads failed and were tried again.`,
        `  phones reloaded their view ${reloads} times and asked for held-back messages ${flushes} times; ${duplicates} repeated live messages; ${replays.length} taps sent twice, none applied twice.`,
        `Ordinary play: every phone showing a change in ${quiet.map((ms) => `${Math.round(ms)} ms`).join(', ')}.`,
      ].join('\n'),
    );
    for (const ms of quiet) expect(ms).toBeLessThanOrEqual(1000);

    expect((await eventRoute(code, eventId, 'finish', admin, { confirm: true })).status).toBe(200);
  }, 360_000);
});
