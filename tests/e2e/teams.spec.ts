import { expect } from '@playwright/test';
import { test } from './fixtures';
import { checkInPhone, createTournamentViaApi, openAdmin, uniqueName } from './harness';

test('the host forms teams in private, the teams vote on names, and the event begins', async ({
  browser,
}) => {
  const tournament = await createTournamentViaApi({ teamMode: 'fixed', teamNameMode: 'manual' });
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const alexName = uniqueName('Alex');
  const beaName = uniqueName('Bea');
  const alex = await checkInPhone(browser, tournament, alexName);
  const bea = await checkInPhone(browser, tournament, beaName);
  for (const phone of [alex, bea]) phone.page.on('dialog', (dialog) => void dialog.accept());

  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round (teams)' });
  await add.getByLabel('Title').fill('Team quiz');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByRole('button', { name: 'Add event' }).click();

  // Starting a team event asks how to form the teams.
  const upcoming = admin.page.getByRole('listitem', { name: 'Team quiz' });
  await upcoming.getByRole('button', { name: 'Start Team quiz' }).click();
  const form = admin.page.getByRole('form', { name: 'Form teams' });
  await form.getByLabel('Number of teams').fill('2');
  await form.getByLabel('Choose the teams myself').check();
  await form.getByRole('combobox', { name: alexName }).selectOption({ label: 'Team 1' });
  await form.getByRole('combobox', { name: beaName }).selectOption({ label: 'Team 2' });
  await form.getByRole('button', { name: 'Form teams' }).click();

  // The draft is the host's alone; moves are taps.
  const draft = admin.page.getByRole('region', { name: 'Draft teams' });
  await expect(draft.getByRole('listitem', { name: 'Team 2' })).toContainText(beaName);
  for (const phone of [alex, bea]) {
    await expect(phone.page.getByRole('heading', { name: 'Teams are being formed' })).toBeVisible();
    await expect(phone.page.getByRole('region', { name: 'Draft teams' })).toHaveCount(0);
    // Every player is waiting on the draft, not left out of the event.
    await expect(phone.page.getByText('You are not in this event')).toHaveCount(0);
  }
  await expect(alex.page.getByText(beaName)).toHaveCount(0);
  await draft.getByRole('button', { name: beaName }).click();
  await draft.getByRole('button', { name: 'Move to Team 1' }).click();
  await expect(draft.getByRole('listitem', { name: 'Team 1' })).toContainText(beaName);
  await draft.getByRole('button', { name: beaName }).click();
  await draft.getByRole('button', { name: 'Move to Team 2' }).click();
  await expect(draft.getByRole('listitem', { name: 'Team 2' })).toContainText(beaName);
  await draft.getByRole('button', { name: 'Confirm teams' }).click();
  // Once confirmed, each phone shows its own team while the names are chosen.
  await expect(alex.page.getByRole('heading', { name: 'Your team: Team 1' })).toBeVisible();
  await expect(alex.page.getByRole('region', { name: 'Name your team' })).toBeVisible();
  await expect(bea.page.getByRole('heading', { name: 'Your team: Team 2' })).toBeVisible();
  await expect(bea.page.getByText('You are not in this event')).toHaveCount(0);

  // Alex suggests a name and locks in; Bea adds a generated name and locks in.
  const alexVote = alex.page.getByRole('region', { name: 'Name your team' });
  await alexVote.getByLabel('Suggest a name').fill('Night Owls');
  await alexVote.getByRole('button', { name: 'Suggest' }).click();
  await alexVote.getByRole('button', { name: 'Rank Night Owls' }).click();
  await alexVote.getByRole('button', { name: 'Save ranking' }).click();
  await expect(alexVote.getByText('Leading now: Night Owls')).toBeVisible();
  const progress = admin.page.getByRole('list', { name: 'Naming progress' });
  await expect(progress).toContainText('0 of 1 locked in');
  await alexVote.getByRole('button', { name: 'Lock in' }).click();
  await expect(alexVote.getByText('You have locked in your ranking.')).toBeVisible();

  const beaVote = bea.page.getByRole('region', { name: 'Name your team' });
  await expect(beaVote.getByText('Night Owls')).toHaveCount(0);
  await beaVote.getByRole('button', { name: 'Add a generated name' }).click();
  await beaVote.getByRole('button', { name: /^Rank / }).click();
  await beaVote.getByRole('button', { name: 'Lock in' }).click();

  // Everyone locked in, so the names are revealed to every screen.
  for (const device of [admin, alex, bea]) {
    await expect(device.page.getByRole('region', { name: 'The teams' })).toContainText(
      'Night Owls',
    );
  }
  await admin.page.getByRole('button', { name: 'Begin Team quiz' }).click();
  await expect(alex.page.getByRole('heading', { name: 'Your team: Night Owls' })).toBeVisible();
  await expect(bea.page.getByRole('heading', { name: /^Your team: / })).not.toContainText(
    'Night Owls',
  );

  await admin.page.getByRole('button', { name: 'Cancel event' }).click();
  await admin.page.getByRole('tab', { name: 'Players' }).click();
  await expect(admin.page.getByRole('region', { name: 'Teams' })).toContainText('Night Owls');

  for (const device of [admin, alex, bea]) await device.context.close();
});
