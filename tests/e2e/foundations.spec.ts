import { expect } from '@playwright/test';
import { test } from './fixtures';
import {
  createTournamentViaApi,
  openAdmin,
  openPlayer,
  stackEnvironment,
  uniqueAddress,
} from './harness';

// The tournament created through the form counts against the per-IP creation limit.
test.use({ extraHTTPHeaders: { 'X-Forwarded-For': uniqueAddress() } });

test('the organiser creates a tournament with PINs and keeps admin control after a reload', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel(/organiser pin/i).fill('0');
  await page.getByLabel(/admin pin/i).fill('2580');
  await page.getByRole('button', { name: /create tournament/i }).click();
  await expect(page.getByRole('alert').filter({ hasText: /cannot reach/ })).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: /organiser pin is missing or wrong/i }),
  ).toBeVisible();

  await page.getByLabel(/organiser pin/i).fill(stackEnvironment().organiserPin);
  await page.getByLabel(/admin pin/i).fill('2580');
  await page.getByRole('radio', { name: /random teams/i }).check();
  await page.getByRole('button', { name: /create tournament/i }).click();
  const code = (await page.locator('.share-code').textContent())?.trim() ?? '';
  expect(code).toMatch(/^\d{6}$/);
  await expect(page.getByText('Admin view')).toBeVisible();

  await page.reload();
  await page.getByLabel(/6-digit join code/i).fill(code);
  await page.getByRole('button', { name: /^join$/i }).click();
  await expect(page.getByText('Admin view')).toBeVisible();
});

test('a second device follows the admin live as a viewer', async ({ browser }) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  const phone = await openPlayer(browser, tournament);
  await expect(admin.page.getByText('Admin view')).toBeVisible();
  await expect(phone.page.getByText(/spectator view/i)).toBeVisible();

  await admin.page.getByLabel(/player name/i).fill('Robin');
  await admin.page.getByRole('button', { name: /add player/i }).click();
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  await expect(phone.page.getByRole('list', { name: /current standings/i })).toContainText('Robin');
  await admin.context.close();
  await phone.context.close();
});

test('a discarded admin token falls back to the viewer screen', async ({ browser }) => {
  const tournament = await createTournamentViaApi();
  const stale = await openAdmin(browser, { ...tournament, adminToken: 'f'.repeat(64) });
  await expect(stale.page.getByText(/spectator view/i)).toBeVisible();
  const stored = await stale.page.evaluate(
    (code) => window.localStorage.getItem(`agn.admin.${code}`),
    tournament.code,
  );
  expect(stored).toBeNull();
  await stale.context.close();
});
