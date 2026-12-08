// Checks the phone screens against the accessibility targets: text at least 16 px, tap
// targets at least 44 px tall, and text contrast of at least 4.5:1 against the background
// behind it. Run on the admin's, a player's, and the library's screens with an event
// running, on a phone-sized window.
import { expect, test, type Page } from '@playwright/test';
import {
  checkInPhone,
  createTournamentViaApi,
  openAdmin,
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

  const problems = Object.entries(findings).filter(([, found]) => found.length > 0);
  expect(problems, JSON.stringify(problems, null, 1)).toEqual([]);

  for (const device of [admin, alex, bea]) await device.context.close();
  await shelf.context().close();
});
