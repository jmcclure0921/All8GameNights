// A library of more than a thousand items as a CSV file: downloaded, uploaded into a
// library without them, and uploaded again with everything already present. The upload
// goes in parts, as the library page sends it. Prints how long each step took and how
// large the download was.
import { describe, expect, it } from 'vitest';
import { readCsvRows, writeCsvRows } from '../../src/features/library/csv-rows';
import { checkInParts, saveInParts } from '../../src/features/library/import-batches';
import type { ImportLineResult } from '../../src/features/library/library-api';
import { hashToken, invoke, newDeviceId, newToken, withDatabase } from './helpers';
import { databaseConfigured, functionsConfigured, integrationEnvironment } from './setup';

const COUNT = 1200;
type Imported = { results: ImportLineResult[]; saved: number; error?: { message: string } };

async function openLibrary() {
  const token = newToken();
  const opened = await invoke('library/session', {
    method: 'POST',
    body: { pin: integrationEnvironment.organiserPin, tokenHash: hashToken(token) },
  });
  expect(opened.status).toBe(201);
  return token;
}

async function timed<T>(work: () => Promise<T>): Promise<[T, number]> {
  const started = performance.now();
  const result = await work();
  return [result, Math.round(performance.now() - started)];
}

function upload(
  token: string,
  rows: Record<string, string>[],
  dryRun: boolean,
  pending?: unknown[],
) {
  return invoke<Imported>('library/quiz-board/import', {
    method: 'POST',
    libraryToken: token,
    body: { rows, dryRun, ...(pending ? { pending } : {}) },
  });
}

/** One part, as the library page sends it: a refused request throws. */
function sender(token: string) {
  return async (part: Record<string, string>[], dryRun: boolean, pending: unknown[]) => {
    const sent = await upload(token, part, dryRun, pending);
    if (sent.status !== 200) throw new Error(sent.body.error?.message ?? `HTTP ${sent.status}`);
    return sent.body;
  };
}

async function forget(category: string) {
  await withDatabase((client) =>
    client.query(
      `delete from library_items where type_key = 'quiz-board' and data->>'category' = $1`,
      [category],
    ),
  );
}

describe.skipIf(!functionsConfigured || !databaseConfigured)('a large library as CSV', () => {
  it(`downloads ${COUNT} questions and uploads them whole, twice`, async () => {
    const token = await openLibrary();
    const send = sender(token);
    const category = `Scale ${newDeviceId().slice(0, 8)}`;
    const columns = ['category', 'level', 'question', 'answer'];
    const generated = Array.from({ length: COUNT }, (_, index) => ({
      category,
      level: String((index % 5) + 1),
      question: `Generated question ${index + 1}, "number" ${index + 1} of ${COUNT}?`,
      answer: `Answer ${index + 1}`,
    }));
    try {
      const [made, makeMs] = await timed(() => saveInParts(generated, send));
      expect(made.error).toBeNull();
      expect(made.saved).toBe(COUNT);

      const [exported, downloadMs] = await timed(() =>
        invoke<{ columns: string[]; readOnly: string[]; rows: Record<string, string>[] }>(
          'library/quiz-board/export',
          { libraryToken: token },
        ),
      );
      expect(exported.status).toBe(200);
      const bytes = JSON.stringify(exported.body).length;
      const text = writeCsvRows(
        exported.body.columns,
        exported.body.rows.filter((row) => row.category === category),
      );
      const file = readCsvRows(text, columns, exported.body.readOnly);
      expect(file.rows).toHaveLength(COUNT);
      // The line each row was on, for the preview: one header line, then a line each.
      expect(file.lines[COUNT - 1]).toBe(COUNT + 1);

      // Into a library without them. A repeat of the first row at the end of the file, in
      // a later part than the row it repeats, is found in the dry run.
      await forget(category);
      const withRepeat = [...file.rows, { ...file.rows[0], id: '' }];
      const [dry, dryMs] = await timed(() => checkInParts(withRepeat, send));
      expect(dry).toHaveLength(COUNT + 1);
      expect(dry.slice(0, COUNT).every((result) => result.status === 'new')).toBe(true);
      expect(dry[COUNT]).toMatchObject({ status: 'refused', present: true });
      const fresh = withRepeat.filter((_row, index) => dry[index].status === 'new');
      const [saved, saveMs] = await timed(() => saveInParts(fresh, send));
      expect(saved).toMatchObject({ error: null, saved: COUNT, through: COUNT });

      const [again, againMs] = await timed(() => checkInParts(file.rows, send));
      expect(again.every((result) => result.status === 'refused' && result.present)).toBe(true);

      // More than one request takes is refused before anything is checked.
      const tooMany = await upload(
        token,
        Array.from({ length: 501 }, () => generated[0]),
        true,
      );
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.error?.message).toMatch(/500/);
      // Earlier parts' items ride along with a dry run only.
      const saveWithPending = await upload(token, [generated[0]], false, [{}]);
      expect(saveWithPending.status).toBe(400);

      console.log(
        [
          `---- A library of ${COUNT} questions as CSV ----`,
          `make ${makeMs} ms; download ${downloadMs} ms (${exported.body.rows.length} items in the library, ${Math.round(bytes / 1024)} KB of JSON; CSV of ours ${Math.round(text.length / 1024)} KB)`,
          `dry run into a library without them ${dryMs} ms; save ${saveMs} ms; upload again ${againMs} ms`,
        ].join('\n'),
      );
    } finally {
      await forget(category);
    }
  }, 300_000);
});
