import { expect } from '@playwright/test';
import { test } from './fixtures';
import { checkInPhone, createTournamentViaApi, openDisplay, uniqueName } from './harness';

test('a device takes admin control by PIN, the admin plays by default, and each role has its screen', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi();
  const context = await browser.newContext();
  const admin = await context.newPage();
  await admin.goto(`/?code=${tournament.code}`);
  await expect(admin.getByText('Spectator view')).toBeVisible();
  await expect(admin.getByRole('tab', { name: 'Settings' })).toHaveCount(0);

  // A wrong PIN is refused; the right one gives this device admin control.
  await admin.getByText('Are you the admin?').click();
  await admin.getByLabel('Admin PIN').fill('0000');
  await admin.getByRole('button', { name: 'Take admin control' }).click();
  await expect(admin.getByRole('alert').filter({ hasText: 'not the admin PIN' })).toBeVisible();
  await admin.getByLabel('Admin PIN').fill(tournament.adminPin);
  await admin.getByRole('button', { name: 'Take admin control' }).click();
  await expect(admin.getByText('Admin view')).toBeVisible();
  for (const name of ['Events', 'Scores', 'Hall of Fame', 'Players', 'Settings']) {
    await expect(admin.getByRole('tab', { name })).toBeVisible();
  }

  // The admin checks in as a player from the admin device.
  const adminName = uniqueName('Admin');
  await admin.getByRole('tab', { name: 'Settings' }).click();
  await admin.getByLabel('Your name').fill(adminName);
  await admin.getByRole('button', { name: `I'm new: check in as “${adminName}”` }).click();
  await expect(
    admin.getByRole('heading', { name: `You are playing as ${adminName}` }),
  ).toBeVisible();

  const playerName = uniqueName('Player');
  const phone = await checkInPhone(browser, tournament, playerName);
  await expect(phone.page.getByText('Player view')).toBeVisible();
  await expect(phone.page.getByRole('tab', { name: 'Settings' })).toHaveCount(0);

  await admin.getByRole('tab', { name: 'Players' }).click();
  await admin.getByRole('button', { name: /start game night/i }).click();
  const add = admin.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Warm-up');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByRole('button', { name: 'Add event' }).click();

  // The admin's player is in the event by default, next to the phone's player.
  const upcoming = admin.getByRole('listitem', { name: 'Warm-up' });
  await expect(upcoming).toContainText('2 playing');
  await expect(phone.page.getByRole('list', { name: 'Upcoming events' })).toContainText('Warm-up');

  // A player who steps away is left out; coming back puts them in again.
  const away = phone.page.getByLabel(/away for a bit/i);
  await away.check();
  await expect(upcoming).toContainText('1 playing');
  await away.uncheck();
  await expect(upcoming).toContainText('2 playing');

  // The admin can sit out while still running the event.
  await admin.getByRole('tab', { name: 'Settings' }).click();
  await admin.getByLabel(/sit out of events/i).check();
  await expect(admin.getByText('You sit out of events that start from now on.')).toBeVisible();
  await admin.getByRole('tab', { name: 'Events' }).click();
  await expect(upcoming).toContainText('1 playing');

  // The shared display shows the board read-only, with no tabs and no check-in.
  const display = await openDisplay(browser, tournament);
  await expect(display.page.getByRole('region', { name: 'Shared display' })).toBeVisible();
  await expect(display.page.getByRole('button')).toHaveCount(0);
  await expect(display.page.getByRole('list', { name: /current standings/i })).toContainText(
    playerName,
  );
  await expect(display.page.getByRole('tablist')).toHaveCount(0);
  await expect(display.page.getByRole('heading', { name: 'Who are you?' })).toHaveCount(0);

  for (const device of [phone, display]) await device.context.close();
  await context.close();
});
