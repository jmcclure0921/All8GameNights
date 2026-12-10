import { describe, expect, it } from 'vitest';
import {
  checkInParts,
  numberRanges,
  saveInParts,
  saveText,
} from '../../src/features/library/import-batches';
import type { ImportLineResult } from '../../src/features/library/library-api';

/** A stand-in for the service: a line is new unless the library or an earlier one has it. */
function service(library: string[], failOnPart?: number) {
  const calls: { part: string[]; dryRun: boolean; pending: unknown[] }[] = [];
  const send = async (part: string[], dryRun: boolean, pending: unknown[]) => {
    calls.push({ part, dryRun, pending: [...pending] });
    if (calls.length === failOnPart) throw new Error('The connection dropped.');
    if (part.length > 3) throw new Error('Too many in one request.');
    const seen = new Set([...library, ...(pending as string[])]);
    const results: ImportLineResult[] = part.map((line) => {
      if (seen.has(line)) return { status: 'refused', present: true };
      seen.add(line);
      if (!dryRun) library.push(line);
      return { status: 'new', item: line };
    });
    return { results, saved: dryRun ? 0 : results.filter((r) => r.status === 'new').length };
  };
  return { send, calls };
}

describe('importing in parts', () => {
  it('checks every line in order, finding repeats across parts', async () => {
    const { send, calls } = service(['old']);
    const lines = ['a', 'b', 'old', 'c', 'd', 'a', 'e'];
    const seen: number[] = [];
    const results = await checkInParts(lines, send, (done) => seen.push(done), 3);
    expect(results.map((r) => (r.status === 'new' ? 'new' : 'present'))).toEqual([
      'new',
      'new',
      'present',
      'new',
      'new',
      'present',
      'new',
    ]);
    expect(calls.map((call) => call.part)).toEqual([['a', 'b', 'old'], ['c', 'd', 'a'], ['e']]);
    expect(calls.map((call) => call.pending)).toEqual([[], ['a', 'b'], ['a', 'b', 'c', 'd']]);
    expect(calls.every((call) => call.dryRun)).toBe(true);
    expect(seen).toEqual([3, 6, 7]);
  });

  it('saves every part', async () => {
    const library: string[] = [];
    const { send, calls } = service(library);
    const outcome = await saveInParts(['a', 'b', 'c', 'd'], send, undefined, 3);
    expect(outcome).toMatchObject({ saved: 4, through: 4, error: null });
    expect(library).toEqual(['a', 'b', 'c', 'd']);
    expect(calls.every((call) => !call.dryRun && call.pending.length === 0)).toBe(true);
    expect(saveText(outcome, [2, 3, 4, 5], 'Upload the same file again', String)).toBe(
      'Saved 4 new items.',
    );
  });

  it('stops at a part that fails and says which lines were saved and which were not', async () => {
    const library: string[] = [];
    const { send } = service(library, 2);
    const lines = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const outcome = await saveInParts(lines, send, undefined, 3);
    expect(outcome).toMatchObject({ saved: 3, through: 3 });
    expect(library).toEqual(['a', 'b', 'c']);
    const numbers = [2, 3, 4, 6, 7, 8, 12];
    expect(
      saveText(outcome, numbers, 'Upload the same file again', (cause) => (cause as Error).message),
    ).toBe(
      'Saved 3 new items (lines 2-4), then stopped: The connection dropped. Lines 6-8, 12 ' +
        'were not saved. Upload the same file again to add them: what was saved will show as ' +
        'already in the library.',
    );

    // Sending the same lines again saves only the rest.
    const again = service(library);
    const checked = await checkInParts(lines, again.send, undefined, 3);
    expect(checked.map((r) => r.present ?? false)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('says when the first part fails', async () => {
    const { send } = service([], 1);
    const outcome = await saveInParts(['a', 'b'], send, undefined, 3);
    expect(outcome).toMatchObject({ saved: 0, through: 0 });
    expect(saveText(outcome, [2, 3], 'Check and save the same lines again', () => 'Offline.')).toBe(
      'Saved 0 new items, then stopped: Offline. Lines 2-3 were not saved. Check and save the ' +
        'same lines again to add them: what was saved will show as already in the library.',
    );
  });

  it('writes numbers as ranges', () => {
    expect(numberRanges([])).toBe('');
    expect(numberRanges([5])).toBe('5');
    expect(numberRanges([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8');
  });
});
