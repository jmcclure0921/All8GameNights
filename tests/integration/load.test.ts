// The speed test (`npm run speedtest`): thirty devices on one tournament, measured against
// the success criteria SC-009 to SC-011. It is not part of `npm run test:integration`
// because its answer only means something on the machine that hosts game nights; run it
// there, as the README's "Speed" section describes.
//
// It plays the test-only practice event, so the Edge Functions must be started with
// ENABLE_TEST_EVENTS=1 for the run. Everything it creates is deleted at the end.
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  checkInOrThrow,
  createEvent,
  createTournament,
  eventRoute,
  invoke,
  newDeviceId,
  snapshot,
  startTournament,
  type CheckedInPlayer,
  type TestTournament,
} from './helpers';
import { functionsConfigured, integrationEnvironment } from './setup';

const DEVICES = 30;
const BURST = 200;
/** How long the app waits before it reloads an event's view (useTournament). */
const VIEW_DEBOUNCE_MS = 60;
/** How long the app waits before it refetches the whole snapshot (useTournament). */
const SNAPSHOT_DEBOUNCE_MS = 120;
/** How long after a time limit the app asks the server to apply it (useTournament). */
const TICK_GRACE_MS = 300;
/** How long after a held-back action the app asks for its live message (useTournament). */
const FLUSH_AFTER_MS = 550;
const ADMIN_PIN = '86420';

const TARGETS = {
  /** SC-009: 95% of accepted changes appear on every device within one second. */
  seenMs: 1000,
  /** SC-011: a time limit takes effect within two seconds of expiring. */
  timeLimitMs: 2000,
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => performance.now();

interface Sighting {
  at: number;
  version: number;
}

/** One phone: live updates over realtime, and its own view reloaded the way the app does. */
interface Device {
  player: CheckedInPlayer;
  channel: RealtimeChannel;
  /** When each live message arrived, and the version it carried. */
  messages: Sighting[];
  /**
   * When the device showed each version: from a message's public view, its own action's
   * answer, or a reload of its own view (the app's rules in useTournament).
   */
  views: Sighting[];
  /** The version the device holds. */
  held: number;
  /** How many times it reloaded its view. */
  reloads: number;
  /** How many times it asked for a held-back live message. */
  flushes: number;
  /** How many times a `{ scope: 'all' }` message made it fetch the whole snapshot. */
  snapshots: number;
  flushing?: ReturnType<typeof setTimeout>;
  /** When each event was first heard of with its question closed, by event id. */
  closedAt: Map<string, number>;
}

/** An action's version and when it was sent; null version when it was refused. */
interface Sent {
  sentAt: number;
  /** When the server's answer came back. */
  answeredAt: number;
  version: number | null;
  status: number;
  cutOffs: number;
  /** The server held this change's live message back; the phone asks for it. */
  deferred: boolean;
}

const created: { tournaments: TestTournament[]; profileIds: string[] } = {
  tournaments: [],
  profileIds: [],
};
/** Each phone has its own connection, as real phones do. */
const clients: ReturnType<typeof createClient>[] = [];

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
}

function seconds(ms: number): string {
  if (!Number.isFinite(ms)) return 'never';
  return `${(ms / 1000).toFixed(2)} s`;
}

/** When `device` first held version `version` or later, from `sightings`. */
function firstSeen(sightings: Sighting[], version: number): number | null {
  let best: number | null = null;
  for (const sighting of sightings) {
    if (sighting.version >= version && (best === null || sighting.at < best)) best = sighting.at;
  }
  return best;
}

/**
 * Sends one action, timing it. A serving-layer cut-off is sent again with the same
 * idempotency key, as the app does, so it is applied at most once; cut-offs are counted.
 */
async function act(
  code: string,
  eventId: string,
  credentials: { playerToken?: string; adminToken?: string },
  action: { type: string; payload?: unknown },
  idempotencyKey = randomBytes(16).toString('hex'),
): Promise<Sent> {
  const sentAt = now();
  const headers: Record<string, string> = {
    apikey: integrationEnvironment.publishableKey!,
    'Content-Type': 'application/json',
    'X-Device-Id': newDeviceId(),
  };
  if (credentials.playerToken) headers['X-Player-Token'] = credentials.playerToken;
  if (credentials.adminToken) headers.Authorization = `Bearer ${credentials.adminToken}`;
  let cutOffs = 0;
  for (;;) {
    let status = 0;
    try {
      const response = await fetch(
        `${integrationEnvironment.url}/functions/v1/game-nights/${code}/events/${eventId}/actions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ payload: {}, ...action, idempotencyKey }),
        },
      );
      status = response.status;
      const body = (await response.json()) as {
        version?: number;
        error?: unknown;
        deferred?: boolean;
      };
      if (status >= 500 && !body.error) throw new Error('cut off');
      return {
        sentAt,
        answeredAt: now(),
        deferred: body.deferred === true,
        version: status === 200 && typeof body.version === 'number' ? body.version : null,
        status,
        cutOffs,
      };
    } catch (cause) {
      if (status !== 0 && status < 500) throw cause;
      cutOffs += 1;
      if (cutOffs > 3) {
        return { sentAt, answeredAt: now(), version: null, status, cutOffs, deferred: false };
      }
      await sleep(300 * cutOffs);
    }
  }
}

/**
 * Runs a bookkeeping request (not one being timed) until the server answers it, so an
 * overloaded server delays the test rather than stopping it.
 */
async function steady<T extends { status: number }>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await send();
      if (result.status < 500 || attempt >= 10) return result;
    } catch (cause) {
      if (attempt >= 10) throw cause;
    }
    await sleep(1000 * attempt);
  }
}

async function viewOf(
  code: string,
  eventId: string,
  token: { playerToken?: string; adminToken?: string },
) {
  return invoke<{ version: number; wakeAt: string | null; view: Record<string, unknown> }>(
    `game-nights/${code}/events/${eventId}/view`,
    token,
  );
}

/** As the app does after a held-back action or tick: ask for the live message, again if told. */
function flushLater(device: Device, code: string, eventId: string, delay: number) {
  if (device.flushing) return;
  device.flushing = setTimeout(() => {
    device.flushing = undefined;
    device.flushes += 1;
    void invoke<{ retryInMs: number | null }>(`game-nights/${code}/events/${eventId}/flush`, {
      method: 'POST',
      playerToken: device.player.token,
    })
      .then((result) => {
        if (result.body.retryInMs !== null) {
          flushLater(device, code, eventId, result.body.retryInMs + 50);
        }
      })
      .catch(() => undefined);
  }, delay);
}

async function connect(code: string, eventId: () => string, player: CheckedInPlayer) {
  const device: Device = {
    player,
    channel: undefined as unknown as RealtimeChannel,
    messages: [],
    views: [],
    held: 0,
    reloads: 0,
    flushes: 0,
    snapshots: 0,
    closedAt: new Map(),
  };
  let reload: ReturnType<typeof setTimeout> | undefined;
  let refetch: ReturnType<typeof setTimeout> | undefined;
  const topic = `game-night:${createHash('sha256').update(code).digest('hex')}`;
  const client = createClient(
    integrationEnvironment.url as string,
    integrationEnvironment.publishableKey as string,
  );
  clients.push(client);
  device.channel = client.channel(topic, { config: { private: true } });
  device.channel.on('broadcast', { event: 'state_changed' }, ({ payload }) => {
    const at = now();
    if (payload?.scope !== 'event') {
      // As the app does: fetch the whole snapshot, and drop an event reload still waiting.
      if (reload) clearTimeout(reload);
      reload = undefined;
      if (!refetch) {
        refetch = setTimeout(() => {
          refetch = undefined;
          device.snapshots += 1;
          void snapshot(code, { playerToken: player.token }).catch(() => undefined);
        }, SNAPSHOT_DEBOUNCE_MS);
      }
      return;
    }
    const closed = payload.public?.view?.closed ?? payload.live?.closed;
    if (closed && !device.closedAt.has(payload.eventId)) {
      device.closedAt.set(payload.eventId, Date.now());
    }
    if (payload.eventId !== eventId()) return;
    device.messages.push({ at, version: payload.version });
    if (!payload.public) {
      scheduleReload();
      return;
    }
    if (payload.version <= device.held) return;
    const missed = device.held < (payload.since ?? payload.version - 1);
    device.held = payload.version;
    device.views.push({ at, version: payload.version });
    if (missed || (payload.changed ?? []).includes(player.participantId.slice(0, 8)))
      scheduleReload();
  });
  function scheduleReload() {
    if (reload || refetch) return;
    reload = setTimeout(() => {
      reload = undefined;
      device.reloads += 1;
      void viewOf(code, eventId(), { playerToken: player.token })
        .then((result) => {
          device.held = Math.max(device.held, result.body.version);
          device.views.push({ at: now(), version: result.body.version });
        })
        .catch(() => undefined);
    }, VIEW_DEBOUNCE_MS);
  }
  await new Promise<void>((resolve, reject) => {
    device.channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') resolve();
      else if (state !== 'CLOSED') reject(new Error(`Live updates did not connect: ${state}`));
    });
  });
  return device;
}

async function startPractice(
  tournament: TestTournament,
  title: string,
  secondsPerQuestion: number,
): Promise<string> {
  const made = await createEvent(tournament.spectatorCode, tournament.adminToken, {
    typeKey: 'practice',
    title,
    config: {
      questions: [
        { prompt: 'Speed test question one', answer: 'one' },
        { prompt: 'Speed test question two', answer: 'two' },
      ],
      secondsPerQuestion,
    },
  });
  if (made.status !== 201) {
    throw new Error(
      'Could not create the practice event. Start the Edge Functions with ENABLE_TEST_EVENTS=1 for the speed test (see the README, "Speed").',
    );
  }
  const eventId = made.body.event.id;
  const started = await eventRoute(tournament.spectatorCode, eventId, 'start', {
    adminToken: tournament.adminToken,
  });
  if (started.status !== 200) throw new Error(`Could not start the event: ${started.status}`);
  return eventId;
}

/** Deletes what the test made: the tournament, then the profiles its players made. */
async function cleanUp() {
  for (const tournament of created.tournaments) {
    await invoke(`game-nights/${tournament.spectatorCode}/delete`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { adminPin: ADMIN_PIN },
    }).catch(() => undefined);
  }
  if (created.profileIds.length === 0) return;
  // Deleting a profile takes the admin of some tournament; a throwaway one does.
  const sweeper = await createTournament({ adminPin: ADMIN_PIN });
  for (const profileId of created.profileIds) {
    await invoke(`profiles/${profileId}/delete`, {
      method: 'POST',
      adminToken: sweeper.adminToken,
      body: { code: sweeper.spectatorCode },
    }).catch(() => undefined);
  }
  await invoke(`game-nights/${sweeper.spectatorCode}/delete`, {
    method: 'POST',
    adminToken: sweeper.adminToken,
    body: { adminPin: ADMIN_PIN },
  }).catch(() => undefined);
}

describe.skipIf(!functionsConfigured)('speed with thirty devices', () => {
  const report: string[] = [];
  const devices: Device[] = [];
  const meets = { seen: false, once: false, timeLimit: false };

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.removeAllChannels()));
    await cleanUp();
    if (report.length) {
      report.push('====================================================');
      console.log(`\n${report.join('\n')}\n`);
    }
  }, 120_000);

  it('measures SC-009 to SC-011', async () => {
    const tournament = await createTournament({ adminPin: ADMIN_PIN });
    created.tournaments.push(tournament);
    const code = tournament.spectatorCode;
    const admin = { adminToken: tournament.adminToken };
    const players: CheckedInPlayer[] = [];
    // One more player than devices, who never answers, so a question stays open.
    for (let index = 0; index <= DEVICES; index += 1) {
      const player = await checkInOrThrow(
        code,
        `Speed tester ${index + 1} ${randomBytes(3).toString('hex')}`,
      );
      players.push(player);
      created.profileIds.push(player.profileId);
    }
    expect((await startTournament(code, tournament.adminToken)).status).toBe(200);

    let eventId = await startPractice(tournament, 'Speed test', 600);
    const current = () => eventId;
    for (const player of players.slice(0, DEVICES)) {
      devices.push(await connect(code, current, player));
    }
    // Each device loads the event once, as a phone does when it opens the page.
    await Promise.all(
      devices.map(async (device) => {
        device.held = (
          await viewOf(code, eventId, { playerToken: device.player.token })
        ).body.version;
      }),
    );
    await sleep(1000);

    // ---- SC-009: a burst of 200 actions, and how long until every device has each one.
    // Every phone answers again as soon as its last answer is back, as fast as a person
    // tapping could, so up to thirty answers are on their way at any moment.
    report.push(
      '==================== Speed test ====================',
      `${DEVICES} phones watching; ${BURST} answers sent as fast as ${DEVICES} phones can.`,
    );
    const burst: Sent[] = [];
    await Promise.all(
      devices.map(async (device, deviceIndex) => {
        for (let index = deviceIndex; index < BURST; index += DEVICES) {
          const sent = await act(
            code,
            eventId,
            { playerToken: device.player.token },
            { type: 'answer', payload: { text: `burst ${index}` } },
          );
          burst.push(sent);
          if (sent.deferred) flushLater(device, code, eventId, FLUSH_AFTER_MS);
          // The phone shows the view its own action returned (the app needs no reload).
          if (sent.version !== null && sent.version > device.held) {
            device.held = sent.version;
            device.views.push({ at: now(), version: sent.version });
          }
        }
      }),
    );
    // Wait until every phone has heard of and loaded the last change, or a minute passes.
    const last = Math.max(0, ...burst.map((sent) => sent.version ?? 0));
    for (let waited = 0; waited < 60_000; waited += 250) {
      const caughtUp = devices.every(
        (device) =>
          firstSeen(device.messages, last) !== null && firstSeen(device.views, last) !== null,
      );
      if (caughtUp) break;
      await sleep(250);
    }
    const accepted = burst.filter((sent) => sent.version !== null);
    const versions = accepted.map((sent) => sent.version as number);
    const messageDelays: number[] = [];
    const viewDelays: number[] = [];
    let missing = 0;
    for (const sent of accepted) {
      let message = 0;
      let view = 0;
      for (const device of devices) {
        const heard = firstSeen(device.messages, sent.version!);
        const loaded = firstSeen(device.views, sent.version!);
        if (loaded === null) missing += 1;
        message = Math.max(message, heard === null ? Infinity : heard - sent.sentAt);
        view = Math.max(view, loaded === null ? Infinity : loaded - sent.sentAt);
      }
      messageDelays.push(message);
      viewDelays.push(view);
    }
    const burstCutOffs = burst.reduce((sum, sent) => sum + sent.cutOffs, 0);
    const refused = Object.entries(
      burst
        .filter((sent) => sent.version === null)
        .reduce<Record<string, number>>((counts, sent) => {
          const key = sent.status === 0 ? 'no answer' : `code ${sent.status}`;
          return { ...counts, [key]: (counts[key] ?? 0) + 1 };
        }, {}),
    );
    const slowest95 = percentile(viewDelays, 0.95);
    meets.seen = accepted.length === BURST && missing === 0 && slowest95 <= TARGETS.seenMs;
    report.push(
      `${accepted.length} of ${BURST} answers accepted${
        burstCutOffs ? `; ${burstCutOffs} sends were cut off by the server and sent again` : ''
      }.`,
      ...(refused.length
        ? [`  Not accepted: ${refused.map(([key, count]) => `${key} x${count}`).join(', ')}.`]
        : []),
      '',
      'From an answer being sent to every phone showing it:',
      `  typical (median):  ${seconds(percentile(viewDelays, 0.5))}`,
      `  slowest 5%:        ${seconds(slowest95)}`,
      `  target:            95% within ${seconds(TARGETS.seenMs)}, every answer accepted  ->  ${
        meets.seen ? 'MET' : 'NOT MET'
      }`,
      `  (live message alone: median ${seconds(percentile(messageDelays, 0.5))}, slowest 5% ${seconds(
        percentile(messageDelays, 0.95),
      )})`,
      `  (the server took ${seconds(
        percentile(
          accepted.map((sent) => sent.answeredAt - sent.sentAt),
          0.5,
        ),
      )} to accept a typical answer)`,
      `  Phones reloaded their view ${devices.reduce((sum, device) => sum + device.reloads, 0)} times and asked for held-back messages ${devices.reduce((sum, device) => sum + device.flushes, 0)} times in all.`,
      `  Phones fetched the whole snapshot ${devices.reduce((sum, device) => sum + device.snapshots, 0)} times in all.`,
      ...(missing ? [`  ${missing} times a phone never caught up with an answer.`] : []),
      '',
    );
    // Recorded once per accepted answer, in strict order.
    expect(new Set(versions).size).toBe(versions.length);
    // Let the phones' reloads die down before the next part.
    await sleep(5000);

    // ---- SC-010: thirty players act within two seconds; each is recorded exactly once,
    // even though every phone sends its action twice (as after a lost answer).
    await steady(() => act(code, eventId, admin, { type: 'close' }));
    await steady(() => act(code, eventId, admin, { type: 'next' }));
    const before = (await steady(() => viewOf(code, eventId, admin))).body.version;
    const together = await Promise.all(
      devices.map(async (device, index) => {
        await sleep(Math.random() * 2000);
        const key = randomBytes(16).toString('hex');
        const action = { type: 'answer', payload: { text: `together ${index}` } };
        const token = { playerToken: device.player.token };
        // The same answer again with the same key, as a phone does after a lost reply.
        const first = await act(code, eventId, token, action, key);
        const second = await act(code, eventId, token, action, key);
        return [first, second];
      }),
    );
    const afterView = await steady(() => viewOf(code, eventId, admin));
    const answers = (afterView.body.view.answers ?? {}) as Record<string, string>;
    const present = devices.filter(
      (device, index) => answers[device.player.participantId] === `together ${index}`,
    ).length;
    const changes = afterView.body.version - before;
    // A repeat is answered with the event as it is now, not applied again: one change each.
    meets.once = changes === DEVICES && present === DEVICES;
    const failedPhones = together.filter(
      ([first, second]) => first.version === null && second.version === null,
    ).length;
    report.push(
      `${DEVICES} players answering within 2 seconds, each answer sent twice:`,
      `  recorded exactly once: ${meets.once ? 'yes (MET)' : 'NO (NOT MET)'}`,
      ...(meets.once
        ? []
        : [`  (${changes} changes recorded for ${DEVICES} answers; ${present} answers present)`]),
      ...(failedPhones
        ? [`  ${failedPhones} phones were told their answer could not be sent.`]
        : []),
      '',
    );
    await sleep(3000);

    // ---- SC-011: a five-second time limit, applied by the devices watching it.
    await steady(() => eventRoute(code, eventId, 'cancel', admin));
    eventId = await startPractice(tournament, 'Speed test timer', 5);
    const opened = await steady(() => viewOf(code, eventId, admin));
    const deadline = Date.parse(String(opened.body.view.deadline));
    // Every phone asks the server to apply the limit just after it passes, as the app does.
    await Promise.all(
      devices.map(async (device) => {
        await sleep(Math.max(0, deadline - Date.now()) + TICK_GRACE_MS);
        const ticked = await invoke<{ deferred?: boolean }>(
          `game-nights/${code}/events/${eventId}/tick`,
          { method: 'POST', playerToken: device.player.token },
        ).catch(() => null);
        if (ticked?.body.deferred) flushLater(device, code, eventId, FLUSH_AFTER_MS);
      }),
    );
    await sleep(3000);
    const timeLimitWorst = Math.max(
      ...devices.map((device) => (device.closedAt.get(eventId) ?? Infinity) - deadline),
    );
    meets.timeLimit = timeLimitWorst <= TARGETS.timeLimitMs;
    report.push(
      'A 5-second time limit, from expiring to every phone seeing it close:',
      `  slowest phone: ${seconds(timeLimitWorst)}`,
      `  target: within ${seconds(TARGETS.timeLimitMs)}  ->  ${meets.timeLimit ? 'MET' : 'NOT MET'}`,
    );
    await steady(() => eventRoute(code, eventId, 'cancel', admin));

    expect(meets).toEqual({ seen: true, once: true, timeLimit: true });
  }, 900_000);
});
