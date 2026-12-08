// Real-stack end-to-end harness: runs against the local Supabase stack and Edge Functions
// (`npm run start:local`), with several browser contexts standing in for the admin's
// device, players' phones, and the shared display.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

const projectRoot = path.resolve(process.cwd());

function readEnvFile(file: string): Record<string, string> {
  try {
    return Object.fromEntries(
      readFileSync(path.join(projectRoot, file), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
        .filter((match): match is RegExpMatchArray => Boolean(match))
        .map(([, key, value]) => [key, value.replace(/^(['"])(.*)\1$/, '$2')]),
    );
  } catch {
    return {};
  }
}

/** The local stack's settings, from the environment or the files start:local writes. */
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

/** Erases and recreates the local database. Only with E2E_RESET_DB=1. */
export function resetDatabase(): void {
  if (process.env.E2E_RESET_DB !== '1') return;
  const result = spawnSync('npx', ['--yes', 'supabase@2', 'db', 'reset'], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('supabase db reset failed');
}

/** Fails early with a clear message when the stack is not running. */
export async function assertStackRunning(): Promise<void> {
  const { url, publishableKey } = stackEnvironment();
  if (!publishableKey) throw new Error('No publishable key: run npm run start:local first.');
  const response = await fetch(`${url}/functions/v1/leaderboard`, {
    headers: { apikey: publishableKey },
  }).catch(() => null);
  if (!response?.ok) throw new Error(`The local Edge Functions are not reachable at ${url}.`);
}

/** A distinct forwarded client address, so per-IP limits do not leak between tests. */
export function uniqueAddress(): string {
  return `e2e-${randomBytes(6).toString('hex')}`;
}

export function newToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Calls an Edge Function directly, as a device would. */
export async function api<T>(
  pathname: string,
  options: { method?: string; body?: unknown; adminToken?: string; playerToken?: string } = {},
): Promise<{ status: number; body: T }> {
  const { url, publishableKey } = stackEnvironment();
  const headers: Record<string, string> = {
    apikey: publishableKey,
    'Content-Type': 'application/json',
    'X-Device-Id': randomBytes(16).toString('hex'),
    // Every test runs from one address; a distinct forwarded address keeps the per-IP
    // tournament-creation limit from tripping across tests.
    'X-Forwarded-For': uniqueAddress(),
  };
  if (options.adminToken) headers.Authorization = `Bearer ${options.adminToken}`;
  if (options.playerToken) headers['X-Player-Token'] = options.playerToken;
  const response = await fetch(`${url}/functions/v1/${pathname}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, body: (await response.json()) as T };
}

export interface ApiTournament {
  code: string;
  adminToken: string;
  adminPin: string;
}

/** Creates a tournament through the API, as the admin's device would. */
export async function createTournamentViaApi(
  options: { teamMode?: 'fixed' | 'random'; teamNameMode?: 'manual' | 'random' } = {},
): Promise<ApiTournament> {
  const adminToken = newToken();
  const adminPin = '2580';
  const created = await api<{ spectatorCode: string }>('game-nights', {
    method: 'POST',
    body: {
      organiserPin: stackEnvironment().organiserPin,
      adminPin,
      adminTokenHash: hashToken(adminToken),
      teamMode: options.teamMode ?? 'fixed',
      teamNameMode: options.teamNameMode ?? 'manual',
    },
  });
  if (created.status !== 201) throw new Error(`Could not create tournament: ${created.status}`);
  return { code: created.body.spectatorCode, adminToken, adminPin };
}

export interface Device {
  context: BrowserContext;
  page: Page;
}

async function openWithStorage(browser: Browser, storage: Record<string, string>): Promise<Device> {
  const context = await browser.newContext();
  await context.addInitScript((values: Record<string, string>) => {
    // Runs in the browser; typed loosely because this file is compiled without DOM types.
    const storage = (
      globalThis as unknown as { localStorage: { setItem(key: string, value: string): void } }
    ).localStorage;
    for (const [key, value] of Object.entries(values)) storage.setItem(key, value);
  }, storage);
  const page = await context.newPage();
  return { context, page };
}

/** Enters a join code on the start screen. */
export async function joinByCode(page: Page, code: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel(/6-digit join code/i).fill(code);
  await page.getByRole('button', { name: /^join$/i }).click();
}

/** A device holding admin control of the tournament (as if it created it or entered the PIN). */
export async function openAdmin(browser: Browser, tournament: ApiTournament): Promise<Device> {
  const device = await openWithStorage(browser, {
    [`agn.admin.${tournament.code}`]: tournament.adminToken,
  });
  await joinByCode(device.page, tournament.code);
  return device;
}

/**
 * A phone that enters the join code. Without `playerToken` it lands on the check-in screen
 * as a viewer; `playerToken` seeds an existing check-in for this tournament.
 */
export async function openPlayer(
  browser: Browser,
  tournament: Pick<ApiTournament, 'code'>,
  playerToken?: string,
): Promise<Device> {
  const device = await openWithStorage(
    browser,
    playerToken ? { [`agn.player.${tournament.code}`]: playerToken } : {},
  );
  await joinByCode(device.page, tournament.code);
  return device;
}

/** The shared display: `?display=1`, read-only and sending no credentials. */
export async function openDisplay(
  browser: Browser,
  tournament: Pick<ApiTournament, 'code'>,
): Promise<Device> {
  const device = await openWithStorage(browser, {});
  await device.page.goto(`/?code=${tournament.code}&display=1`);
  return device;
}

/** A phone that scans the join code and checks in under a new name. */
export async function checkInPhone(
  browser: Browser,
  tournament: Pick<ApiTournament, 'code'>,
  name: string,
): Promise<Device> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/?code=${tournament.code}`);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: `I'm new: check in as “${name}”` }).click();
  await page.getByRole('heading', { name: `You are playing as ${name}` }).waitFor();
  return { context, page };
}

/** A name unlikely to collide with other tests' players. */
export function uniqueName(label: string): string {
  return `${label} ${randomBytes(3).toString('hex')}`;
}

export interface SeededQuiz {
  categories: string[];
  answer(category: number, level: number): string;
  question(category: number, level: number): string;
  final: { category: string; question: string; answer: string };
}

/**
 * Puts three playable Quiz Board categories and a final question in the library, with
 * original sample text unique to this run.
 */
export async function seedQuizLibrary(): Promise<SeededQuiz> {
  const token = newToken();
  const opened = await api('library/session', {
    method: 'POST',
    body: { pin: stackEnvironment().organiserPin, tokenHash: hashToken(token) },
  });
  if (opened.status !== 201) throw new Error(`Could not open the libraries: ${opened.status}`);
  const tag = newToken().slice(0, 6);
  const categories = ['Lakes', 'Comets', 'Breads'].map((name) => `${name} ${tag}`);
  const question = (category: number, level: number) =>
    `Sample ${categories[category]} question at difficulty ${level}`;
  const answer = (category: number, level: number) =>
    `Reply ${tag} ${categories[category].split(' ')[0]} ${level}`;
  const final = {
    category: `Finale ${tag}`,
    question: `Sample closing question ${tag}`,
    answer: `Closing reply ${tag}`,
  };
  const add = async (data: Record<string, unknown>) => {
    const response = await fetch(
      `${stackEnvironment().url}/functions/v1/library/quiz-board/items`,
      {
        method: 'POST',
        headers: {
          apikey: stackEnvironment().publishableKey,
          'Content-Type': 'application/json',
          'X-Library-Token': token,
        },
        body: JSON.stringify({ data }),
      },
    );
    if (response.status !== 201)
      throw new Error(`Could not add a question: ${await response.text()}`);
  };
  for (let category = 0; category < 3; category += 1) {
    for (let level = 1; level <= 5; level += 1) {
      await add({
        category: categories[category],
        level,
        question: question(category, level),
        answer: answer(category, level),
      });
    }
  }
  await add({ ...final, level: 'final' });
  return { categories, question, answer, final };
}

// ---- Challenges ----------------------------------------------------------------------

/** Opens a library session with the organiser PIN. */
export async function libraryToken(): Promise<string> {
  const token = newToken();
  const opened = await api('library/session', {
    method: 'POST',
    body: { pin: stackEnvironment().organiserPin, tokenHash: hashToken(token) },
  });
  if (opened.status !== 201) throw new Error(`Could not open the libraries: ${opened.status}`);
  return token;
}

/** Calls the Challenges library as the library page does. */
export async function challengesLibrary<T>(token: string, route: string, body?: unknown) {
  const response = await fetch(
    `${stackEnvironment().url}/functions/v1/library/challenges/${route}`,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        apikey: stackEnvironment().publishableKey,
        'Content-Type': 'application/json',
        'X-Library-Token': token,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  return { status: response.status, body: (await response.json()) as T };
}

/** Five solo challenges unique to this run, archived again by `archive`. */
export async function seedChallenges() {
  const token = await libraryToken();
  const tag = newToken().slice(0, 6);
  const names = [
    'Hop Ten Times',
    'Spin A Coin',
    'Hum A Scale',
    'Stack Four Cups',
    'Fold A Plane',
  ].map((name) => `${name} ${tag}`);
  const ids: string[] = [];
  for (const name of names) {
    const added = await challengesLibrary<{ item: { id: string } }>(token, 'items', {
      data: { name, instructions: `Sample instructions: ${name.toLowerCase()}.`, form: 'solo' },
    });
    if (added.status !== 201) throw new Error(`Could not add a challenge: ${added.status}`);
    ids.push(added.body.item.id);
  }
  const archive = async () => {
    for (const id of ids) await challengesLibrary(token, `items/${id}/archive`, {});
  };
  return { tag, names, archive };
}

/** In a Challenges setup, leaves out every challenge whose name lacks `tag`. */
export async function leaveOutAllBut(setup: Locator, tag: string): Promise<void> {
  await setup.getByText(/^Leave challenges out/).click();
  const boxes = setup.getByRole('checkbox', { name: /^Leave out / });
  await expect(boxes.first()).toBeVisible();
  const labels = await boxes.evaluateAll((inputs) =>
    inputs.map((input) => input.parentElement?.textContent?.trim() ?? ''),
  );
  for (const label of labels) {
    if (label.includes(tag)) continue;
    const box = setup.getByRole('checkbox', { name: label, exact: true });
    // The box follows the saved setup, so it ticks once the save is back.
    await box.click();
    await expect(box).toBeChecked();
  }
}
