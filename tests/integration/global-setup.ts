// Before the integration suite: take out library items earlier runs left behind when they
// crashed, then start this run's ledger; after it, take out what this run created. When
// the database cannot be reached the ledger stays, for a later run to sweep.
import type { TestProject } from 'vitest/node';
import { startLedger, sweepEndedRuns, sweepLedger } from '../../scripts/lib/test-ledger.mjs';

declare module 'vitest' {
  export interface ProvidedContext {
    libraryLedger: string;
  }
}

async function tryTo(work: () => Promise<number>, what: string) {
  try {
    const removed = await work();
    if (removed > 0) console.log(`Took out ${removed} library items ${what}.`);
  } catch (cause) {
    console.warn(`Could not take out library items ${what}: ${String(cause)}`);
  }
}

export default async function setup(project: TestProject) {
  await tryTo(sweepEndedRuns, 'left by earlier test runs');
  const ledger = startLedger('integration');
  project.provide('libraryLedger', ledger);
  return async () => {
    await tryTo(() => sweepLedger(ledger), 'this run created');
  };
}
