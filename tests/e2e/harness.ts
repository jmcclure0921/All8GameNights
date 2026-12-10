// Real-stack end-to-end harness: runs against the local Supabase stack and Edge Functions
// (`npm run start:local`), with several browser contexts standing in for the admin's
// device, players' phones, and the shared display. The stack calls and the devices live in
// scripts/lib, shared with the Quiz Board demo (npm run demo:quiz).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect, type Locator } from '@playwright/test';
import { libraryToken, newToken, stackEnvironment } from '../../scripts/lib/local-stack.mjs';
import { notePending, recordResponse } from '../../scripts/lib/test-ledger.mjs';

export {
  api,
  createTournamentViaApi,
  hashToken,
  libraryToken,
  newToken,
  stackEnvironment,
  uniqueAddress,
  type ApiTournament,
} from '../../scripts/lib/local-stack.mjs';
export {
  checkInPhone,
  joinByCode,
  openAdmin,
  openDisplay,
  openPlayer,
  uniqueName,
  type Device,
} from '../../scripts/lib/devices.mjs';

const projectRoot = path.resolve(process.cwd());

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
  const token = await libraryToken();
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
    const ledger = process.env.TEST_LIBRARY_LEDGER;
    const pending = notePending(ledger, 'library/quiz-board/items', 'POST', { data });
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
    const text = await response.text();
    if (response.status !== 201) throw new Error(`Could not add a question: ${text}`);
    recordResponse(
      ledger,
      'library/quiz-board/items',
      'POST',
      response.status,
      JSON.parse(text),
      { data },
      pending,
    );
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

/** Calls the Challenges library as the library page does. */
export async function challengesLibrary<T>(token: string, route: string, body?: unknown) {
  const ledger = process.env.TEST_LIBRARY_LEDGER;
  const method = body === undefined ? 'GET' : 'POST';
  const pending = notePending(ledger, `library/challenges/${route}`, method, body);
  const response = await fetch(
    `${stackEnvironment().url}/functions/v1/library/challenges/${route}`,
    {
      method,
      headers: {
        apikey: stackEnvironment().publishableKey,
        'Content-Type': 'application/json',
        'X-Library-Token': token,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  const parsed = (await response.json()) as T;
  recordResponse(
    ledger,
    `library/challenges/${route}`,
    method,
    response.status,
    parsed,
    body,
    pending,
  );
  return { status: response.status, body: parsed };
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
  // A long library lists a page at a time: list every challenge first.
  const more = setup.getByRole('button', { name: /^Show \d+ more of \d+$/ });
  while ((await more.count()) > 0) await more.click();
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
