import { startLedger, sweepEndedRuns, sweepLedger } from '../../scripts/lib/test-ledger.mjs';
import { assertStackRunning, resetDatabase } from './harness';

async function tryTo(work: () => Promise<number>, what: string) {
  try {
    const removed = await work();
    if (removed > 0) console.log(`Took out ${removed} library items ${what}.`);
  } catch (cause) {
    console.warn(`Could not take out library items ${what}: ${String(cause)}`);
  }
}

/**
 * Takes out library items that earlier runs left behind when they crashed, and starts this
 * run's ledger of the items it creates (tests/e2e/fixtures.ts and the harness note them);
 * they are taken out when the run ends. When the database cannot be reached the ledger
 * stays, for a later run to sweep.
 */
export default async function globalSetup() {
  resetDatabase();
  await assertStackRunning();
  await tryTo(sweepEndedRuns, 'left by earlier test runs');
  const ledger = startLedger('e2e');
  // Workers inherit the environment the global setup leaves.
  process.env.TEST_LIBRARY_LEDGER = ledger;
  return async () => {
    await tryTo(() => sweepLedger(ledger), 'this run created');
  };
}
