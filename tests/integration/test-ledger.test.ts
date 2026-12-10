// The ledger that takes test-made library items out again: a run that crashed leaves its
// ledger behind, and the next run's sweep removes what it names (and the list names only
// those items used), including what a request cut off by the crash saved, and leaves
// everything else in the library alone.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { notePending, recordResponse, sweepEndedRuns } from '../../scripts/lib/test-ledger.mjs';
import { hashToken, invoke, newToken, withDatabase } from './helpers';
import { databaseConfigured, integrationEnvironment } from './setup';

const ledgerDir = path.resolve(process.cwd(), 'node_modules', '.cache', 'test-library-items');

async function count(sql: string, values: unknown[]) {
  return withDatabase(async (client) => (await client.query(sql, values)).rowCount ?? 0);
}

describe.skipIf(!databaseConfigured)('the test ledger', () => {
  it('sweeps what a crashed run recorded, and nothing else', async () => {
    const token = newToken();
    const opened = await invoke('library/session', {
      method: 'POST',
      body: { pin: integrationEnvironment.organiserPin, tokenHash: hashToken(token) },
    });
    expect(opened.status).toBe(201);
    const tag = newToken().slice(0, 8);
    const gadget = `Ledger gadget ${tag}`;
    const kept = `Ledger keeper ${tag}`;
    const dropped = `Ledger dropped ${tag}`;
    const lost = `Ledger lost ${tag}`;
    const dataOf = (name: string, equipment: string[]) => ({
      name,
      instructions: 'Swept.',
      form: 'solo',
      equipment,
      attempts: 1,
    });
    const make = (name: string, equipment: string[]) =>
      invoke<{ item: { id: string; data: unknown } }>('library/challenges/items', {
        method: 'POST',
        libraryToken: token,
        body: { data: dataOf(name, equipment) },
      });

    // A ledger whose run is gone: a process id no system hands out.
    mkdirSync(ledgerDir, { recursive: true });
    const crashed = path.join(ledgerDir, `crashed-${tag}.ndjson`);
    writeFileSync(crashed, `${JSON.stringify({ pid: 2 ** 22 + 7 })}\n`);
    const swept = await make(`Swept challenge ${tag}`, [gadget]);
    const other = await make(`Kept challenge ${tag}`, [kept]);
    expect(swept.status).toBe(201);
    expect(other.status).toBe(201);
    // One the test deletes itself: its equipment name goes with the sweep all the same.
    const deleted = await make(`Deleted challenge ${tag}`, [dropped]);
    expect(deleted.status).toBe(201);
    const removal = await invoke(`library/challenges/items/${deleted.body.item.id}/delete`, {
      method: 'POST',
      libraryToken: token,
      body: {},
    });
    expect(removal.status).toBe(200);
    const named = (name: string) =>
      count('select 1 from library_list_names where type_key = $1 and name = $2', [
        'challenges',
        name,
      ]);
    expect(await named(dropped)).toBe(1);
    // One the crashed run sent but never heard back about.
    const lostData = dataOf(`Lost challenge ${tag}`, [lost]);
    notePending(crashed, 'library/challenges/items', 'POST', { data: lostData });
    const sent = await make(lostData.name, [lost]);
    expect(sent.status).toBe(201);

    recordResponse(crashed, 'library/challenges/items', 'POST', 201, swept.body);
    recordResponse(crashed, 'library/challenges/items', 'POST', 201, deleted.body);
    // A line cut short by the crash is skipped.
    writeFileSync(crashed, '{"typeKey": "chall', { flag: 'a' });

    // This run's own ledger (still running) is left alone; it takes out both items, and
    // the kept item's name, when the run ends.
    await sweepEndedRuns();
    expect(readdirSync(ledgerDir)).not.toContain(path.basename(crashed));
    expect(await count('select 1 from library_items where id = $1', [swept.body.item.id])).toBe(0);
    expect(await named(gadget)).toBe(0);
    expect(await named(dropped)).toBe(0);
    expect(await count('select 1 from library_items where id = $1', [sent.body.item.id])).toBe(0);
    expect(await named(lost)).toBe(0);
    expect(await count('select 1 from library_items where id = $1', [other.body.item.id])).toBe(1);
    expect(await named(kept)).toBe(1);
  });
});
