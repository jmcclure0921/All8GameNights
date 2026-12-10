// The additions: tie-breakers (in an event and for the tournament's win), library files
// with signed addresses, pasted bulk import, and the practice event exercising them.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  adjustScore,
  createEvent,
  eventAction,
  eventRoute,
  eventView,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  scores,
  snapshot,
  tournamentWithPlayers,
  withDatabase,
  type CheckedInPlayer,
  type SnapshotEvent,
} from './helpers';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

type ErrorBody = { error?: { code: string; message: string } };

interface TieView {
  groups: { place: number; ids: string[]; settled: boolean; order: string[][] | null }[];
  available: { key: string; name: string }[];
  running: string | null;
}

type TieEvent = SnapshotEvent & {
  role: string;
  parentEventId: string | null;
  tie: TieView | null;
  results: SnapshotEvent['results'] & { tieBreaks?: unknown; recap?: unknown };
};

const unique = () => newDeviceId().slice(0, 8);
const sameSet = (left: string[], right: string[]) =>
  left.length === right.length && left.every((id) => right.includes(id));

async function eventsOf(code: string, credentials = {}) {
  const snap = await snapshot(code, credentials);
  expect(snap.status).toBe(200);
  return snap.body.gameNight.events as TieEvent[];
}

/**
 * A practice round of one question with tie-breaking on: `correct` players answer it
 * right, the rest wrong, and the host finishes it.
 */
async function tiedRound(players: number, correct: number) {
  const tournament = await tournamentWithPlayers(players, 'Tied');
  const code = tournament.spectatorCode;
  const host = { adminToken: tournament.adminToken };
  const created = await createEvent(code, tournament.adminToken, {
    typeKey: 'practice',
    title: 'Tied round',
    config: {
      questions: [{ prompt: 'One plus one?', answer: '2' }],
      secondsPerQuestion: 120,
      breakTies: true,
    },
  });
  expect(created.status).toBe(201);
  const eventId = created.body.event.id;
  expect((await eventRoute(code, eventId, 'start', host)).status).toBe(200);
  for (const [index, player] of tournament.players.entries()) {
    const answered = await eventAction(
      code,
      eventId,
      { playerToken: player.token },
      {
        type: 'answer',
        payload: { text: index < correct ? '2' : '3' },
      },
    );
    expect(answered.status).toBe(200);
  }
  expect((await eventAction(code, eventId, host, { type: 'next' })).status).toBe(200);
  const finished = await eventRoute<{ status: string; tie?: TieView }>(
    code,
    eventId,
    'finish',
    host,
  );
  expect(finished.status).toBe(200);
  return { tournament, code, host, eventId, finished };
}

describe.skipIf(!functionsConfigured)('tie-breakers in an event', () => {
  it('waits for the tie, goes back, then settles it with the host-decides tie-breaker', async () => {
    const { tournament, code, host, eventId, finished } = await tiedRound(3, 2);
    const [alex, blake, casey] = tournament.players;
    expect(finished.body.status).toBe('tiebreak');
    let event = (await eventsOf(code)).find((entry) => entry.id === eventId)!;
    expect(event.status).toBe('tiebreak');
    expect(event.tie?.groups).toEqual([expect.objectContaining({ place: 1, settled: false })]);
    expect(sameSet(event.tie!.groups[0].ids, [alex.participantId, blake.participantId])).toBe(true);
    expect(event.tie?.available.map((option) => option.key)).toContain('host-decides');
    // Nothing is scored while the tie waits.
    expect((await scores(code)).body.entries).toHaveLength(0);

    // Only the host decides; while nothing is settled they can go back to the event.
    const byPlayer = await eventRoute(code, eventId, 'tiebreak/back', {
      playerToken: alex.token,
    });
    expect(byPlayer.status).toBe(403);
    const back = await eventRoute(code, eventId, 'tiebreak/back', host);
    expect(back.status).toBe(200);
    event = (await eventsOf(code)).find((entry) => entry.id === eventId)!;
    expect(event.status).toBe('active');
    expect(event.view).toMatchObject({ done: true });

    // Finish again: the tie returns. The host starts a tie-breaker for it.
    expect((await eventRoute<{ status: string }>(code, eventId, 'finish', host)).body.status).toBe(
      'tiebreak',
    );
    const started = await eventRoute<{ tiebreakEventId: string }>(code, eventId, 'tiebreak', host, {
      group: 0,
      typeKey: 'host-decides',
    });
    expect(started.status).toBe(200);
    const childId = started.body.tiebreakEventId;
    const events = await eventsOf(code);
    const child = events.find((entry) => entry.id === childId)!;
    expect(child).toMatchObject({
      status: 'active',
      role: 'tiebreaker',
      parentEventId: eventId,
      typeKey: 'host-decides',
    });
    // Only the tied players are in the tie-breaker.
    expect(
      sameSet(
        child.players.map((player) => player.participantId),
        [alex.participantId, blake.participantId],
      ),
    ).toBe(true);
    expect(events.find((entry) => entry.id === eventId)!.tie?.running).toBe(childId);

    // No other event may start, and the tournament cannot end, while the tie waits.
    const other = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Next round',
    });
    const blocked = await eventRoute<ErrorBody>(code, other.body.event.id, 'start', host);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error?.code).toBe('EVENT_ACTIVE');
    const ending = await invoke<ErrorBody>(`game-nights/${code}/complete`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: {},
    });
    expect(ending.body.error?.code).toBe('EVENT_ACTIVE');

    // A tied player sees who is tied but cannot decide.
    const seen = await eventView(code, childId, { playerToken: alex.token });
    expect(seen.body.view).toMatchObject({ order: null });
    const refused = await eventAction(
      code,
      childId,
      { playerToken: alex.token },
      {
        type: 'decide',
        payload: { order: [[alex.participantId], [blake.participantId]] },
      },
    );
    expect(refused.status).toBe(403);
    // A part-order is refused.
    const partial = await eventAction(code, childId, host, {
      type: 'decide',
      payload: { order: [[blake.participantId]] },
    });
    expect(partial.status).toBe(400);
    const decided = await eventAction(code, childId, host, {
      type: 'decide',
      payload: { order: [[blake.participantId], [alex.participantId]] },
    });
    expect(decided.status).toBe(200);
    const done = await eventRoute<{ status: string }>(code, childId, 'finish', host);
    expect(done.status).toBe(200);

    // The event finished with the tie-break: the winner of it gets the extra point.
    event = (await eventsOf(code)).find((entry) => entry.id === eventId)!;
    expect(event.status).toBe('finished');
    expect(event.results?.players[blake.participantId]).toEqual({ points: 2, possible: 2 });
    expect(event.results?.players[alex.participantId]).toEqual({ points: 1, possible: 2 });
    expect(event.results?.players[casey.participantId]).toEqual({ points: 0, possible: 1 });
    expect(event.results?.tieBreaks).toEqual([
      {
        ids: expect.any(Array),
        order: [[blake.participantId], [alex.participantId]],
      },
    ]);
    // The tie-breaker itself scores nothing.
    const entries = (await scores(code)).body.entries;
    expect(entries.every((entry) => entry.eventId === eventId)).toBe(true);
    expect(entries).toHaveLength(3);
    // The next event can start now.
    expect((await eventRoute(code, other.body.event.id, 'start', host)).status).toBe(200);
  });

  it('asks again for entrants a tie-breaker leaves level, and lets a tie stand', async () => {
    const { tournament, code, host, eventId } = await tiedRound(3, 3);
    const [alex, blake, casey] = tournament.players;
    const started = await eventRoute<{ tiebreakEventId: string }>(code, eventId, 'tiebreak', host, {
      group: 0,
      typeKey: 'host-decides',
    });
    const childId = started.body.tiebreakEventId;
    // Cancelling the tie-breaker returns to the tie screen; another can start.
    expect((await eventRoute(code, childId, 'cancel', host)).status).toBe(200);
    let event = (await eventsOf(code)).find((entry) => entry.id === eventId)!;
    expect(event.status).toBe('tiebreak');
    expect(event.tie?.running).toBeNull();

    const again = await eventRoute<{ tiebreakEventId: string }>(code, eventId, 'tiebreak', host, {
      group: 0,
      typeKey: 'host-decides',
    });
    const secondId = again.body.tiebreakEventId;
    await eventAction(code, secondId, host, {
      type: 'decide',
      payload: { order: [[alex.participantId, casey.participantId], [blake.participantId]] },
    });
    expect((await eventRoute(code, secondId, 'finish', host)).status).toBe(200);

    // Alex and Casey are still level: a new group for just them.
    event = (await eventsOf(code)).find((entry) => entry.id === eventId)!;
    expect(event.status).toBe('tiebreak');
    expect(event.tie?.groups).toHaveLength(2);
    expect(event.tie?.groups[0].settled).toBe(true);
    expect(event.tie?.groups[1]).toMatchObject({ place: 1, settled: false });
    expect(sameSet(event.tie!.groups[1].ids, [alex.participantId, casey.participantId])).toBe(true);
    // Something is settled now, so there is no going back.
    const back = await eventRoute<ErrorBody>(code, eventId, 'tiebreak/back', host);
    expect(back.status).toBe(409);

    const stood = await eventRoute<{ status: string }>(code, eventId, 'tiebreak', host, {
      group: 1,
      stand: true,
    });
    expect(stood.body.status).toBe('finished');
    event = (await eventsOf(code)).find((entry) => entry.id === eventId)!;
    // First place is shared by Alex and Casey, each with the extra point.
    expect(event.results?.players[alex.participantId].points).toBe(2);
    expect(event.results?.players[casey.participantId].points).toBe(2);
    expect(event.results?.players[blake.participantId].points).toBe(1);
  });
});

async function levelTournament(names: string) {
  const tournament = await tournamentWithPlayers(3, names);
  const [first, second, third] = tournament.players;
  for (const [player, delta] of [
    [first, 5],
    [second, 5],
    [third, 2],
  ] as [CheckedInPlayer, number][]) {
    const adjusted = await adjustScore(tournament.spectatorCode, tournament.adminToken, {
      participantId: player.participantId,
      delta,
      reason: 'Warm-up',
    });
    expect(adjusted.status).toBe(201);
  }
  return tournament;
}

function complete(code: string, adminToken: string, ties?: string) {
  return invoke<
    ErrorBody & {
      error?: { tied?: { participantId: string }[] };
      gameNight: { status: string; winners: { displayName: string }[]; jointWinners?: boolean };
      tiebreakEventId?: string;
    }
  >(`game-nights/${code}/complete`, {
    method: 'POST',
    adminToken,
    body: ties ? { ties } : {},
  });
}

describe.skipIf(!functionsConfigured)('a tie for the tournament win', () => {
  it('asks how to settle it, and joint winners share the win', async () => {
    const tournament = await levelTournament('Joint');
    const asked = await complete(tournament.spectatorCode, tournament.adminToken);
    expect(asked.status).toBe(409);
    expect(asked.body.error?.code).toBe('TIE_UNDECIDED');
    expect(
      sameSet(
        (asked.body.error?.tied ?? []).map((player) => player.participantId),
        tournament.players.slice(0, 2).map((player) => player.participantId),
      ),
    ).toBe(true);
    const joint = await complete(tournament.spectatorCode, tournament.adminToken, 'joint');
    expect(joint.status).toBe(200);
    expect(joint.body.gameNight.status).toBe('completed');
    expect(joint.body.gameNight.winners).toHaveLength(2);
    expect(joint.body.gameNight.jointWinners).toBe(true);
  });

  it('settles it with a tie-breaker the admin hosts, then completes', async () => {
    const tournament = await levelTournament('Decider');
    const code = tournament.spectatorCode;
    const [first, second] = tournament.players;
    const started = await complete(code, tournament.adminToken, 'tiebreak');
    expect(started.status).toBe(200);
    expect(started.body.gameNight.status).toBe('active');
    const tiebreakId = started.body.tiebreakEventId!;
    const event = (await eventsOf(code, { adminToken: tournament.adminToken })).find(
      (entry) => entry.id === tiebreakId,
    )!;
    expect(event).toMatchObject({
      role: 'tiebreaker',
      parentEventId: null,
      status: 'active',
      viewerIsHost: true,
    });
    expect(event.players).toHaveLength(2);
    const decided = await eventAction(
      code,
      tiebreakId,
      { adminToken: tournament.adminToken },
      {
        type: 'decide',
        payload: { order: [[second.participantId], [first.participantId]] },
      },
    );
    expect(decided.status).toBe(200);
    expect(
      (await eventRoute(code, tiebreakId, 'finish', { adminToken: tournament.adminToken })).status,
    ).toBe(200);
    const after = await snapshot(code);
    expect(after.body.gameNight.status).toBe('completed');
    const winners = (after.body.gameNight as unknown as { winners: { displayName: string }[] })
      .winners;
    expect(winners).toHaveLength(1);
    const names = after.body.gameNight.participants;
    expect(winners[0].displayName).toBe(
      names.find((participant) => participant.id === second.participantId)!.displayName,
    );
    if (databaseConfigured) {
      const hall = await withDatabase((db) =>
        db.query<{ participant_id: string; winner: boolean }>(
          `select participant_id, winner from public.hall_tournament_players
           where game_night_id = $1 and winner`,
          [tournament.gameNightId],
        ),
      );
      expect(hall.rows.map((row) => row.participant_id)).toEqual([second.participantId]);
    }
  });

  it('asks again when the tie-breaker leaves some players level for first', async () => {
    const tournament = await tournamentWithPlayers(3, 'Again');
    const code = tournament.spectatorCode;
    for (const player of tournament.players) {
      await adjustScore(code, tournament.adminToken, {
        participantId: player.participantId,
        delta: 4,
        reason: 'Warm-up',
      });
    }
    const [a, b, c] = tournament.players.map((player) => player.participantId);
    const started = await complete(code, tournament.adminToken, 'tiebreak');
    const tiebreakId = started.body.tiebreakEventId!;
    await eventAction(
      code,
      tiebreakId,
      { adminToken: tournament.adminToken },
      {
        type: 'decide',
        payload: { order: [[a, b], [c]] },
      },
    );
    await eventRoute(code, tiebreakId, 'finish', { adminToken: tournament.adminToken });
    expect((await snapshot(code)).body.gameNight.status).toBe('active');
    const asked = await complete(code, tournament.adminToken);
    expect(asked.body.error?.code).toBe('TIE_UNDECIDED');
    expect(
      sameSet(
        (asked.body.error?.tied ?? []).map((player) => player.participantId),
        [a, b],
      ),
    ).toBe(true);
    const joint = await complete(code, tournament.adminToken, 'joint');
    expect(joint.body.gameNight.winners).toHaveLength(2);
  });
});

// ---- Library files and import -----------------------------------------------------

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function openLibrary() {
  const token = newToken();
  const opened = await invoke('library/session', {
    method: 'POST',
    body: { pin: integrationEnvironment.organiserPin, tokenHash: hashToken(token) },
  });
  expect(opened.status).toBe(201);
  return token;
}

function library<T>(path: string, token: string | undefined, body?: unknown) {
  return invoke<T & ErrorBody>(`library/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    libraryToken: token,
    body,
  });
}

function storageUrl(path: string) {
  return `${integrationEnvironment.url}${path}`;
}

/** Registers and uploads a file; returns its id. */
async function upload(token: string, bytes: Buffer, mime = 'image/png') {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const registered = await library<{ fileId: string; uploadUrl: string | null }>(
    'practice/files',
    token,
    { name: 'secret-name.png', size: bytes.length, mime, sha256 },
  );
  expect(registered.status).toBe(201);
  if (registered.body.uploadUrl) {
    expect(registered.body.uploadUrl.startsWith('/storage/v1/')).toBe(true);
    const put = await fetch(storageUrl(registered.body.uploadUrl), {
      method: 'PUT',
      headers: { 'content-type': mime, 'x-upsert': 'true' },
      body: bytes,
    });
    expect(put.ok).toBe(true);
  }
  return registered.body;
}

/** A PNG with a different hash each time: the same picture with a text chunk appended. */
function distinctPng() {
  return Buffer.concat([PNG, Buffer.from(unique())]);
}

describe.skipIf(!functionsConfigured)('library files', () => {
  it('checks type and size, de-duplicates by hash, and signs addresses', async () => {
    const token = await openLibrary();
    const sha = 'a'.repeat(64);
    const wrongType = await library('practice/files', token, {
      name: 'notes.txt',
      size: 10,
      mime: 'text/plain',
      sha256: sha,
    });
    expect(wrongType.status).toBe(415);
    expect(wrongType.body.error?.code).toBe('UNSUPPORTED_MEDIA');
    const tooBig = await library('practice/files', token, {
      name: 'huge.png',
      size: 5 * 1024 * 1024 + 1,
      mime: 'image/png',
      sha256: sha,
    });
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error?.code).toBe('FILE_TOO_LARGE');
    const bigSound = await library('practice/files', token, {
      name: 'song.mp3',
      size: 10 * 1024 * 1024 + 1,
      mime: 'audio/mpeg',
      sha256: sha,
    });
    expect(bigSound.status).toBe(413);
    // Without a library session nothing can be uploaded.
    expect((await library('practice/files', undefined, { name: 'x' })).status).toBe(401);

    const bytes = distinctPng();
    const first = await upload(token, bytes);
    expect(first.uploadUrl).not.toBeNull();
    const second = await upload(token, bytes);
    expect(second).toEqual({ fileId: first.fileId, uploadUrl: null });

    // An item refers to it; an unknown file is refused.
    const unknown = await library('practice/items', token, {
      data: {
        prompt: `Unknown file ${unique()}?`,
        answer: 'x',
        image: { $file: newDeviceIdUuid() },
      },
    });
    expect(unknown.status).toBe(400);
    const created = await library<{ item: { id: string } }>('practice/items', token, {
      data: { prompt: `Which picture ${unique()}?`, answer: 'dot', image: { $file: first.fileId } },
    });
    expect(created.status).toBe(201);
    const listed = await library<{ files: Record<string, string> }>('practice/items', token);
    const address = listed.body.files[first.fileId];
    expect(address).toMatch(/^\/storage\/v1\/object\/sign\/library-files\//);
    expect(address).not.toContain('secret-name');
    // The address is stable across refetches and serves the file.
    const again = await library<{ files: Record<string, string> }>('practice/items', token);
    expect(again.body.files[first.fileId]).toBe(address);
    const fetched = await fetch(storageUrl(address));
    expect(fetched.status).toBe(200);
    expect(Buffer.from(await fetched.arrayBuffer()).equals(bytes)).toBe(true);
    // Without a session the library and its addresses are not given out.
    expect((await library('practice/items', undefined)).status).toBe(401);
  });

  it.skipIf(!databaseConfigured)('removes files nothing refers to on the next upload', async () => {
    const token = await openLibrary();
    const orphan = await upload(token, distinctPng());
    const kept = await upload(token, distinctPng());
    await library('practice/items', token, {
      data: { prompt: `Kept picture ${unique()}?`, answer: 'k', image: { $file: kept.fileId } },
    });
    // Both are older than the grace period now.
    await withDatabase((db) =>
      db.query(
        `update public.library_files set created_at = now() - interval '2 hours'
         where id = any($1::uuid[])`,
        [[orphan.fileId, kept.fileId]],
      ),
    );
    await upload(token, distinctPng());
    const left = await withDatabase((db) =>
      db.query<{ id: string }>(`select id from public.library_files where id = any($1::uuid[])`, [
        [orphan.fileId, kept.fileId],
      ]),
    );
    expect(left.rows.map((row) => row.id)).toEqual([kept.fileId]);
    const objects = await withDatabase((db) =>
      db.query(
        `select 1 from storage.objects where bucket_id = 'library-files'
           and name = (select storage_path from public.library_files where id = $1)`,
        [kept.fileId],
      ),
    );
    expect(objects.rowCount).toBe(1);
  });

  it('shows a question’s picture only while that question is on, to every role', async () => {
    const token = await openLibrary();
    const picture = await upload(token, distinctPng());
    const withPicture = await library<{ item: { id: string } }>('practice/items', token, {
      data: {
        prompt: `Second picture ${unique()}?`,
        answer: 'p',
        image: { $file: picture.fileId },
      },
    });
    const tournament = await tournamentWithPlayers(2, 'Picture');
    const code = tournament.spectatorCode;
    const host = { adminToken: tournament.adminToken };
    const created = await createEvent(code, tournament.adminToken, {
      typeKey: 'practice',
      title: 'Picture round',
      config: {
        questions: [{ prompt: 'No picture here?', answer: 'n' }],
        secondsPerQuestion: 120,
        fromLibrary: true,
      },
    });
    const eventId = created.body.event.id;
    await eventRoute(code, eventId, 'setup', host, {
      setup: { itemIds: [withPicture.body.item.id], fromLibrary: true },
    });
    expect((await eventRoute(code, eventId, 'start', host)).status).toBe(200);
    const [alex] = tournament.players;
    // Question 1 has no picture: the next question's file is in nobody's view.
    for (const credentials of [host, { playerToken: alex.token }, {}]) {
      const seen = await eventView(code, eventId, credentials);
      expect(seen.body.view?.image).toBeNull();
      expect(JSON.stringify(seen.body.view)).not.toContain(picture.fileId);
    }
    const snap = await snapshot(code);
    expect(JSON.stringify(snap.body)).not.toContain(picture.fileId);
    await eventAction(code, eventId, host, { type: 'close' });
    await eventAction(code, eventId, host, { type: 'next' });
    // Question 2's picture reaches host, player, and display alike, with a working address.
    for (const credentials of [host, { playerToken: alex.token }, {}]) {
      const seen = await eventView(code, eventId, credentials);
      const image = seen.body.view?.image as { fileId: string; url: string };
      expect(image.fileId).toBe(picture.fileId);
      expect((await fetch(storageUrl(image.url))).status).toBe(200);
    }
    const display = (await snapshot(code)).body.gameNight.events.find(
      (entry) => entry.id === eventId,
    );
    expect((display?.view?.image as { fileId: string }).fileId).toBe(picture.fileId);
  });
});

function newDeviceIdUuid() {
  const hex = newDeviceId();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

describe.skipIf(!functionsConfigured)('pasted import', () => {
  it('checks each line in a dry run, then saves only the new ones', async () => {
    const token = await openLibrary();
    const tag = unique();
    const existing = `Already here ${tag}?`;
    await library('practice/items', token, { data: { prompt: existing, answer: 'yes' } });
    const lines = [
      `First new ${tag}? | one`,
      `${existing} | yes`,
      `First new ${tag}? | again`,
      `No answer ${tag}?`,
      '   ',
      `Pipes ${tag}? | a | b`,
    ];
    const dry = await library<{
      dryRun: boolean;
      results: { status: string; reason?: string; item?: { prompt: string; answer: string } }[];
    }>('practice/import', token, { lines, dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body.results.map((result) => result.status)).toEqual([
      'new',
      'refused',
      'refused',
      'invalid',
      'invalid',
      'new',
    ]);
    // The last column takes the rest of the line.
    expect(dry.body.results[5].item).toEqual({ prompt: `Pipes ${tag}?`, answer: 'a | b' });
    // Nothing was saved by the dry run.
    const before = await library<{ items: { data: { prompt: string } }[] }>(
      'practice/items',
      token,
    );
    expect(before.body.items.some((item) => item.data.prompt === `First new ${tag}?`)).toBe(false);

    const saved = await library<{ saved: number }>('practice/import', token, {
      lines: [lines[0], lines[5]],
      dryRun: false,
    });
    expect(saved.body.saved).toBe(2);
    const after = await library<{ items: { data: { prompt: string } }[] }>('practice/items', token);
    expect(after.body.items.filter((item) => item.data.prompt.includes(tag))).toHaveLength(3);
    // Sending the same lines again refuses them as duplicates.
    const repeat = await library<{ results: { status: string }[] }>('practice/import', token, {
      lines: [lines[0]],
      dryRun: false,
    });
    expect(repeat.body.results[0].status).toBe('refused');
  });
});

describe.skipIf(!databaseConfigured)('database privileges', () => {
  it('gives the public API roles nothing in the public schema', async () => {
    const open = await withDatabase((db) =>
      db.query<{ name: string }>(
        `select c.relname as name from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'S')
           and (has_table_privilege('anon', c.oid, 'select')
             or has_table_privilege('anon', c.oid, 'insert, update, delete')
             or has_table_privilege('authenticated', c.oid, 'select')
             or has_table_privilege('authenticated', c.oid, 'insert, update, delete'))
         union all
         select p.proname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and (has_function_privilege('anon', p.oid, 'execute')
             or has_function_privilege('authenticated', p.oid, 'execute'))`,
      ),
    );
    expect(open.rows.map((row) => row.name)).toEqual([]);
  });
});
