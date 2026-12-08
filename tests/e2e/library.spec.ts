import { expect, test } from '@playwright/test';
import {
  checkInPhone,
  createTournamentViaApi,
  openAdmin,
  stackEnvironment,
  uniqueName,
} from './harness';

test('the organiser fills a library, a host picks from it, and the item shows as used', async ({
  browser,
}) => {
  const prompt = `${uniqueName('Largest planet')}?`;

  // The libraries need no tournament: the organiser PIN opens every one.
  const organiser = await browser.newContext();
  const shelf = await organiser.newPage();
  await shelf.goto('/');
  await shelf.getByRole('button', { name: 'Libraries' }).click();
  const open = shelf.getByRole('form', { name: 'Open the libraries' });
  await open.getByLabel('PIN', { exact: true }).fill(stackEnvironment().organiserPin);
  await open.getByRole('button', { name: 'Open' }).click();
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Practice round \(\d+\)$/ })
    .click();
  const library = shelf.getByRole('region', { name: 'Practice round library' });
  await library.getByRole('button', { name: 'Add an item' }).click();
  const form = library.getByRole('form', { name: 'New question' });
  await form.getByLabel('Question').fill(prompt);
  await form.getByLabel('Answer').fill('Jupiter');
  await form.getByRole('button', { name: 'Save question' }).click();
  const entry = library.getByRole('listitem', { name: prompt });
  await expect(entry).toContainText('Never used');

  // The same prompt twice is refused by the event type, with its reason shown.
  await library.getByRole('button', { name: 'Add an item' }).click();
  await form.getByLabel('Question').fill(prompt);
  await form.getByLabel('Answer').fill('Saturn');
  await form.getByRole('button', { name: 'Save question' }).click();
  await expect(form.getByRole('alert')).toBeVisible();

  // A tournament's event takes its questions from the library.
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const alex = await checkInPhone(browser, tournament, uniqueName('Alex'));
  const bea = await checkInPhone(browser, tournament, uniqueName('Bea'));
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Planets');
  await add.getByLabel(/one per line/i).fill('');
  await add.getByLabel('Take questions from the library').check();
  await add.getByLabel('Seconds per question').fill('120');
  await add.getByRole('button', { name: 'Add event' }).click();

  const item = admin.page.getByRole('listitem', { name: 'Planets' });
  await expect(item).toContainText('Pick at least one question from the library.');
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Pick questions' });
  await setup.getByLabel(prompt).check();
  await setup.getByRole('button', { name: 'Save picked questions' }).click();
  await expect(item).not.toContainText('Pick at least one question from the library.');
  await item.getByRole('button', { name: 'Start Planets' }).click();

  await expect(alex.page.getByRole('heading', { name: prompt })).toBeVisible();
  await admin.page.getByRole('button', { name: 'Close question' }).click();
  await admin.page.getByRole('button', { name: 'End the round' }).click();
  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await expect(admin.page.getByRole('button', { name: 'Finish event' })).toHaveCount(0);

  // Back in the library, the item now says where it was used and can only be archived.
  await shelf.reload();
  await shelf.getByRole('button', { name: 'Libraries' }).click();
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Practice round \(\d+\)$/ })
    .click();
  await expect(entry).toContainText('Used in 1 tournament');
  await expect(entry.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await expect(entry.getByRole('button', { name: 'Archive' })).toBeVisible();

  for (const context of [organiser, admin.context, alex.context, bea.context])
    await context.close();
});

test('the organiser pastes many questions after checking them, and attaches a picture', async ({
  browser,
}) => {
  const tag = uniqueName('Paste');
  const organiser = await browser.newContext();
  const shelf = await organiser.newPage();
  await shelf.goto('/');
  await shelf.getByRole('button', { name: 'Libraries' }).click();
  const open = shelf.getByRole('form', { name: 'Open the libraries' });
  await open.getByLabel('PIN', { exact: true }).fill(stackEnvironment().organiserPin);
  await open.getByRole('button', { name: 'Open' }).click();
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Practice round \(\d+\)$/ })
    .click();
  const library = shelf.getByRole('region', { name: 'Practice round library' });

  await library.getByText('Paste many items').click();
  await library
    .getByLabel(/one item per line/i)
    .fill([`${tag} one? | 1`, `${tag} one? | again`, `${tag} no answer?`].join('\n'));
  await library.getByRole('button', { name: 'Check lines' }).click();
  const checked = library.getByRole('list', { name: 'Checked lines' });
  await expect(checked.getByRole('listitem').nth(0)).toContainText('New');
  await expect(checked.getByRole('listitem').nth(1)).toContainText('Refused');
  await expect(checked.getByRole('listitem').nth(2)).toContainText('Not valid');
  await library.getByRole('button', { name: 'Save 1 new item' }).click();
  await expect(library.getByRole('status')).toContainText('Saved 1 new item.');
  await expect(library.getByRole('listitem', { name: `${tag} one?` })).toBeVisible();

  // A question with a picture: the file goes to private storage, the item refers to it.
  await library.getByRole('button', { name: 'Add an item' }).click();
  const form = library.getByRole('form', { name: 'New question' });
  await form.getByLabel('Question').fill(`${tag} picture?`);
  await form.getByLabel('Answer').fill('dot');
  await form.getByLabel('Picture (optional)').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(form.getByText('A picture is attached.')).toBeVisible();
  await form.getByRole('button', { name: 'Save question' }).click();
  await expect(library.getByRole('listitem', { name: `${tag} picture?` })).toBeVisible();

  await organiser.close();
});
