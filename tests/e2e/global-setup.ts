import { assertStackRunning, resetDatabase } from './harness';

export default async function globalSetup() {
  resetDatabase();
  await assertStackRunning();
}
