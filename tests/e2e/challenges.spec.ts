// A Challenges event from setup to results, with a host, four phones in two teams, a player
// without a phone, and the shared display; and the library's equipment list. Every
// challenge is original sample text made up for the test.
import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import {
  challengesLibrary,
  checkInPhone,
  createTournamentViaApi,
  leaveOutAllBut,
  libraryToken,
  newToken,
  openAdmin,
  openDisplay,
  seedChallenges,
  stackEnvironment,
  uniqueName,
} from './harness';

/** A tap the test counts toward the success criteria's tap budgets. */
async function counted(taps: { count: number }, click: Promise<void>) {
  await click;
  taps.count += 1;
}

const nextStep = (page: Page) => page.locator('.ch-next');

test('a host runs Challenges for four phones in two teams, a player without a phone, and a display', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const seeded = await seedChallenges();
  const tournament = await createTournamentViaApi({ teamMode: 'fixed', teamNameMode: 'random' });
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const display = await openDisplay(browser, tournament);
  const screen = display.page;
  const names = [uniqueName('Ann'), uniqueName('Ben'), uniqueName('Cat'), uniqueName('Dan')];
  const [ann, ben, cat, dan] = await Promise.all(
    names.map((name) => checkInPhone(browser, tournament, name)),
  );
  const eve = uniqueName('Eve');
  await admin.page.getByLabel(/player name/i).fill(eve);
  await admin.page.getByRole('button', { name: /add player/i }).click();
  await expect(admin.page.getByText(eve)).toBeVisible();

  // Add the event with the default points, and leave out every challenge but this run's.
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Challenges' });
  await add.getByLabel('Title').fill('Challenge night');
  await add.getByRole('button', { name: 'Add event' }).click();
  const item = admin.page.getByRole('listitem', { name: 'Challenge night' });
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Challenges setup' });
  await leaveOutAllBut(setup, seeded.tag);
  await expect(setup.getByRole('status')).toContainText('5 solo and 0 matched challenges');

  // Start: two teams, Eve (no phone) with Ann and Cat.
  await item.getByRole('button', { name: 'Start Challenge night' }).click();
  const form = admin.page.getByRole('form', { name: 'Form teams' });
  await form.getByLabel('Number of teams').fill('2');
  await form.getByLabel('Choose the teams myself').check();
  for (const [name, team] of [
    [names[0], 'Team 1'],
    [names[1], 'Team 2'],
    [names[2], 'Team 1'],
    [names[3], 'Team 2'],
    [eve, 'Team 1'],
  ]) {
    await form.getByRole('combobox', { name }).selectOption({ label: team });
  }
  await form.getByRole('button', { name: 'Form teams' }).click();
  await admin.page
    .getByRole('region', { name: 'Draft teams' })
    .getByRole('button', { name: 'Confirm teams' })
    .click();
  await admin.page.getByRole('button', { name: 'Begin Challenge night' }).click();

  // Everyone holds one of this run's challenges and reads it; nobody can start yet.
  for (const phone of [ann, ben, cat, dan]) {
    await expect(nextStep(phone.page)).toHaveText('Read your challenge. Play opens soon.');
    await expect(
      phone.page.getByRole('heading', { name: 'Play has not opened yet' }),
    ).toBeVisible();
    await expect(phone.page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);
  }
  const host = admin.page.getByRole('region', { name: 'Play' });
  await host.getByRole('button', { name: 'Open play' }).click();
  await expect(host).toContainText('Play is open.');

  // SC-001: from the event on screen to a running clock, the holder taps once.
  const annTaps = { count: 0 };
  await expect(nextStep(ann.page)).toHaveText('Your challenge is free to play: tap Start.');
  await counted(annTaps, ann.page.getByRole('button', { name: 'Start', exact: true }).click());
  await expect(nextStep(ann.page)).toHaveText('Your clock is running. Tap Done when you finish.');
  await expect(ann.page.getByRole('timer')).toBeVisible();
  expect(annTaps.count).toBeLessThanOrEqual(2);
  await expect(screen.getByRole('timer').first()).toBeVisible();
  await expect(screen.getByText(names[0], { exact: false }).first()).toBeVisible();

  // A teammate taps Done; the holder records a pass, undoes it, and records it again.
  const annCardOnCat = cat.page
    .getByRole('region', { name: 'Your team' })
    .getByRole('article', { name: new RegExp(`^${names[0]}: `) });
  await annCardOnCat.getByRole('button', { name: 'Done' }).click();
  await expect(nextStep(ann.page)).toHaveText('Say whether you passed.');
  await ann.page.getByRole('button', { name: '✓ I passed' }).click();
  await expect(nextStep(ann.page)).toHaveText('You passed. Cheer on the others.');
  await ann.page.getByRole('button', { name: 'Undo' }).click();
  await expect(nextStep(ann.page)).toHaveText('Say whether you passed.');
  await ann.page.getByRole('button', { name: '✓ I passed' }).click();
  await expect(nextStep(ann.page)).toHaveText('You passed. Cheer on the others.');
  // A phone shows no control its player may not use.
  await expect(
    ben.page.getByRole('article', { name: new RegExp(`^${names[0]}: `) }).getByRole('button'),
  ).toHaveCount(0);

  // SC-007: the host runs and records Eve's challenge in four taps or fewer.
  const hostTaps = { count: 0 };
  const eveCard = admin.page.getByRole('article', { name: new RegExp(`^${eve}: `) });
  await counted(hostTaps, eveCard.getByRole('button', { name: `Start ${eve}’s clock` }).click());
  await counted(hostTaps, eveCard.getByRole('button', { name: `Stop ${eve}’s clock` }).click());
  await counted(hostTaps, eveCard.getByRole('button', { name: `✓ ${eve} passed` }).click());
  await expect(eveCard).toContainText('Passed');
  expect(hostTaps.count).toBeLessThanOrEqual(4);

  // Ben fails his; Cat and Dan have not played. Finishing warns, then finishes anyway.
  await ben.page.getByRole('button', { name: 'Start', exact: true }).click();
  await ben.page.getByRole('button', { name: 'Done' }).click();
  await ben.page.getByRole('button', { name: '✗ I failed' }).click();
  await expect(nextStep(ben.page)).toHaveText('You have played. Cheer on the others.');
  const warnings: string[] = [];
  admin.page.on('dialog', (dialog) => warnings.push(dialog.message()));
  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await expect(admin.page.getByRole('button', { name: 'Finish event' })).toHaveCount(0);
  expect(warnings.some((text) => text.includes('Still to play'))).toBe(true);
  expect(warnings.some((text) => text.includes(names[2]) && text.includes(names[3]))).toBe(true);

  await seeded.archive();
  for (const device of [admin, display, ann, ben, cat, dan]) await device.context.close();
});

test('the organiser keeps an equipment list and adds a challenge that needs it', async ({
  browser,
}) => {
  const tag = newToken().slice(0, 6);
  const consoleName = `Console ${tag}`;
  const renamed = `Games console ${tag}`;
  const challenge = `Kart Duel ${tag}`;
  const context = await browser.newContext();
  const shelf = await context.newPage();
  await shelf.goto('/');
  await shelf.getByRole('button', { name: 'Libraries' }).click();
  const open = shelf.getByRole('form', { name: 'Open the libraries' });
  await open.getByLabel('PIN', { exact: true }).fill(stackEnvironment().organiserPin);
  await open.getByRole('button', { name: 'Open' }).click();
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Challenges \(\d+\)$/ })
    .click();
  const library = shelf.getByRole('region', { name: 'Challenges library' });

  // The eight carried-over challenges are there, Mirror Match one against one.
  await expect(library.getByText('Mirror Match (1v1)')).toBeVisible();

  await library.getByText(/^Equipment \(\d+\)$/).click();
  await library.getByLabel('Add to Equipment').fill(consoleName);
  await library.getByRole('button', { name: 'Add', exact: true }).click();
  const equipment = library.getByRole('list', { name: 'Equipment' });
  await expect(equipment.getByRole('listitem', { name: consoleName })).toContainText(
    'Not needed by any item',
  );

  await library.getByRole('button', { name: 'Add an item' }).click();
  const form = library.getByRole('form', { name: 'New challenge' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('mirror  match');
  await expect(form.getByRole('status')).toContainText('“Mirror Match” is already in the library');
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill(challenge);
  await form.getByLabel('Instructions').fill('Sample instructions: race one lap each.');
  await form.getByLabel('Against another team').check();
  await form.getByLabel('Players per side').fill('2');
  await form.getByRole('checkbox', { name: consoleName }).check();
  await form.getByLabel(/^Time limit in seconds/).fill('90');
  await form.getByRole('button', { name: 'Save challenge' }).click();
  await expect(library.getByText(`${challenge} (2v2)`)).toBeVisible();
  await expect(equipment.getByRole('listitem', { name: consoleName })).toContainText(
    'Needed by 1 item',
  );

  // A rename reaches the challenge; a name still needed cannot be removed.
  const entry = equipment.getByRole('listitem', { name: consoleName });
  await entry.getByRole('button', { name: `Rename ${consoleName}` }).click();
  await entry.getByLabel(`New name for ${consoleName}`).fill(renamed);
  await entry.getByRole('button', { name: 'Rename' }).click();
  const after = equipment.getByRole('listitem', { name: renamed });
  await expect(after).toContainText('Needed by 1 item');
  await expect(after.getByRole('button', { name: /^Remove/ })).toHaveCount(0);

  // Tidy up: the unused challenge goes, then its equipment name.
  const token = await libraryToken();
  const listed = await challengesLibrary<{ items: { id: string; data: { name: string } }[] }>(
    token,
    'items',
  );
  const made = listed.body.items.find((one) => one.data.name === challenge);
  if (made) await challengesLibrary(token, `items/${made.id}/delete`, {});
  await challengesLibrary(token, 'lists/equipment', { remove: renamed });
  await context.close();
});
