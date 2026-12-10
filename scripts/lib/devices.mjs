// Browser devices on a running game night, driven by Playwright: the admin's device, a
// player's phone, and the shared display. Shared by the end-to-end harness
// (tests/e2e/harness.ts) and the Quiz Board demo. `contextOptions` are Playwright's
// browser context options (for example a phone-sized viewport). Pages open relative
// addresses, so the context needs a `baseURL`, as Playwright tests set one.
import { randomBytes } from 'node:crypto';

async function openWithStorage(browser, storage, contextOptions = {}) {
  const context = await browser.newContext(contextOptions);
  await context.addInitScript((values) => {
    for (const [key, value] of Object.entries(values)) globalThis.localStorage.setItem(key, value);
  }, storage);
  const page = await context.newPage();
  return { context, page };
}

/** Enters a join code on the start screen. */
export async function joinByCode(page, code) {
  await page.goto('/');
  await page.getByLabel(/6-digit join code/i).fill(code);
  await page.getByRole('button', { name: /^join$/i }).click();
}

/** A device holding admin control of the tournament (as if it created it or entered the PIN). */
export async function openAdmin(browser, tournament, contextOptions) {
  const device = await openWithStorage(
    browser,
    { [`agn.admin.${tournament.code}`]: tournament.adminToken },
    contextOptions,
  );
  await joinByCode(device.page, tournament.code);
  return device;
}

/**
 * A phone that enters the join code. Without `playerToken` it lands on the check-in screen
 * as a viewer; `playerToken` seeds an existing check-in for this tournament.
 */
export async function openPlayer(browser, tournament, playerToken, contextOptions) {
  const device = await openWithStorage(
    browser,
    playerToken ? { [`agn.player.${tournament.code}`]: playerToken } : {},
    contextOptions,
  );
  await joinByCode(device.page, tournament.code);
  return device;
}

/** The shared display: `?display=1`, read-only and sending no credentials. */
export async function openDisplay(browser, tournament, contextOptions) {
  const device = await openWithStorage(browser, {}, contextOptions);
  await device.page.goto(`/?code=${tournament.code}&display=1`);
  return device;
}

/** A phone that scans the join code and checks in under a new name. */
export async function checkInPhone(browser, tournament, name, contextOptions = {}) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await page.goto(`/?code=${tournament.code}`);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: `I'm new: check in as “${name}”` }).click();
  await page.getByRole('heading', { name: `You are playing as ${name}` }).waitFor();
  return { context, page };
}

/** A name unlikely to collide with other players'. */
export function uniqueName(label) {
  return `${label} ${randomBytes(3).toString('hex')}`;
}
