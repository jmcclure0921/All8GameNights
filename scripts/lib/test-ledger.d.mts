// Types for test-ledger.mjs, so the TypeScript test suites are checked.

export function localDatabaseUrl(): string;
export function startLedger(suite: string): string;
export function recordItems(
  file: string | undefined,
  typeKey: string | null,
  items: { id: string; data: unknown }[],
): void;
export function recordListName(
  file: string | undefined,
  typeKey: string,
  listKey: string,
  name: string,
): void;
export function notePending(
  file: string | undefined,
  pathname: string,
  method: string,
  requestBody: unknown,
): string | null;
export function recordResponse(
  file: string | undefined,
  pathname: string,
  method: string,
  status: number,
  body: unknown,
  requestBody?: unknown,
  pending?: string | null,
): void;
export function sweepEndedRuns(): Promise<number>;
export function sweepLedger(file: string | undefined): Promise<number>;
