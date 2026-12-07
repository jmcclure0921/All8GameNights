import { assertStackRunning, realStackEnabled, resetDatabase } from './harness';

export default async function globalSetup() {
  if (!realStackEnabled) return;
  resetDatabase();
  await assertStackRunning();
}
