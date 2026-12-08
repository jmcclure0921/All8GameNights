import { expect, test } from '@playwright/test';
import { checkInPhone, createTournamentViaApi, openAdmin, uniqueName } from './harness';

test('a completed tournament appears in the Hall of Fame with its joint winners', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const riley = uniqueName('Riley');
  const jordan = uniqueName('Jordan');
  const phones = [
    await checkInPhone(browser, tournament, riley),
    await checkInPhone(browser, tournament, jordan),
  ];

  await admin.page.getByRole('button', { name: /start game night/i }).click();
  // Wait for the start to land: the admin's screen moves on to the Events tab.
  await expect(admin.page.getByRole('tab', { name: 'Events', selected: true })).toBeVisible();
  await admin.page.getByRole('tab', { name: 'Scores' }).click();
  for (const name of [riley, jordan]) {
    await admin.page.getByLabel('Player to adjust').selectOption({ label: name });
    await admin.page.getByLabel(/points to add/i).fill('100');
    await admin.page.getByLabel('Reason').fill('Round one');
    await admin.page.getByRole('button', { name: /apply adjustment/i }).click();
    await expect(admin.page.getByLabel('Reason')).toHaveValue('');
  }
  await admin.page.getByRole('tab', { name: 'Events' }).click();
  await admin.page.getByRole('button', { name: /end tournament/i }).click();
  await expect(admin.page.getByRole('heading', { name: /final standings/i })).toBeVisible();

  await admin.page.getByRole('button', { name: /hall of fame/i }).click();
  // Joint winners are listed together, in either order.
  const result = admin.page.getByRole('article').filter({ hasText: riley });
  await expect(result.getByRole('heading')).toContainText(riley);
  await expect(result.getByRole('heading')).toContainText(jordan);
  await expect(result.getByRole('heading')).toContainText('&');
  await expect(result).toContainText(`${riley}: 100`);
  await expect(result).toContainText(`${jordan}: 100`);

  // The all-time table counts the joint win for each; adjustments add points but nothing
  // possible.
  const table = admin.page.getByRole('table', { name: 'All-time table' });
  const row = table.getByRole('row').filter({ hasText: riley });
  await expect(row.getByRole('cell').nth(1)).toHaveText('1');
  await expect(row).toContainText('100 points');

  for (const device of [admin, ...phones]) await device.context.close();
});
