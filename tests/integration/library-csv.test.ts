// Libraries as CSV files, through the real library service: a download reads back into an
// empty library as the same items, uploading it again finds every item already present,
// files are not carried, and the starter files in data/ load cleanly. Also what the library
// area sorts and filters by. The CSV text is written and read by the app's own code.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCsvRows, writeCsvRows } from '../../src/features/library/csv-rows';
import { hashToken, invoke, newDeviceId, newToken } from './helpers';
import { functionsConfigured, integrationEnvironment } from './setup';

type ErrorBody = { error?: { code: string; message: string } };
interface Item {
  id: string;
  data: Record<string, unknown>;
  used: boolean;
  addedAt: string | null;
  fields: Record<string, unknown>;
}
interface Checked {
  status: 'new' | 'refused' | 'invalid';
  present?: boolean;
  reason?: string;
}
interface Exported {
  columns: string[];
  readOnly: string[];
  rows: Record<string, string>[];
}

const unique = () => newDeviceId().slice(0, 8);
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

function library<T>(route: string, token: string, body?: unknown) {
  return invoke<T & ErrorBody>(`library/${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    libraryToken: token,
    body,
  });
}

async function itemsOf(token: string, typeKey: string): Promise<Item[]> {
  const listed = await library<{ items: Item[] }>(`${typeKey}/items`, token);
  expect(listed.status).toBe(200);
  return listed.body.items;
}

/** The download as the app makes it: the rows given, written as CSV text and read back. */
async function downloadAndRead(
  token: string,
  typeKey: string,
  keep: (row: Record<string, string>) => boolean,
) {
  const exported = await library<Exported>(`${typeKey}/export`, token);
  expect(exported.status).toBe(200);
  const columns = exported.body.columns.filter(
    (column) => !exported.body.readOnly.includes(column),
  );
  const text = writeCsvRows(exported.body.columns, exported.body.rows.filter(keep));
  return { text, read: readCsvRows(text, columns, exported.body.readOnly), columns };
}

async function check(
  token: string,
  typeKey: string,
  rows: Record<string, string>[],
  dryRun = true,
) {
  const result = await library<{ results: Checked[]; saved: number }>(`${typeKey}/import`, token, {
    rows,
    dryRun,
  });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body;
}

async function remove(token: string, typeKey: string, ids: string[]) {
  for (const id of ids) {
    const removed = await library<{ deleted: boolean }>(`${typeKey}/items/${id}/delete`, token, {});
    expect(removed.body.deleted).toBe(true);
  }
}

describe.skipIf(!functionsConfigured)('libraries as CSV files', () => {
  it('lists what each library sorts and filters by, with every item’s values', async () => {
    const token = await openLibrary();
    const types = await library<{
      types: { key: string; fields: { key: string }[]; exportColumns: string[] | null }[];
    }>('types', token);
    const byKey = Object.fromEntries(types.body.types.map((type) => [type.key, type]));
    expect(byKey['quiz-board'].fields.map((field) => field.key)).toEqual([
      'category',
      'difficulty',
      'kind',
      'used',
      'added',
    ]);
    expect(byKey.challenges.fields.map((field) => field.key)).toEqual([
      'equipment',
      'form',
      'time',
      'attempts',
      'used',
      'added',
    ]);
    expect(byKey['quiz-board'].exportColumns).toEqual(['used', 'archived', 'added', 'files', 'id']);

    const tag = unique();
    const created = await library<{ item: Item }>('quiz-board/items', token, {
      data: {
        category: `Fields ${tag}`,
        level: 'final',
        question: `Sorted ${tag}?`,
        answer: 'Yes',
      },
    });
    expect(created.status).toBe(201);
    const [listed] = (await itemsOf(token, 'quiz-board')).filter(
      (item) => item.id === created.body.item.id,
    );
    expect(listed.fields).toMatchObject({
      category: `Fields ${tag}`,
      difficulty: 'Final',
      kind: 'Text',
      used: 'Never used',
    });
    expect(Date.parse(listed.addedAt as string)).toBeGreaterThan(Date.now() - 10 * 60_000);
    await remove(token, 'quiz-board', [listed.id]);
  });

  it('reads a Quiz Board download back into an empty library as the same questions', async () => {
    const token = await openLibrary();
    const tag = unique();
    const questions = [
      { category: `CSV ${tag}`, level: 1, question: `Plain ${tag}?`, answer: 'Plain' },
      {
        category: `CSV ${tag}`,
        level: 'final',
        question: `Commas, "quotes" and more ${tag}?`,
        answer: '=1+1, or @two',
      },
      { category: `CSV ${tag}`, level: 3, question: `-1 or +1 ${tag}?`, answer: '-1' },
    ];
    for (const data of questions) {
      expect((await library('quiz-board/items', token, { data })).status).toBe(201);
    }
    // One with a picture: CSV does not carry files.
    const bytes = Buffer.concat([PNG, Buffer.from(tag)]);
    const registered = await library<{ fileId: string; uploadUrl: string | null }>(
      'quiz-board/files',
      token,
      {
        name: 'picture.png',
        size: bytes.length,
        mime: 'image/png',
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    );
    if (registered.body.uploadUrl) {
      const put = await fetch(`${integrationEnvironment.url}${registered.body.uploadUrl}`, {
        method: 'PUT',
        headers: { 'content-type': 'image/png', 'x-upsert': 'true' },
        body: bytes,
      });
      expect(put.ok).toBe(true);
    }
    expect(
      (
        await library('quiz-board/items', token, {
          data: {
            category: `CSV ${tag}`,
            level: 2,
            question: `Who is this ${tag}?`,
            answer: 'A dot',
            media: { kind: 'image', file: { $file: registered.body.fileId } },
          },
        })
      ).status,
    ).toBe(201);
    const mine = (row: Record<string, string>) => row.category === `CSV ${tag}`;

    const { text, read } = await downloadAndRead(token, 'quiz-board', mine);
    expect(text).toContain(`"'=1+1, or @two"`);
    expect(read.rows).toHaveLength(4);
    expect(read.rows.find((row) => row.question.startsWith('Who'))?.files).toBe('1');

    // Uploaded again into the same library: everything is already there.
    const again = await check(token, 'quiz-board', read.rows);
    expect(again.results.every((result) => result.present)).toBe(true);

    // Into a library without them: the text questions come back as they were.
    const before = (await itemsOf(token, 'quiz-board')).filter(
      (item) => item.data.category === `CSV ${tag}`,
    );
    await remove(
      token,
      'quiz-board',
      before.map((item) => item.id),
    );
    const dry = await check(token, 'quiz-board', read.rows);
    const statuses = dry.results.map((result) => result.status);
    expect(statuses.filter((status) => status === 'new')).toHaveLength(3);
    const withFile = dry.results[read.rows.findIndex((row) => row.question.startsWith('Who'))];
    expect(withFile).toMatchObject({ status: 'refused' });
    expect(withFile.reason).toMatch(/file/);
    const saved = await check(
      token,
      'quiz-board',
      read.rows.filter((_row, index) => dry.results[index].status === 'new'),
      false,
    );
    expect(saved.saved).toBe(3);
    const after = (await itemsOf(token, 'quiz-board')).filter(
      (item) => item.data.category === `CSV ${tag}`,
    );
    expect(
      after
        .map((item) => item.data)
        .sort((a, b) => String(a.question).localeCompare(String(b.question))),
    ).toEqual([...questions].sort((a, b) => a.question.localeCompare(b.question)));
    const repeat = await check(
      token,
      'quiz-board',
      read.rows.filter((row) => row.files === '0'),
    );
    expect(repeat.results.every((result) => result.status === 'refused' && result.present)).toBe(
      true,
    );
    await remove(
      token,
      'quiz-board',
      after.map((item) => item.id),
    );
  });

  it('reads a Challenges download back into an empty library as the same challenges', async () => {
    const token = await openLibrary();
    const tag = unique();
    const challenges = [
      {
        name: `Duel ${tag}`,
        instructions: 'First to three, wins.',
        form: 'matched',
        sideSize: 1,
        equipment: [`Console ${tag}`, `Pad ${tag}`],
        attempts: 3,
        passesNeeded: 1,
        timeLimitSeconds: 600,
      },
      {
        name: `Solo run ${tag}`,
        instructions: '',
        form: 'solo',
        sideSize: null,
        equipment: [],
        attempts: 1,
        passesNeeded: 1,
        timeLimitSeconds: null,
      },
      {
        name: `Pairs ${tag}`,
        instructions: 'Say "go".',
        form: 'matched',
        sideSize: 2,
        equipment: [`Console ${tag}`],
        attempts: 3,
        passesNeeded: 2,
        timeLimitSeconds: 90,
      },
    ];
    for (const data of challenges) {
      expect((await library('challenges/items', token, { data })).status).toBe(201);
    }
    const mine = (row: Record<string, string>) => row.name.endsWith(tag);
    const { read } = await downloadAndRead(token, 'challenges', mine);
    expect(read.rows.map((row) => row.form).sort()).toEqual(['1v1', '2v2', 'solo']);

    const again = await check(token, 'challenges', read.rows);
    expect(again.results.every((result) => result.present)).toBe(true);

    const before = (await itemsOf(token, 'challenges')).filter((item) =>
      String(item.data.name).endsWith(tag),
    );
    await remove(
      token,
      'challenges',
      before.map((item) => item.id),
    );
    const saved = await check(token, 'challenges', read.rows, false);
    expect(saved.saved).toBe(3);
    const after = (await itemsOf(token, 'challenges')).filter((item) =>
      String(item.data.name).endsWith(tag),
    );
    const byName = (list: { name: unknown }[]) =>
      [...list].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    expect(byName(after.map((item) => item.data as { name: unknown }))).toEqual(byName(challenges));
    // Without ids (as a file made by hand): still found already present, by name.
    const handMade = read.rows.map((row) =>
      Object.fromEntries(Object.entries(row).filter(([column]) => column !== 'id')),
    );
    const repeat = await check(token, 'challenges', handMade);
    expect(repeat.results.every((result) => result.status === 'refused' && result.present)).toBe(
      true,
    );
    await remove(
      token,
      'challenges',
      after.map((item) => item.id),
    );
  });

  it('loads the starter files cleanly (checked, not saved)', async () => {
    const token = await openLibrary();
    const file = (...parts: string[]) =>
      readFileSync(path.resolve(process.cwd(), 'data', ...parts), 'utf8');
    const readOnly = ['used', 'archived', 'added', 'files', 'id'];

    const questions = readCsvRows(
      file('quiz-board', 'starter-questions.csv'),
      ['category', 'level', 'question', 'answer'],
      readOnly,
    );
    expect(questions.rows).toHaveLength(144);
    const checkedQuestions = await check(token, 'quiz-board', questions.rows);
    const bad = checkedQuestions.results.filter(
      (result) => result.status !== 'new' && !result.present,
    );
    expect(bad).toEqual([]);

    const lines = file('quiz-board', 'starter-questions.txt')
      .split(/\r?\n/)
      .filter((line) => line.trim());
    expect(lines).toHaveLength(144);
    const pasted = await library<{ results: Checked[] }>('quiz-board/import', token, {
      lines,
      dryRun: true,
    });
    expect(
      pasted.body.results.filter((result) => result.status !== 'new' && !result.present),
    ).toEqual([]);

    const challenges = readCsvRows(
      file('challenges', 'starter-challenges.csv'),
      ['name', 'form', 'time', 'attempts', 'equipment', 'instructions'],
      readOnly,
    );
    expect(challenges.rows).toHaveLength(42);
    const checkedChallenges = await check(token, 'challenges', challenges.rows);
    expect(
      checkedChallenges.results.filter((result) => result.status !== 'new' && !result.present),
    ).toEqual([]);
  });

  it('refuses an upload that is not rows of text', async () => {
    const token = await openLibrary();
    const refused = await library('challenges/import', token, {
      rows: [{ name: 1 }],
      dryRun: true,
    });
    expect(refused.status).toBe(400);
    const empty = await check(token, 'challenges', [{ name: ' ', form: '' }]);
    expect(empty.results[0]).toMatchObject({ status: 'invalid' });
  });
});
