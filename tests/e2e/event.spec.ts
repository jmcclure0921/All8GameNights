import { expect } from '@playwright/test';
import { test } from './fixtures';
import { checkInPhone, createTournamentViaApi, openAdmin, uniqueName } from './harness';

test('the admin runs a practice event that two phones play', async ({ browser }) => {
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const alexName = uniqueName('Alex');
  const beaName = uniqueName('Bea');
  const alex = await checkInPhone(browser, tournament, alexName);
  const bea = await checkInPhone(browser, tournament, beaName);

  await admin.page.getByRole('button', { name: /start game night/i }).click();

  // Add the event with two questions and a generous deadline.
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Warm-up');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4\nCapital of France? | Paris');
  await add.getByLabel('Seconds per question').fill('120');
  await add.getByRole('button', { name: 'Add event' }).click();

  const upcoming = admin.page.getByRole('listitem', { name: 'Warm-up' });
  await expect(upcoming).toContainText('2 playing');
  await upcoming.getByRole('button', { name: 'Start Warm-up' }).click();

  // Each phone answers privately; the host sees both answers, phones only their own.
  for (const [phone, answer] of [
    [alex.page, '4'],
    [bea.page, 'five'],
  ] as const) {
    await expect(phone.getByRole('heading', { name: 'Two plus two?' })).toBeVisible();
    await phone.getByLabel('Your answer').fill(answer);
    await phone.getByRole('button', { name: 'Send answer' }).click();
    await expect(phone.getByText(`Your answer: ${answer}`)).toBeVisible();
  }
  await expect(alex.page.getByText('five')).toHaveCount(0);
  await expect(bea.page.getByText('Your answer: 4')).toHaveCount(0);
  const answers = admin.page.getByRole('list', { name: 'Answers' });
  await expect(answers).toContainText(`${alexName}: 4`);
  await expect(answers).toContainText(`${beaName}: five`);

  // Both answered, so the question closed by itself; everyone sees the answer now.
  await expect(bea.page.getByText('The answer was 4.')).toBeVisible();
  await admin.page.getByRole('button', { name: 'Next question' }).click();
  await expect(alex.page.getByRole('heading', { name: 'Capital of France?' })).toBeVisible();
  await alex.page.getByLabel('Your answer').fill('Paris');
  await alex.page.getByRole('button', { name: 'Send answer' }).click();
  await admin.page.getByRole('button', { name: 'Close question' }).click();
  await admin.page.getByRole('button', { name: 'End the round' }).click();
  await admin.page.getByRole('button', { name: 'Finish event' }).click();

  // Results reach the ledger and every screen.
  await bea.page.getByRole('tab', { name: 'Scores' }).click();
  const standings = bea.page.getByRole('list', { name: /current standings/i });
  await expect(standings.getByLabel('2 points')).toBeVisible();
  await bea.page.getByRole('tab', { name: 'Events' }).click();
  await expect(bea.page.getByRole('list', { name: 'Results of Warm-up' })).toContainText(
    `${alexName}: 2 of 2`,
  );
  await expect(admin.page.getByRole('list', { name: 'Past events' })).toContainText('Finished');

  for (const device of [admin, alex, bea]) await device.context.close();
});

test('a tied event waits for the host to break the tie, and can go back first', async ({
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
  await add.getByLabel('Title').fill('Decider');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByLabel('Seconds per question').fill('120');
  await add.getByLabel('Break a tie for first place').check();
  await add.getByRole('button', { name: 'Add event' }).click();
  await admin.page.getByRole('button', { name: 'Start Decider' }).click();
  for (const phone of [alex.page, bea.page]) {
    await phone.getByLabel('Your answer').fill('4');
    await phone.getByRole('button', { name: 'Send answer' }).click();
  }
  await admin.page.getByRole('button', { name: 'End the round' }).click();
  await admin.page.getByRole('button', { name: 'Finish event' }).click();

  // Level for first: the tie screen, on every phone too.
  const tie = admin.page.getByRole('list', { name: 'Tied places' });
  await expect(tie).toContainText(`Level for first place: ${alexName}, ${beaName}`);
  await expect(alex.page.getByRole('list', { name: 'Tied places' })).toBeVisible();
  // Back to the game, exactly as it was, then finish again.
  await admin.page.getByRole('button', { name: 'Back to game' }).click();
  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await tie.getByRole('button', { name: 'Start tie-breaker' }).click();

  const decide = admin.page.getByRole('region', { name: 'Decide the tie' });
  await decide.getByLabel(beaName).selectOption('1');
  await decide.getByLabel(alexName).selectOption('2');
  await decide.getByRole('button', { name: 'Save this order' }).click();
  await expect(bea.page.getByRole('region', { name: 'Tie-breaker' })).toContainText(
    `1st: ${beaName}`,
  );
  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await expect(tie).toHaveCount(0);
  await admin.page.getByRole('tab', { name: 'Scores' }).click();
  const standings = admin.page.getByRole('list', { name: /current standings/i });
  await expect(
    standings.getByRole('listitem').filter({ hasText: beaName }).getByLabel('2 points'),
  ).toBeVisible();

  for (const device of [admin, alex, bea]) await device.context.close();
});
