import { expect, type Browser, type Page } from '@playwright/test';
import { test } from './fixtures';
import { createTournamentViaApi, openAdmin, type ApiTournament } from './harness';

function uniqueName(label: string) {
  return `${label} ${Math.random().toString(36).slice(2, 7)}`;
}

/** A fresh phone that scans the join QR code (opens the address it encodes). */
async function scan(browser: Browser, tournament: Pick<ApiTournament, 'code'>) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/?code=${tournament.code}`);
  return { context, page };
}

async function checkInAsNew(page: Page, name: string) {
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: `I'm new: check in as “${name}”` }).click();
  await expect(page.getByRole('heading', { name: `You are playing as ${name}` })).toBeVisible();
}

test('a guest scans the code, checks in, and stays recognised after a reload', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  await expect(admin.page.getByRole('img', { name: /qr code to join/i })).toBeVisible();
  await expect(admin.page.locator('.share-code')).toHaveText(tournament.code);

  const phone = await scan(browser, tournament);
  await expect(phone.page.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
  const name = uniqueName('Guest');
  await checkInAsNew(phone.page, name);
  await expect(phone.page.getByText('Player view')).toBeVisible();

  await expect(admin.page.getByRole('list', { name: 'Checked-in players' })).toContainText(name);

  await phone.page.reload();
  await expect(
    phone.page.getByRole('heading', { name: `You are playing as ${name}` }),
  ).toBeVisible();

  // Scanning again on the same phone (without the code in the address) also recognises it.
  await phone.page.goto('/');
  await phone.page.getByLabel(/6-digit join code/i).fill(tournament.code);
  await phone.page.getByRole('button', { name: /^join$/i }).click();
  await expect(
    phone.page.getByRole('heading', { name: `You are playing as ${name}` }),
  ).toBeVisible();

  await admin.context.close();
  await phone.context.close();
});

test('a remembered phone checks in to the next tournament with one tap', async ({ browser }) => {
  const first = await createTournamentViaApi();
  const phone = await scan(browser, first);
  const name = uniqueName('Regular');
  await checkInAsNew(phone.page, name);

  const second = await createTournamentViaApi();
  await phone.page.goto(`/?code=${second.code}`);
  await expect(phone.page.getByText(`Welcome back, ${name}!`)).toBeVisible();
  await phone.page.getByRole('button', { name: `Check in as ${name}` }).click();
  await expect(
    phone.page.getByRole('heading', { name: `You are playing as ${name}` }),
  ).toBeVisible();
  await phone.context.close();
});

test('a guest who picked the wrong profile undoes it with "Not me" and picks again', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi();
  const phone = await scan(browser, tournament);
  const wrong = uniqueName('Wrong');
  await checkInAsNew(phone.page, wrong);
  await phone.page.getByRole('button', { name: 'Not me' }).click();
  await expect(phone.page.getByRole('heading', { name: 'Who are you?' })).toBeVisible();

  const right = uniqueName('Right');
  await checkInAsNew(phone.page, right);

  const admin = await openAdmin(browser, tournament);
  const roster = admin.page.getByRole('list', { name: 'Checked-in players' });
  await expect(roster).toContainText(right);
  await expect(roster).not.toContainText(wrong);
  await admin.context.close();
  await phone.context.close();
});

test('just watching is remembered and joining stays available', async ({ browser }) => {
  const tournament = await createTournamentViaApi();
  const phone = await scan(browser, tournament);
  await phone.page.getByRole('button', { name: 'Just watching' }).click();
  await expect(phone.page.getByText('You are watching.')).toBeVisible();
  await phone.page.reload();
  await expect(phone.page.getByText('You are watching.')).toBeVisible();
  await phone.page.getByRole('button', { name: 'Join as a player' }).click();
  await expect(phone.page.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
  await phone.context.close();
});

test('a player moves to a new phone once the admin approves', async ({ browser }) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  const oldPhone = await scan(browser, tournament);
  const name = uniqueName('Mover');
  await checkInAsNew(oldPhone.page, name);

  const newPhone = await scan(browser, tournament);
  await newPhone.page.getByLabel('Your name').fill(name);
  await newPhone.page
    .getByRole('button', { name: `${name} is already checked in: move to this phone` })
    .click();
  await expect(newPhone.page.getByRole('heading', { name: 'Waiting for the admin' })).toBeVisible();

  await admin.page.getByRole('button', { name: `Approve move for ${name}` }).click();
  await expect(
    newPhone.page.getByRole('heading', { name: `You are playing as ${name}` }),
  ).toBeVisible({ timeout: 15_000 });

  await oldPhone.page.reload();
  await expect(oldPhone.page.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
  await expect(oldPhone.page.getByText('Spectator view')).toBeVisible();

  await admin.context.close();
  await oldPhone.context.close();
  await newPhone.context.close();
});
