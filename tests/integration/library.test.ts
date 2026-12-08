import { describe, expect, it } from 'vitest';
import {
  createEvent,
  eventAction,
  eventRoute,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  snapshot,
  tournamentWithPlayers,
} from './helpers';
import { functionsConfigured, integrationEnvironment } from './setup';

interface LibraryItem {
  id: string;
  data: { prompt: string; answer: string };
  label: string | null;
  used: boolean;
  archived: boolean;
  usage: { gameNightId: string; usedAt: string }[];
}

type ErrorBody = { error?: { code: string; message: string } };

async function openLibrary(pin: string, typeKey?: string) {
  const token = newToken();
  const opened = await invoke<{ scope: string } & ErrorBody>('library/session', {
    method: 'POST',
    body: { pin, tokenHash: hashToken(token), ...(typeKey ? { typeKey } : {}) },
  });
  return { token, opened };
}

function library<T>(path: string, token: string | undefined, body?: unknown) {
  return invoke<T & ErrorBody>(`library/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    libraryToken: token,
    body,
  });
}

const unique = () => newDeviceId().slice(0, 8);

async function items(token: string, typeKey = 'practice') {
  const listed = await library<{ items: LibraryItem[] }>(`${typeKey}/items`, token);
  expect(listed.status).toBe(200);
  return listed.body.items;
}

describe.skipIf(!functionsConfigured)('libraries', () => {
  it('opens every library with the organiser PIN and one library with its own PIN', async () => {
    const organiser = await openLibrary(integrationEnvironment.organiserPin);
    expect(organiser.opened.status).toBe(201);
    expect(organiser.opened.body.scope).toBe('*');
    const types = await library<{ types: { key: string; available: boolean }[] }>(
      'types',
      organiser.token,
    );
    expect(types.body.types.map((type) => type.key)).toEqual(
      expect.arrayContaining(['practice', 'practice-team']),
    );

    expect((await openLibrary('000000000')).opened.status).toBe(403);
    const byWrongOrganiser = await invoke<ErrorBody>('library/practice-team/pin', {
      method: 'POST',
      body: { organiserPin: '000000000', pin: '2468' },
    });
    expect(byWrongOrganiser.status).toBe(403);
    const pinSet = await invoke<{ hasPin: boolean }>('library/practice-team/pin', {
      method: 'POST',
      body: { organiserPin: integrationEnvironment.organiserPin, pin: '2468' },
    });
    expect(pinSet.body).toMatchObject({ hasPin: true });

    expect((await openLibrary('1111', 'practice-team')).opened.status).toBe(403);
    const typePin = await openLibrary('2468', 'practice-team');
    expect(typePin.opened.body.scope).toBe('practice-team');
    const scoped = await library<{ types: { key: string }[] }>('types', typePin.token);
    expect(scoped.body.types.map((type) => type.key)).toEqual(['practice-team']);
    expect((await library('practice-team/items', typePin.token)).status).toBe(200);
    const outside = await library('practice/items', typePin.token);
    expect(outside.status).toBe(403);
    expect(outside.body).toMatchObject({ error: { code: 'LIBRARY_SCOPE' } });
    const outsideWrite = await library('practice/items', typePin.token, {
      data: { prompt: `Out of scope ${unique()}?`, answer: 'no' },
    });
    expect(outsideWrite.status).toBe(403);

    // Changing the type's PIN ends sessions opened with the old one.
    await invoke('library/practice-team/pin', {
      method: 'POST',
      body: { organiserPin: integrationEnvironment.organiserPin, pin: null },
    });
    expect((await library('practice-team/items', typePin.token)).status).toBe(401);
    expect((await openLibrary('2468', 'practice-team')).opened.status).toBe(403);
  });

  it('keeps libraries from players and from anyone without a session', async () => {
    const tournament = await tournamentWithPlayers(2, 'Locked');
    const [alex] = tournament.players;
    expect((await library('types', undefined)).status).toBe(401);
    expect((await library('practice/items', newToken())).status).toBe(401);
    const created = await createEvent(tournament.spectatorCode, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Private',
    });
    const eventId = created.body.event.id;
    const byPlayer = await invoke(
      `game-nights/${tournament.spectatorCode}/events/${eventId}/library`,
      {
        playerToken: alex.token,
      },
    );
    expect(byPlayer.status).toBe(403);
    const addByPlayer = await eventRoute(
      tournament.spectatorCode,
      eventId,
      'library',
      {
        playerToken: alex.token,
      },
      { data: { prompt: `Sneaky ${unique()}?`, answer: 'x' } },
    );
    expect(addByPlayer.status).toBe(403);
    const saveByPlayer = await eventRoute(
      tournament.spectatorCode,
      eventId,
      'setup',
      {
        playerToken: alex.token,
      },
      { setup: { itemIds: [] } },
    );
    expect(saveByPlayer.status).toBe(403);
    const byHost = await invoke(
      `game-nights/${tournament.spectatorCode}/events/${eventId}/library`,
      {
        adminToken: tournament.adminToken,
      },
    );
    expect(byHost.status).toBe(200);
    const playerView = (await snapshot(tournament.spectatorCode, { playerToken: alex.token })).body
      .gameNight.events[0] as Record<string, unknown>;
    expect(playerView.setup).toBeUndefined();
    expect(playerView.setupIncomplete).toBeUndefined();
  });

  it('checks items against the library, saves batches whole, and archives used items', async () => {
    const { token } = await openLibrary(integrationEnvironment.organiserPin);
    const prompt = `Capital of Peru ${unique()}?`;
    const added = await library<{ item: LibraryItem }>('practice/items', token, {
      data: { prompt, answer: 'Lima' },
    });
    expect(added.status).toBe(201);
    expect(added.body.item).toMatchObject({ label: prompt, used: false, usage: [] });
    const duplicate = await library('practice/items', token, {
      data: { prompt: prompt.toUpperCase(), answer: 'Lima' },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({ error: { code: 'ITEM_REFUSED' } });
    const invalid = await library('practice/items', token, { data: { prompt: '', answer: 'x' } });
    expect(invalid.status).toBe(400);

    const second = await library<{ item: LibraryItem }>('practice/items', token, {
      data: { prompt: `Capital of Chile ${unique()}?`, answer: 'Santiago' },
    });
    const secondId = second.body.item.id;
    // One bad change and nothing in the batch is saved.
    const badBatch = await library('practice/items/batch', token, {
      changes: [
        { id: secondId, data: { prompt: `Renamed ${unique()}?`, answer: 'Santiago' } },
        { id: added.body.item.id, data: { prompt: '', answer: 'Lima' } },
      ],
    });
    expect(badBatch.status).toBe(400);
    expect((await items(token)).find((item) => item.id === secondId)?.data.prompt).toBe(
      second.body.item.data.prompt,
    );
    const renamed = `Renamed ${unique()}?`;
    const goodBatch = await library<{ items: LibraryItem[] }>('practice/items/batch', token, {
      changes: [{ id: secondId, data: { prompt: renamed, answer: 'Santiago' } }],
    });
    expect(goodBatch.status).toBe(200);
    expect((await items(token)).find((item) => item.id === secondId)?.data.prompt).toBe(renamed);

    // An unused item can be deleted; archiving hides and restores.
    const deleted = await library<{ deleted: boolean }>(
      `practice/items/${secondId}/delete`,
      token,
      {},
    );
    expect(deleted.body).toMatchObject({ deleted: true });
    const archived = await library(`practice/items/${added.body.item.id}/archive`, token, {});
    expect(archived.status).toBe(200);
    expect((await items(token)).find((item) => item.id === added.body.item.id)?.archived).toBe(
      true,
    );
    await library(`practice/items/${added.body.item.id}/archive`, token, { archived: false });
    expect((await items(token)).find((item) => item.id === added.body.item.id)?.archived).toBe(
      false,
    );
  });

  it('refuses an incomplete start, refreshes setup at start, and records usage', async () => {
    const { token } = await openLibrary(integrationEnvironment.organiserPin);
    const tournament = await tournamentWithPlayers(2, 'Setup', { adminPin: '13579' });
    const code = tournament.spectatorCode;
    const [alex, bea] = tournament.players;
    const host = { adminToken: tournament.adminToken };
    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'From the library',
      config: { questions: [], secondsPerQuestion: 60, fromLibrary: true },
    });
    expect(created.status).toBe(201);
    const eventId = created.body.event.id;

    const hostEvent = async () =>
      (await snapshot(code, host)).body.gameNight.events.find((event) => event.id === eventId) as
        (Record<string, unknown> & { setup: unknown; setupIncomplete: string | null }) | undefined;
    expect((await hostEvent())?.setupIncomplete).toBe(
      'Pick at least one question from the library.',
    );
    const refused = await eventRoute(code, eventId, 'start', host);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { code: 'SETUP_INCOMPLETE' } });

    // The host adds an item from setup and picks it, in as many sittings as needed.
    const prompt = `Largest planet ${unique()}?`;
    const added = await eventRoute<{ item: LibraryItem }>(code, eventId, 'library', host, {
      data: { prompt, answer: 'Jupiter' },
    });
    expect(added.status).toBe(201);
    const itemId = added.body.item.id;
    const listed = await invoke<{ items: LibraryItem[] }>(
      `game-nights/${code}/events/${eventId}/library`,
      host,
    );
    expect(listed.body.items.find((item) => item.id === itemId)).toMatchObject({ used: false });
    const saved = await eventRoute<{ incomplete: string | null; setup: { questions: unknown[] } }>(
      code,
      eventId,
      'setup',
      host,
      { setup: { itemIds: [itemId], fromLibrary: true } },
    );
    expect(saved.status).toBe(200);
    expect(saved.body.incomplete).toBeNull();
    expect(saved.body.setup.questions).toEqual([{ prompt, answer: 'Jupiter' }]);
    expect((await hostEvent())?.setupIncomplete).toBeNull();
    const unknownItem = await eventRoute<{ changes: string[]; incomplete: string | null }>(
      code,
      eventId,
      'setup',
      host,
      { setup: { itemIds: [itemId, newToken().slice(0, 8)], fromLibrary: true } },
    );
    expect(unknownItem.body.changes).toEqual(['A question no longer in the library was dropped.']);

    // The library item changes before the start: the start shows what changed.
    const changedPrompt = `${prompt} (updated)`;
    await library(`practice/items/${itemId}`, token, {
      data: { prompt: changedPrompt, answer: 'Jupiter' },
    });
    const started = await eventRoute<{ setupChanges: string[] }>(code, eventId, 'start', host);
    expect(started.status).toBe(200);
    expect(started.body.setupChanges).toEqual([`“${changedPrompt}” was updated from the library.`]);
    // Shown to the room at the start, so it is used at once, before the event ends.
    const shown = (await items(token)).find((item) => item.id === itemId);
    expect(shown?.used).toBe(true);
    expect(shown?.usage.map((entry) => entry.gameNightId)).toEqual([tournament.gameNightId]);

    for (const player of [alex, bea]) {
      await eventAction(
        code,
        eventId,
        { playerToken: player.token },
        {
          type: 'answer',
          payload: { text: 'Jupiter' },
        },
      );
    }
    const finished = await eventRoute(code, eventId, 'finish', host, { confirm: true });
    expect(finished.status).toBe(200);
    const used = (await items(token)).find((item) => item.id === itemId);
    expect(used?.used).toBe(true);
    expect(used?.usage.map((entry) => entry.gameNightId)).toEqual([tournament.gameNightId]);

    // A used item keeps its answer and is archived rather than deleted.
    const answerChange = await library(`practice/items/${itemId}`, token, {
      data: { prompt: changedPrompt, answer: 'Saturn' },
    });
    expect(answerChange.status).toBe(409);
    const kept = await library<{ deleted: boolean; archived: boolean }>(
      `practice/items/${itemId}/delete`,
      token,
      {},
    );
    expect(kept.body).toEqual({ deleted: false, archived: true });

    // A cancelled event still records the items it reached.
    const another = await library<{ item: LibraryItem }>('practice/items', token, {
      data: { prompt: `Smallest planet ${unique()}?`, answer: 'Mercury' },
    });
    const second = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Cancelled round',
      config: { questions: [], secondsPerQuestion: 60, fromLibrary: true },
    });
    await eventRoute(code, second.body.event.id, 'setup', host, {
      setup: { itemIds: [another.body.item.id], fromLibrary: true },
    });
    expect((await eventRoute(code, second.body.event.id, 'start', host)).status).toBe(200);
    expect((await eventRoute(code, second.body.event.id, 'cancel', host)).status).toBe(200);
    expect((await items(token)).find((item) => item.id === another.body.item.id)?.used).toBe(true);

    // Deleting the tournament frees every item it used, including those marked mid-event.
    const removed = await invoke(`game-nights/${code}/delete`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      deviceId: newDeviceId(),
      body: { adminPin: '13579' },
    });
    expect(removed.status).toBe(200);
    const freed = await items(token);
    expect(freed.find((item) => item.id === another.body.item.id)?.used).toBe(false);
    expect(freed.find((item) => item.id === itemId)?.used).toBe(false);
  });
});
