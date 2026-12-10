// The running local stack, as seen from Node: its address and key, the organiser PIN, and
// small API calls. Shared by the end-to-end harness (tests/e2e/harness.ts), the speed test
// wrapper, and the Quiz Board demo. Plain Node, so it runs the same on Windows, macOS, and
// Linux. Run from the project folder (npm scripts do).
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { notePending, recordResponse } from './test-ledger.mjs';

const projectRoot = path.resolve(process.cwd());

/** KEY=value lines of a file in the project folder; empty when it is missing. */
export function readEnvFile(file) {
  try {
    return Object.fromEntries(
      readFileSync(path.join(projectRoot, file), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
        .filter(Boolean)
        .map(([, key, value]) => [key, value.replace(/^(['"])(.*)\1$/, '$2')]),
    );
  } catch {
    return {};
  }
}

/** The local stack's settings, from the environment or the files `npm run start:local` writes. */
export function stackEnvironment() {
  const local = readEnvFile('.env.local');
  const functions = readEnvFile('supabase/functions/.env');
  return {
    url: process.env.VITE_SUPABASE_URL ?? local.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321',
    publishableKey:
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? local.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
    // The functions fall back to the default organiser PIN, 1234, when none is configured.
    organiserPin: process.env.ORGANISER_PIN || functions.ORGANISER_PIN || '1234',
  };
}

/** A distinct forwarded client address, so per-IP limits do not leak between callers. */
export function uniqueAddress() {
  return `local-${randomBytes(6).toString('hex')}`;
}

export function newToken() {
  return randomBytes(32).toString('hex');
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Calls an Edge Function as a device would. `libraryToken` is a library session's token.
 * Resolves with the status and the parsed body (null when the body is not JSON).
 */
export async function api(pathname, options = {}) {
  const { url, publishableKey } = stackEnvironment();
  const headers = {
    apikey: publishableKey,
    'Content-Type': 'application/json',
    'X-Device-Id': randomBytes(16).toString('hex'),
    'X-Forwarded-For': uniqueAddress(),
  };
  if (options.adminToken) headers.Authorization = `Bearer ${options.adminToken}`;
  if (options.playerToken) headers['X-Player-Token'] = options.playerToken;
  if (options.libraryToken) headers['X-Library-Token'] = options.libraryToken;
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
  // During a test run, library items made here are noted so the run can take them out.
  const ledger = process.env.TEST_LIBRARY_LEDGER;
  const pending = notePending(ledger, pathname, method, options.body);
  const response = await fetch(`${url}/functions/v1/${pathname}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  recordResponse(ledger, pathname, method, response.status, body, options.body, pending);
  return { status: response.status, body };
}

/** Creates a tournament through the API with the organiser PIN, as the admin's device would. */
export async function createTournamentViaApi(options = {}) {
  const adminToken = newToken();
  const adminPin = options.adminPin ?? '2580';
  const created = await api('game-nights', {
    method: 'POST',
    body: {
      organiserPin: stackEnvironment().organiserPin,
      adminPin,
      adminTokenHash: hashToken(adminToken),
      teamMode: options.teamMode ?? 'fixed',
      teamNameMode: options.teamNameMode ?? 'manual',
    },
  });
  if (created.status !== 201) {
    const reason = created.body?.error?.message ?? `status ${created.status}`;
    throw new Error(`Could not create a tournament: ${reason}`);
  }
  return { code: created.body.spectatorCode, adminToken, adminPin };
}

/** Opens a library session with the organiser PIN; resolves with its token. */
export async function libraryToken() {
  const token = newToken();
  const opened = await api('library/session', {
    method: 'POST',
    body: { pin: stackEnvironment().organiserPin, tokenHash: hashToken(token) },
  });
  if (opened.status !== 201) {
    const reason = opened.body?.error?.message ?? `status ${opened.status}`;
    throw new Error(`Could not open the libraries with the organiser PIN: ${reason}`);
  }
  return token;
}

/**
 * Checks that the local stack answers, with a message saying what to do when it does not.
 * Resolves with the list of event types that keep a library (their keys).
 */
export async function checkStackRunning() {
  const { url, publishableKey } = stackEnvironment();
  if (!publishableKey) {
    throw new Error(
      'No .env.local with the local API key was found. Start the app with "npm run start:local" in another terminal first (it writes that file), and run this from the project folder.',
    );
  }
  let response;
  try {
    response = await fetch(`${url}/functions/v1/library/offered`, {
      headers: { apikey: publishableKey },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error(
      `The local Edge Functions are not reachable at ${url}. Start the app with "npm run start:local" in another terminal and leave it running.`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `The local Edge Functions answered ${response.status} at ${url}. Restart the app with "npm run start:local".`,
    );
  }
  const body = await response.json();
  return (body.types ?? []).map((type) => type.key);
}
