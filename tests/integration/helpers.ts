import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { integrationEnvironment } from './setup';

const configured = Boolean(integrationEnvironment.url && integrationEnvironment.publishableKey);

export interface InvokeOptions {
  method?: string;
  body?: unknown;
  /** Admin token sent as `Authorization: Bearer`. */
  adminToken?: string;
  /** Alias of `adminToken` kept for the older tests. */
  hostCapability?: string;
  playerToken?: string;
  libraryToken?: string;
  /** Defaults to a fresh random device id per call unless given. */
  deviceId?: string;
  headers?: Record<string, string>;
}

export async function invoke<T>(
  path: string,
  options: InvokeOptions = {},
): Promise<{ status: number; body: T }> {
  if (!configured)
    throw new Error(
      'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for local integration tests.',
    );
  const headers = new Headers({
    apikey: integrationEnvironment.publishableKey!,
    'Content-Type': 'application/json',
    'X-Device-Id': options.deviceId ?? newDeviceId(),
    ...options.headers,
  });
  const adminToken = options.adminToken ?? options.hostCapability;
  if (adminToken) headers.set('Authorization', `Bearer ${adminToken}`);
  if (options.playerToken) headers.set('X-Player-Token', options.playerToken);
  if (options.libraryToken) headers.set('X-Library-Token', options.libraryToken);
  const response = await fetch(`${integrationEnvironment.url}/functions/v1/${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, body: (await response.json()) as T };
}

// ---- Tokens and devices -------------------------------------------------------------

export function newToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newDeviceId(): string {
  return randomBytes(16).toString('hex');
}

/** A unique source address so per-IP limits of one test do not affect another. */
export function testIp(label = 'integration'): string {
  return `${label}-${randomBytes(6).toString('hex')}`;
}

// ---- Tournaments --------------------------------------------------------------------

export interface TestTournament {
  spectatorCode: string;
  gameNightId: string;
  adminToken: string;
  adminPin: string;
  /** Kept for the older tests, which call the admin token the host capability. */
  hostCapability: string;
}

export async function createTournament(
  overrides: Partial<{
    teamMode: 'fixed' | 'random';
    teamNameMode: 'manual' | 'random';
    adminPin: string;
  }> = {},
): Promise<TestTournament> {
  const adminToken = newToken();
  const adminPin = overrides.adminPin ?? '4321';
  const created = await invoke<{ gameNight: { id: string }; spectatorCode: string }>(
    'game-nights',
    {
      method: 'POST',
      body: {
        organiserPin: integrationEnvironment.organiserPin,
        adminPin,
        adminTokenHash: hashToken(adminToken),
        teamMode: overrides.teamMode ?? 'fixed',
        teamNameMode: overrides.teamNameMode ?? 'manual',
      },
      headers: { 'x-forwarded-for': testIp() },
    },
  );
  if (created.status !== 201)
    throw new Error(`Could not create integration tournament: ${created.status}`);
  return {
    spectatorCode: created.body.spectatorCode,
    gameNightId: created.body.gameNight.id,
    adminToken,
    adminPin,
    hostCapability: adminToken,
  };
}

export async function createActiveGame(): Promise<TestTournament> {
  const tournament = await createTournament();
  for (const displayName of ['Test Player A', 'Test Player B']) {
    const added = await invoke(`game-nights/${tournament.spectatorCode}/participants`, {
      method: 'POST',
      adminToken: tournament.adminToken,
      body: { displayName },
    });
    if (added.status !== 201)
      throw new Error(`Could not add integration participant: ${added.status}`);
  }
  const started = await invoke(`game-nights/${tournament.spectatorCode}/start`, {
    method: 'POST',
    adminToken: tournament.adminToken,
    body: {},
  });
  if (started.status !== 200)
    throw new Error(`Could not start integration game: ${started.status}`);
  return tournament;
}

export interface SnapshotParticipant {
  id: string;
  profileId: string;
  displayName: string;
  score: number;
  hasDevice: boolean;
  away: boolean;
  removed: boolean;
}

export interface Snapshot {
  gameNight: {
    id: string;
    status: string;
    teamMode: string | null;
    teamNameMode: string | null;
    serverNow: string;
    viewer: { role: 'admin' | 'player' | 'viewer'; participantId: string | null };
    participants: SnapshotParticipant[];
    pending?: { moveRequests: string[] };
  };
}

export function snapshot(code: string, options: InvokeOptions = {}) {
  return invoke<Snapshot>(`game-nights/${code}`, options);
}

// ---- Check-in -----------------------------------------------------------------------

export interface CheckedInPlayer {
  participantId: string;
  profileId: string;
  token: string;
  deviceId: string;
}

/** Checks a new device in, by new name or existing profile. */
export async function checkIn(
  code: string,
  who: { displayName: string } | { profileId: string },
  options: { token?: string; deviceId?: string } = {},
) {
  const token = options.token ?? newToken();
  const deviceId = options.deviceId ?? newDeviceId();
  const result = await invoke<{
    participant: { id: string; profileId: string; displayName: string };
    error?: { code: string };
  }>(`game-nights/${code}/check-in`, {
    method: 'POST',
    deviceId,
    body: { ...who, tokenHash: hashToken(token) },
  });
  return { ...result, token, deviceId };
}

export async function checkInOrThrow(code: string, displayName: string): Promise<CheckedInPlayer> {
  const result = await checkIn(code, { displayName });
  if (result.status !== 201) throw new Error(`Check-in failed: ${result.status}`);
  return {
    participantId: result.body.participant.id,
    profileId: result.body.participant.profileId,
    token: result.token,
    deviceId: result.deviceId,
  };
}

// ---- Ledger -------------------------------------------------------------------------

export interface ScoreEntry {
  id: string;
  participantId: string;
  source: 'event' | 'correction' | 'admin' | 'legacy';
  eventId: string | null;
  delta: number;
  possible: number | null;
  reason: string | null;
  createdAt: string;
}

export function scores(code: string) {
  return invoke<{ entries: ScoreEntry[] }>(`game-nights/${code}/scores`);
}

export function adjustScore(
  code: string,
  adminToken: string,
  body: { participantId: string; delta: number; reason: string; idempotencyKey?: string },
) {
  return invoke<{ entry: ScoreEntry; participant: SnapshotParticipant }>(
    `game-nights/${code}/scores/adjustments`,
    {
      method: 'POST',
      adminToken,
      body: { idempotencyKey: newDeviceId(), ...body },
    },
  );
}

// ---- Events (the event framework arrives in a later increment) -----------------------

export function createEvent(
  code: string,
  adminToken: string,
  body: { typeKey: string; title: string; allowLateJoin?: boolean; config?: unknown },
) {
  return invoke<{ event: { id: string } }>(`game-nights/${code}/events`, {
    method: 'POST',
    adminToken,
    body,
  });
}

export function eventAction(
  code: string,
  eventId: string,
  credentials: Pick<InvokeOptions, 'adminToken' | 'playerToken'>,
  action: { type: string; payload?: unknown; idempotencyKey?: string },
) {
  return invoke<{ version: number; view: unknown }>(
    `game-nights/${code}/events/${eventId}/actions`,
    {
      method: 'POST',
      ...credentials,
      body: { payload: {}, idempotencyKey: newDeviceId(), ...action },
    },
  );
}

// ---- Direct database access -----------------------------------------------------------

/** Runs `run` with a connection to the local database (TEST_DATABASE_URL). */
export async function withDatabase<T>(
  run: (client: pg.Client) => Promise<T>,
  connectionString = integrationEnvironment.databaseUrl,
): Promise<T> {
  if (!connectionString) throw new Error('Set TEST_DATABASE_URL for database tests.');
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
