import { expect } from '@playwright/test';
import { test } from './fixtures';
import { createTournamentViaApi, openAdmin } from './harness';

test('the admin adjusts a score and every screen shows the total and its breakdown', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  const phoneContext = await browser.newContext();
  const phone = await phoneContext.newPage();
  await phone.goto(`/?code=${tournament.code}`);
  const name = `Scorer ${Math.random().toString(36).slice(2, 7)}`;
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: `I'm new: check in as “${name}”` }).click();
  await expect(phone.getByRole('heading', { name: `You are playing as ${name}` })).toBeVisible();

  await admin.page.getByRole('button', { name: /start game night/i }).click();
  // Wait for the start to land: the admin's screen moves on to the Events tab.
  await expect(admin.page.getByRole('tab', { name: 'Events', selected: true })).toBeVisible();
  await admin.page.getByRole('tab', { name: 'Scores' }).click();
  await admin.page.getByLabel('Player to adjust').selectOption({ label: name });
  await admin.page.getByLabel(/points to add/i).fill('40');
  await admin.page.getByLabel('Reason').fill('Best dance move');
  await admin.page.getByRole('button', { name: /apply adjustment/i }).click();

  await phone.getByRole('tab', { name: 'Scores' }).click();
  const standings = phone.getByRole('list', { name: /current standings/i });
  await expect(standings.getByLabel('40 points')).toBeVisible();
  await phone.getByLabel(`Breakdown for ${name}`, { exact: true }).click();
  await expect(phone.getByRole('list', { name: `Points breakdown for ${name}` })).toContainText(
    'Best dance move',
  );
  // Players have no way to change scores.
  await expect(phone.getByRole('button', { name: /apply adjustment/i })).toHaveCount(0);

  await admin.context.close();
  await phoneContext.close();
});
