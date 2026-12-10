import { expect } from '@playwright/test';
import { test } from './fixtures';
import { checkInPhone, createTournamentViaApi, openAdmin, uniqueName } from './harness';

test('the admin corrects a result, ends the night, reopens it with the PIN, and deletes it', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const alexName = uniqueName('Alex');
  const beaName = uniqueName('Bea');
  const alex = await checkInPhone(browser, tournament, alexName);
  const bea = await checkInPhone(browser, tournament, beaName);

  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Quiz');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByLabel('Seconds per question').fill('120');
  await add.getByRole('button', { name: 'Add event' }).click();
  await admin.page.getByRole('button', { name: 'Start Quiz' }).click();
  for (const [phone, answer] of [
    [alex.page, '4'],
    [bea.page, '5'],
  ] as const) {
    await phone.getByLabel('Your answer').fill(answer);
    await phone.getByRole('button', { name: 'Send answer' }).click();
  }
  await admin.page.getByRole('button', { name: 'End the round' }).click();
  await admin.page.getByRole('button', { name: 'Finish event' }).click();

  // Bea's answer was marked wrong by mistake: the admin corrects it.
  await admin.page.getByRole('tab', { name: 'Scores' }).click();
  const form = admin.page.getByRole('form', { name: 'Correct an event result' });
  await form.getByLabel('Event').selectOption({ label: 'Quiz' });
  await form.getByLabel('Who').selectOption({ label: beaName });
  await form.getByLabel(/points to add/i).fill('1');
  await form.getByLabel('Reason (optional)').fill('Five was accepted');
  await form.getByRole('button', { name: 'Apply correction' }).click();
  await expect(form.getByRole('status')).toContainText(`Corrected “Quiz” for ${beaName}.`);
  const standings = admin.page.getByRole('list', { name: /current standings/i });
  await expect(
    standings.getByRole('listitem').filter({ hasText: beaName }).getByLabel('1 points'),
  ).toBeVisible();

  // Ended as a joint win, reopened with the PIN, then deleted.
  await admin.page.getByRole('tab', { name: 'Events' }).click();
  await admin.page.getByRole('button', { name: /end tournament/i }).click();
  await admin.page
    .getByRole('region', { name: 'Tie for the win' })
    .getByRole('button', { name: 'Joint winners' })
    .click();
  await expect(admin.page.getByRole('heading', { name: /final standings/i })).toBeVisible();
  await admin.page.getByRole('tab', { name: 'Settings' }).click();
  const housekeeping = admin.page.getByRole('region', { name: 'Fix or remove this tournament' });
  await housekeeping.getByLabel('Admin PIN').fill('0000');
  await housekeeping.getByRole('button', { name: 'Reopen tournament' }).click();
  await expect(housekeeping.getByRole('alert')).toContainText('not the admin PIN');
  await housekeeping.getByLabel('Admin PIN').fill(tournament.adminPin);
  await housekeeping.getByRole('button', { name: 'Reopen tournament' }).click();
  await expect(admin.page.getByRole('heading', { name: 'Game night is on' })).toBeVisible();

  await admin.page.getByRole('tab', { name: 'Settings' }).click();
  await housekeeping.getByLabel('Admin PIN').fill(tournament.adminPin);
  await housekeeping.getByRole('button', { name: 'Delete tournament' }).click();
  await expect(
    admin.page.getByRole('heading', { name: 'Make game night legendary.' }),
  ).toBeVisible();
  await alex.page.reload();
  // Not found, or (when other tests on this machine have also asked for missing codes)
  // refused by the per-address limit on invalid codes: either way it is gone for Alex.
  await expect(alex.page.getByRole('heading', { name: 'Tournament unavailable' })).toBeVisible();
  await expect(alex.page.getByRole('alert')).toContainText(
    /could not be found|too many invalid join-code attempts/i,
  );

  for (const device of [admin, alex, bea]) await device.context.close();
});
