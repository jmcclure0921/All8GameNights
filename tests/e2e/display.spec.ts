import { expect } from '@playwright/test';
import { test } from './fixtures';
import {
  checkInPhone,
  createTournamentViaApi,
  openAdmin,
  openDisplay,
  uniqueName,
} from './harness';

test('the shared display follows the night with its codes, and shows nothing private', async ({
  browser,
}) => {
  // Four devices and a whole night, including a dropped connection: more than the default.
  test.setTimeout(60_000);
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const display = await openDisplay(browser, tournament);
  const screen = display.page;
  const header = screen.getByRole('region', { name: 'How to join' });

  // The lobby: a large join code, no controls, nobody here yet.
  await expect(header).toHaveAttribute('data-size', 'large');
  await expect(header.getByRole('img', { name: `Join code ${tournament.code}` })).toBeVisible();
  await expect(header).toContainText(tournament.code);
  await expect(header.getByRole('img', { name: /Wi-Fi code/ })).toHaveCount(0);
  await expect(screen.getByRole('button')).toHaveCount(0);

  // One tap anywhere allows sound; the reminder stays until then.
  const soundPrompt = screen.getByText('Tap anywhere on this screen to turn on sound.');
  await expect(soundPrompt).toBeVisible();
  await screen.mouse.click(20, 20);
  await expect(soundPrompt).toHaveCount(0);

  // The admin saves Wi-Fi details; the display puts the Wi-Fi code first.
  await admin.page.getByRole('tab', { name: 'Settings' }).click();
  const wifi = admin.page.getByRole('form', { name: 'Wi-Fi details' });
  await wifi.getByLabel('Network name').fill('Party; Net');
  await wifi.getByLabel('Wi-Fi password').fill('letmein123');
  await wifi.getByRole('button', { name: 'Save Wi-Fi details' }).click();
  await expect(admin.page.getByText('The display now shows these Wi-Fi details.')).toBeVisible();
  const codes = header.getByRole('img');
  await expect(codes.nth(0)).toHaveAccessibleName('Wi-Fi code for Party; Net');
  await expect(codes.nth(1)).toHaveAccessibleName(`Join code ${tournament.code}`);
  await expect(header).toContainText('letmein123');

  // Players check in and appear in the lobby.
  const alexName = uniqueName('Alex');
  const beaName = uniqueName('Bea');
  const alex = await checkInPhone(browser, tournament, alexName);
  const bea = await checkInPhone(browser, tournament, beaName);
  const here = screen.getByRole('list', { name: 'Checked-in players' });
  await expect(here).toContainText(alexName);
  await expect(here).toContainText(beaName);

  // An event runs: the header shrinks, the event's display screen fills the rest, and the
  // banner names whoever still has to answer.
  await admin.page.getByRole('tab', { name: 'Players' }).click();
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  await admin.page.getByRole('tab', { name: 'Events', exact: true }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Quiz');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByLabel('Seconds per question').fill('120');
  await add.getByRole('button', { name: 'Add event' }).click();
  await admin.page.getByRole('button', { name: 'Start Quiz' }).click();

  await expect(screen.getByRole('heading', { name: 'Two plus two?' })).toBeVisible();
  await expect(header).toHaveAttribute('data-size', 'slim');
  const banner = screen.getByRole('status', { name: 'Check your phones' });
  await expect(banner).toContainText('Answer on your phone');
  await expect(banner).toContainText(alexName);
  await expect(banner).toContainText(beaName);
  await expect(banner.getByRole('timer')).toContainText('s left');

  await alex.page.getByLabel('Your answer').fill('Quattro');
  await alex.page.getByRole('button', { name: 'Send answer' }).click();
  await expect(banner).not.toContainText(alexName);
  await expect(banner).toContainText(beaName);

  // Nothing host-only or private reaches the display: no answer, no correct answer while
  // the question is open, no controls.
  await expect(admin.page.getByText('Correct answer: 4')).toBeVisible();
  await expect(screen.getByText(/Correct answer/)).toHaveCount(0);
  await expect(screen.getByText('Quattro')).toHaveCount(0);
  await expect(screen.getByRole('button')).toHaveCount(0);
  await expect(screen.getByRole('textbox')).toHaveCount(0);

  // A lost connection shows a warning that clears by itself.
  await display.context.setOffline(true);
  await expect(screen.getByRole('alert')).toContainText('Connection lost');
  await display.context.setOffline(false);
  await expect(screen.getByRole('alert')).toHaveCount(0, { timeout: 30_000 });

  // Once everyone has answered, the question closes, the banner goes, and the answer shows.
  await bea.page.getByLabel('Your answer').fill('4');
  await bea.page.getByRole('button', { name: 'Send answer' }).click();
  await expect(banner).toHaveCount(0);
  await expect(screen.getByText('The answer was 4.')).toBeVisible();
  await expect(screen.getByText('Quattro')).toHaveCount(0);

  // Between events the codes are large again and the last results show.
  await admin.page.getByRole('button', { name: 'End the round' }).click();
  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await expect(header).toHaveAttribute('data-size', 'large');
  await expect(screen.getByRole('region', { name: 'Results of Quiz' })).toBeVisible();
  await expect(screen.getByRole('button')).toHaveCount(0);

  // The finale: the winners, with no controls.
  await admin.page.getByRole('button', { name: 'End tournament' }).click();
  await expect(screen.getByRole('region', { name: 'Winners' })).toContainText(beaName);

  for (const device of [admin, alex, bea, display]) await device.context.close();
});
