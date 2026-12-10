// Types for local-stack.mjs, so TypeScript callers (the end-to-end harness) are checked.

export interface StackEnvironment {
  url: string;
  publishableKey: string;
  organiserPin: string;
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  adminToken?: string;
  playerToken?: string;
  libraryToken?: string;
}

export interface ApiTournament {
  code: string;
  adminToken: string;
  adminPin: string;
}

export function readEnvFile(file: string): Record<string, string>;
export function stackEnvironment(): StackEnvironment;
export function uniqueAddress(): string;
export function newToken(): string;
export function hashToken(token: string): string;
export function api<T>(
  pathname: string,
  options?: ApiOptions,
): Promise<{ status: number; body: T }>;
export function createTournamentViaApi(options?: {
  teamMode?: 'fixed' | 'random';
  teamNameMode?: 'manual' | 'random';
  adminPin?: string;
}): Promise<ApiTournament>;
export function libraryToken(): Promise<string>;
export function checkStackRunning(): Promise<string[]>;
