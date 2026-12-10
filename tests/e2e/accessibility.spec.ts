// Checks the phone screens against the accessibility targets: text at least 16 px, tap
// targets at least 44 px tall, and text contrast of at least 4.5:1 against the background
// behind it. Run on the admin's, a player's, and the library's screens with an event
// running, on a phone-sized window.
import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import {
  checkInPhone,
  createTournamentViaApi,
  leaveOutAllBut,
  openAdmin,
  openDisplay,
  openPlayer,
  seedChallenges,
  seedQuizLibrary,
  stackEnvironment,
  uniqueName,
} from './harness';

interface Finding {
  what: string;
  text: string;
  value: number;
}

/** Measures what is on screen now; returns anything below the targets. */
async function audit(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const findings: { what: string; text: string; value: number }[] = [];
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden';
    };
    const label = (element: Element) =>
      (element.textContent || element.getAttribute('aria-label') || element.tagName)
        .trim()
        .slice(0, 40);

    // Tap targets: buttons, tabs, links, and form controls (a checkbox counts by its label).
    for (const element of document.querySelectorAll(
      'button, a[href], [role="tab"], input, select, textarea',
    )) {
      if (!visible(element)) continue;
      const input = element as HTMLInputElement;
      const target =
        input.type === 'checkbox' || input.type === 'radio'
          ? (input.closest('label') ?? input)
          : element;
      const height = target.getBoundingClientRect().height;
      if (height < 44) findings.push({ what: 'target', text: label(target), value: height });
    }

    // Text size and contrast, for every element that holds text of its own.
    const channel = (value: number) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([r, g, b]: number[]) =>
      0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const parse = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const background = (element: Element | null): number[] | null => {
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        // A gradient or picture behind the text cannot be measured simply: skip it.
        if (style.backgroundImage !== 'none') return null;
        const [r, g, b, a = 1] = parse(style.backgroundColor);
        if (a >= 0.99) return [r, g, b];
        if (a > 0) return null;
      }
      return [13, 18, 35];
    };
    for (const element of document.querySelectorAll('body *')) {
      const ownText = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (!ownText || !visible(element)) continue;
      const style = getComputedStyle(element);
      const size = parseFloat(style.fontSize);
      if (size < 16) findings.push({ what: 'text size', text: label(element), value: size });
      if (style.opacity !== '1' || (element as HTMLButtonElement).disabled) continue;
      const behind = background(element);
      if (!behind) continue;
      const [r, g, b, a = 1] = parse(style.color);
      if (a < 0.99) continue;
      const [light, dark] = [luminance([r, g, b]), luminance(behind)].sort((x, y) => y - x);
      const ratio = (light + 0.05) / (dark + 0.05);
      if (ratio < 4.5) findings.push({ what: 'contrast', text: label(element), value: ratio });
    }
    return findings;
  });
}

test.use({ viewport: { width: 390, height: 844 } });

test('phone screens meet the text, target, and contrast targets', async ({ browser }) => {
  test.setTimeout(60_000);
  const tournament = await createTournamentViaApi();
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const alex = await checkInPhone(browser, tournament, uniqueName('Alex'));
  const bea = await checkInPhone(browser, tournament, uniqueName('Bea'));
  for (const device of [admin, alex, bea])
    await device.page.setViewportSize({ width: 390, height: 844 });

  const findings: Record<string, Finding[]> = {};
  findings['admin before start'] = await audit(admin.page);
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Practice round' });
  await add.getByLabel('Title').fill('Quiz');
  await add.getByLabel(/one per line/i).fill('Two plus two? | 4');
  await add.getByLabel('Seconds per question').fill('120');
  findings['admin events'] = await audit(admin.page);
  await add.getByRole('button', { name: 'Add event' }).click();
  await admin.page.getByRole('button', { name: 'Start Quiz' }).click();
  await expect(alex.page.getByLabel('Your answer')).toBeVisible();
  findings['admin event'] = await audit(admin.page);
  findings['player event'] = await audit(alex.page);
  for (const tab of ['Scores', 'Players', 'Settings']) {
    await admin.page.getByRole('tab', { name: tab }).click();
    findings[`admin ${tab}`] = await audit(admin.page);
  }

  const shelf = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await shelf.goto('/');
  await shelf.getByRole('button', { name: 'Libraries' }).click();
  const open = shelf.getByRole('form', { name: 'Open the libraries' });
  await open.getByLabel('PIN', { exact: true }).fill(stackEnvironment().organiserPin);
  await open.getByRole('button', { name: 'Open' }).click();
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Practice round \(\d+\)$/ })
    .click();
  findings.library = await audit(shelf);
  // The sort and filter choices, and the CSV file controls, on a phone (the Challenges
  // library always has its original challenges).
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Challenges \(\d+\)$/ })
    .click();
  await shelf.getByText('CSV file', { exact: true }).click();
  await expect(shelf.getByRole('group', { name: 'Sort and filter' })).toBeVisible();
  findings['library tools'] = await audit(shelf);

  const problems = Object.entries(findings).filter(([, found]) => found.length > 0);
  expect(problems, JSON.stringify(problems, null, 1)).toEqual([]);

  for (const device of [admin, alex, bea]) await device.context.close();
  await shelf.context().close();
});

test('Quiz Board screens meet the targets, and every state has words', async ({ browser }) => {
  test.setTimeout(90_000);
  const seeded = await seedQuizLibrary();
  const tournament = await createTournamentViaApi({ teamMode: 'fixed', teamNameMode: 'manual' });
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const names = [uniqueName('Alex'), uniqueName('Bea')];
  const [alex, bea] = await Promise.all(
    names.map((name) => checkInPhone(browser, tournament, name)),
  );
  for (const device of [admin, alex, bea])
    await device.page.setViewportSize({ width: 390, height: 844 });
  const display = await openDisplay(browser, tournament);
  await display.page.setViewportSize({ width: 1280, height: 720 });

  const findings: Record<string, Finding[]> = {};
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Quiz Board' });
  await add.getByLabel('Title').fill('Board');
  findings['add quiz event'] = await audit(admin.page);
  await add.getByRole('button', { name: 'Add event' }).click();
  const item = admin.page.getByRole('listitem', { name: 'Board' });
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Quiz Board setup' });
  const round = setup.getByRole('group', { name: 'Round 1' });
  for (const category of seeded.categories) {
    await round.getByLabel('Add a category').selectOption(category);
    await expect(round.getByText(category, { exact: true })).toBeVisible();
  }
  await round.getByLabel('Wager squares').selectOption('0');
  const finalOn = setup.getByRole('checkbox', { name: 'Play a final question' });
  await expect(finalOn).toBeEnabled();
  await finalOn.click();
  await expect(finalOn).not.toBeChecked();
  await setup.getByRole('checkbox', { name: 'Review the questions (optional)' }).check();
  await expect(setup).not.toContainText('needs');
  findings['quiz setup'] = await audit(admin.page);

  await item.getByRole('button', { name: 'Start Board' }).click();
  const form = admin.page.getByRole('form', { name: 'Form teams' });
  await form.getByLabel('Number of teams').fill('2');
  await form.getByLabel('Choose the teams myself').check();
  await form.getByRole('combobox', { name: names[0] }).selectOption({ label: 'Team 1' });
  await form.getByRole('combobox', { name: names[1] }).selectOption({ label: 'Team 2' });
  await form.getByRole('button', { name: 'Form teams' }).click();
  await admin.page
    .getByRole('region', { name: 'Draft teams' })
    .getByRole('button', { name: 'Confirm teams' })
    .click();
  await admin.page.getByRole('button', { name: 'End the vote now' }).click();
  await admin.page.getByRole('button', { name: 'Begin Board' }).click();

  const host = admin.page.getByRole('region', { name: 'Quiz Board host controls' });
  const buzz = (phone: typeof alex) => phone.page.locator('.quiz-buzz');
  await expect(buzz(alex)).toHaveAccessibleName(/^Buzz\./);
  findings['host check'] = await audit(admin.page);
  findings['phone check'] = await audit(alex.page);
  await buzz(alex).click();
  await expect(buzz(alex)).toContainText('Working');
  findings['display check'] = await audit(display.page);
  await host.getByRole('button', { name: 'Start round 1' }).click();
  const board = host.getByRole('table', { name: 'Board' });
  await board.getByRole('button', { name: `${seeded.categories[0]} 100`, exact: true }).click();
  findings['host preview'] = await audit(admin.page);
  await host.getByRole('button', { name: 'Show to room' }).click();
  await expect(buzz(alex)).toContainText('Wait');
  findings['phone wait'] = await audit(alex.page);
  await host.getByRole('button', { name: 'Open buzzers' }).click();
  await expect(buzz(bea)).toHaveAccessibleName(/^Buzz\./);
  findings['phone open'] = await audit(bea.page);
  await expect(buzz(alex)).toHaveAccessibleName(/^Buzz\./);
  await buzz(alex).click();
  await expect(buzz(alex)).toContainText('Your answer!');
  await expect(buzz(bea)).toHaveAccessibleName(/^Buzz\./);
  findings['host question'] = await audit(admin.page);
  findings['phone in'] = await audit(alex.page);
  findings['display question'] = await audit(display.page);
  await host.getByRole('button', { name: /^Wrong: / }).click();
  await expect(buzz(alex)).toContainText('Marked wrong');
  findings['phone wrong'] = await audit(alex.page);
  await host.getByRole('button', { name: 'Nobody got it' }).click();
  await host.getByRole('button', { name: 'Continue' }).click();

  // Played squares say how they ended in words, not only in colour.
  await expect(
    board.getByRole('button', { name: `${seeded.categories[0]} 100, played (Nobody)` }),
  ).toHaveText('Nobody');
  await expect(display.page.getByLabel(`${seeded.categories[0]} 100, played (Nobody)`)).toHaveText(
    'Nobody',
  );
  findings['host board'] = await audit(admin.page);
  findings['display board'] = await audit(display.page);
  findings['phone board'] = await audit(alex.page);
  const watcher = await openPlayer(browser, tournament);
  await watcher.page.setViewportSize({ width: 390, height: 844 });
  await expect(watcher.page.getByRole('table', { name: 'Board' })).toBeVisible();
  findings['spectator board'] = await audit(watcher.page);

  const problems = Object.entries(findings).filter(([, found]) => found.length > 0);
  expect(problems, JSON.stringify(problems, null, 1)).toEqual([]);
  for (const device of [admin, alex, bea, display, watcher]) await device.context.close();
});

test('Challenges screens meet the targets, and every state has words', async ({ browser }) => {
  test.setTimeout(120_000);
  const seeded = await seedChallenges();
  const tournament = await createTournamentViaApi({ teamMode: 'fixed', teamNameMode: 'random' });
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const names = [uniqueName('Ada'), uniqueName('Bo')];
  const [ada, bo] = await Promise.all(names.map((name) => checkInPhone(browser, tournament, name)));
  for (const device of [admin, ada, bo])
    await device.page.setViewportSize({ width: 390, height: 844 });
  const display = await openDisplay(browser, tournament);
  await display.page.setViewportSize({ width: 1280, height: 720 });

  const findings: Record<string, Finding[]> = {};
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Challenges' });
  await add.getByLabel('Title').fill('Feats');
  findings['add challenges event'] = await audit(admin.page);
  await add.getByRole('button', { name: 'Add event' }).click();
  const item = admin.page.getByRole('listitem', { name: 'Feats' });
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Challenges setup' });
  await leaveOutAllBut(setup, seeded.tag);
  findings['challenges setup'] = await audit(admin.page);

  await item.getByRole('button', { name: 'Start Feats' }).click();
  const form = admin.page.getByRole('form', { name: 'Form teams' });
  await form.getByLabel('Number of teams').fill('2');
  await form.getByLabel('Choose the teams myself').check();
  await form.getByRole('combobox', { name: names[0] }).selectOption({ label: 'Team 1' });
  await form.getByRole('combobox', { name: names[1] }).selectOption({ label: 'Team 2' });
  await form.getByRole('button', { name: 'Form teams' }).click();
  await admin.page
    .getByRole('region', { name: 'Draft teams' })
    .getByRole('button', { name: 'Confirm teams' })
    .click();
  await admin.page.getByRole('button', { name: 'Begin Feats' }).click();

  const next = (phone: typeof ada) => phone.page.locator('.ch-next');
  await expect(next(ada)).toHaveText('Read your challenge. Play opens soon.');
  findings['phone before play'] = await audit(ada.page);
  findings['host before play'] = await audit(admin.page);
  findings['display before play'] = await audit(display.page);
  await admin.page.getByRole('button', { name: 'Open play' }).click();
  await ada.page.getByRole('button', { name: 'Start', exact: true }).click();
  const own = ada.page.getByRole('article', { name: new RegExp(`^${names[0]}: `) });
  // A state is a word and a symbol beside its colour.
  await expect(own.locator('.ch-badge')).toHaveText(/Running/);
  findings['phone running'] = await audit(ada.page);
  findings['other phone, a clock running'] = await audit(bo.page);
  await expect(display.page.getByRole('timer').first()).toBeVisible();
  findings['display running'] = await audit(display.page);
  findings['host running'] = await audit(admin.page);
  await ada.page.getByRole('button', { name: 'Done' }).click();
  await ada.page.getByRole('button', { name: '✓ I passed' }).click();
  await expect(own.locator('.ch-badge')).toHaveText(/Passed/);
  await bo.page.getByRole('button', { name: 'Start', exact: true }).click();
  await bo.page.getByRole('button', { name: 'Done' }).click();
  await bo.page.getByRole('button', { name: '✗ I failed' }).click();
  await expect(
    bo.page.getByRole('article', { name: new RegExp(`^${names[1]}: `) }).locator('.ch-badge'),
  ).toHaveText(/Failed/);
  findings['phone results in'] = await audit(ada.page);
  findings['host results in'] = await audit(admin.page);
  findings['display results in'] = await audit(display.page);
  const watcher = await openPlayer(browser, tournament);
  await watcher.page.setViewportSize({ width: 390, height: 844 });
  await expect(watcher.page.locator('.ch-badge').first()).toBeVisible();
  findings['spectator'] = await audit(watcher.page);
  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await expect(admin.page.getByRole('button', { name: 'Finish event' })).toHaveCount(0);
  findings['display results'] = await audit(display.page);

  const problems = Object.entries(findings).filter(([, found]) => found.length > 0);
  expect(problems, JSON.stringify(problems, null, 1)).toEqual([]);
  await seeded.archive();
  for (const device of [admin, ada, bo, display, watcher]) await device.context.close();
});
