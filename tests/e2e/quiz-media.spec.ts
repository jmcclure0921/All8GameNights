// Quiz Board media on the real stack: a picture and a sound made in the test are attached
// through the library form, then played in a game. The host's preview loads nothing until
// tapped; the display shows the picture and the answer's picture, and its sound follows the
// host's play and pause; the host's device and the phones never play it.
import { deflateSync } from 'node:zlib';
import { expect, type Locator } from '@playwright/test';
import { test } from './fixtures';
import {
  checkInPhone,
  createTournamentViaApi,
  openAdmin,
  openDisplay,
  seedQuizLibrary,
  stackEnvironment,
  uniqueName,
} from './harness';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A small striped PNG in the given colour. */
function png(red: number, green: number, blue: number): Buffer {
  const size = 32;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Array.from({ length: size }, (_, y) =>
    Buffer.from([
      0,
      ...Array.from({ length: size }, (_, x) =>
        (x + y) % 8 < 4 ? [red, green, blue] : [255, 255, 255],
      ).flat(),
    ]),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A few seconds of a quiet tone as 16-bit mono WAV. */
function wav(seconds: number, pitch: number, mark: number): Buffer {
  const rate = 8000;
  const samples = rate * seconds;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * pitch * i) / rate) * 3000), i * 2);
  }
  // The first samples carry the run's mark, so no two runs make the same file.
  data.writeUInt32LE(mark, 0);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Whether every picture the locator finds has loaded. */
async function loaded(images: Locator): Promise<boolean> {
  return images.evaluateAll((elements) =>
    elements.every((element) => {
      const image = element as unknown as { complete: boolean; naturalWidth: number };
      return image.complete && image.naturalWidth > 0;
    }),
  );
}

test('pictures and sounds attach in the library and play on the shared screen only', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const seeded = await seedQuizLibrary();
  const tag = uniqueName('Sounds').split(' ')[1];
  const media = `Sounds ${tag}`;
  // A file already used by another question is refused, so each run's files differ.
  const seed = Number.parseInt(tag, 16);

  // The organiser adds a category whose first two questions carry a picture and a sound.
  const organiser = await browser.newContext();
  const shelf = await organiser.newPage();
  await shelf.goto('/');
  await shelf.getByRole('button', { name: 'Libraries' }).click();
  const open = shelf.getByRole('form', { name: 'Open the libraries' });
  await open.getByLabel('PIN', { exact: true }).fill(stackEnvironment().organiserPin);
  await open.getByRole('button', { name: 'Open' }).click();
  await shelf
    .getByRole('group', { name: 'Event types' })
    .getByRole('button', { name: /^Quiz Board \(\d+\)$/ })
    .click();
  const library = shelf.getByRole('region', { name: 'Quiz Board library' });
  const form = library.getByRole('form', { name: 'New question' });
  for (let level = 1; level <= 5; level += 1) {
    await library.getByRole('button', { name: 'Add an item' }).click();
    await form.getByLabel('Category', { exact: true }).fill(media);
    await expect(form.getByRole('combobox', { name: /^Difficulty/ })).toHaveValue(String(level));
    await form
      .getByRole('textbox', { name: 'Question', exact: true })
      .fill(`Sample ${media} question at difficulty ${level}`);
    await form.getByLabel('Answer', { exact: true }).fill(`Reply ${tag} ${level}`);
    if (level === 1) {
      await form.getByLabel('Picture, sound, or video for the question (optional)').setInputFiles({
        name: 'stripes.png',
        mimeType: 'image/png',
        buffer: png(seed >> 16, (seed >> 8) & 255, seed & 255),
      });
      await expect(form.getByText('A picture is attached.')).toBeVisible();
      await form.getByLabel('Picture for the answer (optional)').setInputFiles({
        name: 'answer.png',
        mimeType: 'image/png',
        buffer: png(seed & 255, seed >> 16, (seed >> 8) & 255),
      });
      await expect(form.getByText('The answer has a picture.')).toBeVisible();
    }
    if (level === 2) {
      await form.getByLabel('Picture, sound, or video for the question (optional)').setInputFiles({
        name: 'tone.wav',
        mimeType: 'audio/wav',
        buffer: wav(6, 300 + (seed % 400), seed),
      });
      await expect(form.getByText('A sound is attached.')).toBeVisible();
    }
    await form.getByRole('button', { name: 'Save question' }).click();
    await expect(form).toHaveCount(0);
  }

  // A game with that category on the board.
  const tournament = await createTournamentViaApi({ teamMode: 'fixed', teamNameMode: 'manual' });
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const display = await openDisplay(browser, tournament);
  const screen = display.page;
  await screen.mouse.click(20, 20);
  const names = [uniqueName('Alex'), uniqueName('Bea')];
  const [alex] = await Promise.all(names.map((name) => checkInPhone(browser, tournament, name)));
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Quiz Board' });
  await add.getByLabel('Title').fill('Media night');
  await add.getByRole('button', { name: 'Add event' }).click();
  const item = admin.page.getByRole('listitem', { name: 'Media night' });
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Quiz Board setup' });
  const round = setup.getByRole('group', { name: 'Round 1' });
  for (const category of [seeded.categories[0], seeded.categories[1], media]) {
    await round.getByLabel('Add a category').selectOption(category);
    await expect(round.getByText(category, { exact: true })).toBeVisible();
  }
  await round.getByLabel('Wager squares').selectOption('0');
  const finalOn = setup.getByRole('checkbox', { name: 'Play a final question' });
  await expect(finalOn).toBeEnabled();
  await finalOn.click();
  await expect(finalOn).not.toBeChecked();
  await expect(setup).not.toContainText('needs');
  await item.getByRole('button', { name: 'Start Media night' }).click();
  const teams = admin.page.getByRole('form', { name: 'Form teams' });
  await teams.getByLabel('Number of teams').fill('2');
  await teams.getByLabel('Choose the teams myself').check();
  await teams.getByRole('combobox', { name: names[0] }).selectOption({ label: 'Team 1' });
  await teams.getByRole('combobox', { name: names[1] }).selectOption({ label: 'Team 2' });
  await teams.getByRole('button', { name: 'Form teams' }).click();
  await admin.page
    .getByRole('region', { name: 'Draft teams' })
    .getByRole('button', { name: 'Confirm teams' })
    .click();
  await admin.page.getByRole('button', { name: 'End the vote now' }).click();
  await admin.page.getByRole('button', { name: 'Begin Media night' }).click();
  const host = admin.page.getByRole('region', { name: 'Quiz Board host controls' });
  await host.getByRole('button', { name: 'Start round 1' }).click();
  const board = host.getByRole('table', { name: 'Board' });
  const picture = (scope: Locator) => scope.getByRole('img', { name: 'Picture for this question' });

  // The picture: nothing loads in the host's preview until tapped; the room sees it on show.
  await board.getByRole('button', { name: `${media} 100`, exact: true }).click();
  const preview = host.getByLabel('Preview');
  await expect(preview.getByRole('button', { name: 'View the picture' })).toBeVisible();
  await expect(picture(admin.page.locator('body'))).toHaveCount(0);
  await preview.getByRole('button', { name: 'View the picture' }).click();
  await expect(picture(preview)).toBeVisible();
  await expect(picture(screen.locator('body'))).toHaveCount(0);
  await host.getByRole('button', { name: 'Show to room' }).click();
  const shown = picture(screen.locator('body'));
  await expect(shown).toHaveCount(1);
  await expect.poll(() => loaded(shown)).toBe(true);
  await expect(picture(alex.page.locator('body'))).toHaveCount(1);
  await host.getByRole('button', { name: 'Nobody got it' }).click();
  // The answer's picture joins it at the reveal.
  await expect(shown).toHaveCount(2);
  await expect.poll(() => loaded(shown)).toBe(true);
  await host.getByRole('button', { name: 'Continue' }).click();

  // The sound: loaded on the display only, following the host's play and pause.
  await board.getByRole('button', { name: `${media} 200`, exact: true }).click();
  await expect(
    host.getByLabel('Preview').getByRole('button', { name: 'Preview the audio here' }),
  ).toBeVisible();
  await expect(admin.page.locator('audio')).toHaveCount(0);
  await host.getByRole('button', { name: 'Show to room' }).click();
  const sound = screen.locator('audio[aria-label="Sound for this question"]');
  await expect(sound).toHaveCount(1);
  await expect
    .poll(() => sound.evaluate((element) => (element as HTMLAudioElement).readyState))
    .toBeGreaterThanOrEqual(1);
  await expect
    .poll(() => sound.evaluate((element) => (element as HTMLAudioElement).duration))
    .toBeGreaterThan(5);
  await expect(admin.page.locator('audio')).toHaveCount(0);
  await expect(host.getByText('Listen to the shared screen for the sound.')).toBeVisible();
  await expect(alex.page.getByText('Listen to the shared screen for the sound.')).toBeVisible();
  await expect(alex.page.locator('audio')).toHaveCount(0);
  expect(await sound.evaluate((element) => (element as HTMLAudioElement).paused)).toBe(true);

  await host.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(screen.getByText('Playing the sound…')).toBeVisible();
  await expect
    .poll(() => sound.evaluate((element) => (element as HTMLAudioElement).paused))
    .toBe(false);
  await expect
    .poll(() => sound.evaluate((element) => (element as HTMLAudioElement).currentTime))
    .toBeGreaterThan(0.3);
  await expect(admin.page.locator('audio')).toHaveCount(0);
  await host.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(screen.getByText('Sound ready')).toBeVisible();
  await expect
    .poll(() => sound.evaluate((element) => (element as HTMLAudioElement).paused))
    .toBe(true);
  const pausedAt = await sound.evaluate((element) => (element as HTMLAudioElement).currentTime);
  expect(pausedAt).toBeGreaterThan(0.3);
  expect(pausedAt).toBeLessThan(6);

  // "Play on my device" brings the sound to the host's own screen.
  await host.getByRole('checkbox', { name: 'Play on my device' }).check();
  await expect(admin.page.locator('audio[aria-label="Sound for this question"]')).toHaveCount(1);

  await admin.page.getByRole('button', { name: 'Cancel event' }).click();
  for (const context of [organiser, admin.context, display.context, alex.context])
    await context.close();
});
