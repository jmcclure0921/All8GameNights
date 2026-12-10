// Which changes ask every screen to refetch the whole snapshot (a `{ scope: 'all' }` message)
// and which travel only as an event's own live message. A change to a running event's state,
// and the engine's record of what it last sent, must not ask for the snapshot; a change to
// what the tournament shows must, once per change however many rows it touches.
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createEvent,
  eventAction,
  eventRoute,
  invoke,
  startPracticeEvent,
  tickEvent,
  tournamentWithPlayers,
  withDatabase,
} from './helpers';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// Long enough for a message sent on commit to arrive on the local stack.
const SETTLE_MS = 1500;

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
  channel.on('broadcast', { event: 'state_changed' }, (message) => received.push(message.payload));
  const status = await new Promise<string>((resolve) =>
    channel.subscribe((state) => {
      if (state !== 'CLOSED') resolve(state);
    }),
  );
  expect(status).toBe('SUBSCRIBED');
  await sleep(500);
  return {
    all: () => received.filter((payload) => payload.scope === 'all').length,
    event: () => received.filter((payload) => payload.scope === 'event').length,
  };
}

describe.skipIf(!functionsConfigured)('snapshot refetch messages', () => {
  it('sends none for changes to a running event state or to what was last sent', async () => {
    const tournament = await tournamentWithPlayers(3);
    const code = tournament.spectatorCode;
    const [alex, bea, cal] = tournament.players;
    const eventId = await startPracticeEvent(tournament);
    const listener = await listen(code);

    // Sent at once: state, version, and the record of the message sent change together.
    const first = await eventAction(
      code,
      eventId,
      { playerToken: alex.token },
      { type: 'answer', payload: { text: 'one' } },
    );
    expect(first.status).toBe(200);
    // Too soon after: stored and held back; then sent on request (the record alone changes).
    const second = await eventAction(
      code,
      eventId,
      { playerToken: bea.token },
      { type: 'answer', payload: { text: 'two' } },
    );
    expect(second.body).toMatchObject({ deferred: true });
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
    // A tick before the wake time, and one more answer.
    await tickEvent(code, eventId);
    await sleep(1000);
    await eventAction(
      code,
      eventId,
      { playerToken: cal.token },
      { type: 'answer', payload: { text: 'three' } },
    );
    await sleep(SETTLE_MS);

    expect(listener.event()).toBeGreaterThanOrEqual(2);
    expect(listener.all()).toBe(0);
  });

  it('sends one for each change to what the tournament shows', async () => {
    const tournament = await tournamentWithPlayers(6);
    const code = tournament.spectatorCode;
    const admin = { adminToken: tournament.adminToken };
    const [alex] = tournament.players;
    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Before',
      config: { questions: [{ prompt: 'Two plus two?', answer: '4' }], secondsPerQuestion: 60 },
    });
    expect(created.status).toBe(201);
    const eventId = created.body.event.id;
    const listener = await listen(code);

    // A title.
    expect((await eventRoute(code, eventId, '', admin, { title: 'After' })).status).toBe(200);
    await sleep(SETTLE_MS);
    expect(listener.all()).toBe(1);

    // A host: an offer, then the admin taking it back.
    expect(
      (await eventRoute(code, eventId, 'host/offer', admin, { participantId: alex.participantId }))
        .status,
    ).toBe(200);
    await sleep(SETTLE_MS);
    expect(listener.all()).toBe(2);
    expect((await eventRoute(code, eventId, 'host/reclaim', admin, {})).status).toBe(200);
    await sleep(SETTLE_MS);
    expect(listener.all()).toBe(3);

    // A status: starting puts six players in the event and marks each as having played,
    // all in one change.
    expect((await eventRoute(code, eventId, 'start', admin)).status).toBe(200);
    await sleep(SETTLE_MS);
    expect(listener.all()).toBe(4);

    // Finishing records six results on the ledger, again as one change.
    expect((await eventAction(code, eventId, admin, { type: 'close' })).status).toBe(200);
    const finished = await eventRoute(code, eventId, 'finish', admin, { confirm: true });
    expect(finished.status).toBe(200);
    await sleep(SETTLE_MS);
    expect(listener.all()).toBe(5);
  });

  it.skipIf(!databaseConfigured)(
    'decides for every event column whether the snapshot shows it',
    async () => {
      // The engine's own bookkeeping: carried by event messages, or never shown.
      const engineOwned = [
        'state',
        'version',
        'wake_at',
        'view_hashes',
        'live_sent_at',
        'live_sent_version',
        'live_sent_bytes',
      ];
      await withDatabase(async (client) => {
        const columns = (
          await client.query<{ column_name: string }>(
            `select column_name from information_schema.columns
             where table_schema = 'public' and table_name = 'events'`,
          )
        ).rows.map((row) => row.column_name);
        const shown = (
          await client.query<{ columns: string[] }>(
            'select public.event_snapshot_columns() as columns',
          )
        ).rows[0].columns;
        // A new column must be put in one list or the other.
        expect([...shown, ...engineOwned].sort()).toEqual([...columns].sort());
        expect(shown.filter((column) => engineOwned.includes(column))).toEqual([]);
      });
    },
  );
});
