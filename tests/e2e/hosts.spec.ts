import { expect } from '@playwright/test';
import { test } from './fixtures';
import { checkInPhone, createTournamentViaApi, openAdmin, uniqueName } from './harness';

test('the admin hands an event to a player, sees a player’s view, and takes it back', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const alexName = uniqueName('Alex');
  const beaName = uniqueName('Bea');
  const alex = await checkInPhone(browser, tournament, alexName);
  const bea = await checkInPhone(browser, tournament, beaName);
  alex.page.on('dialog', (dialog) => void dialog.accept());

  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Quiz');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByLabel('Seconds per question').fill('120');
  await add.getByRole('button', { name: 'Add event' }).click();

  // The admin offers the role; the admin stays host until Alex accepts on Alex's phone.
  const item = admin.page.getByRole('listitem', { name: 'Quiz' });
  const offer = item.getByRole('form', { name: 'Offer hosting of Quiz' });
  await offer.getByLabel('Offer hosting to').selectOption({ label: alexName });
  await offer.getByRole('button', { name: 'Offer' }).click();
  await expect(item).toContainText(`Waiting for ${alexName} to accept hosting.`);
  await expect(item.getByRole('button', { name: 'Start Quiz' })).toBeVisible();
  const prompt = alex.page.getByRole('region', { name: 'Host Quiz?' });
  await prompt.getByRole('button', { name: 'Accept' }).click();

  // Now the event is Alex's: the admin cannot start or change it.
  await expect(item).toContainText(`Hosted by ${alexName}`);
  await expect(item.getByRole('button', { name: 'Start Quiz' })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Options' })).toHaveCount(0);
  await alex.page.getByRole('tab', { name: 'Events' }).click();
  const hosting = alex.page.getByRole('list', { name: 'Events you host' });
  await hosting.getByRole('button', { name: 'Start Quiz' }).click();

  // Bea plays; Alex runs it; the admin sees only what a player or onlooker sees.
  await expect(bea.page.getByRole('heading', { name: 'Two plus two?' })).toBeVisible();
  await alex.page.getByRole('tab', { name: 'Event', exact: true }).click();
  await expect(alex.page.getByRole('button', { name: 'Finish event' })).toBeVisible();
  await admin.page.getByRole('tab', { name: 'Event', exact: true }).click();
  await expect(
    admin.page.getByText(`${alexName} is hosting. You see what a player sees.`),
  ).toBeVisible();
  await expect(admin.page.getByRole('button', { name: 'Finish event' })).toHaveCount(0);
  await expect(admin.page.getByRole('button', { name: 'Close question' })).toHaveCount(0);

  // The admin takes the role back at once.
  await admin.page.getByRole('button', { name: 'Take hosting back' }).click();
  await expect(admin.page.getByRole('button', { name: 'Finish event' })).toBeVisible();
  await expect(alex.page.getByRole('button', { name: 'Finish event' })).toHaveCount(0);
  await admin.page.getByRole('button', { name: 'Cancel event' }).click();

  for (const device of [admin, alex, bea]) await device.context.close();
});
