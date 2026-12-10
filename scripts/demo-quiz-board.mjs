// npm run demo:quiz: plays a short Quiz Board game on the running local app, in three
// browser windows side by side: the host, the shared display (the TV), and one player's
// phone. Two more players, who make up the second team, play in hidden browser tabs.
//
// Start the app first with `npm run start:local` and leave it running. The demo loads the
// questions in data/quiz-board/starter-questions.txt into the Quiz Board library (lines
// already there are skipped), creates a tournament with the organiser PIN, and plays one
// round: a buzzer check, three squares (one ruled wrong, then right), the wager square,
// the final question, and the winner. Plain Node, so it runs the same in PowerShell.
//
// Options (after `npm run demo:quiz --`):
//   --delay=MS    pause between steps, in milliseconds (default 1200)
//   --headless    run without windows (used when no display is available)
//   --close       close the windows at the end instead of waiting for Enter
//   --cleanup     delete the demo tournament (and its players) at the end, which also
//                 makes its questions unused again
//   --url=URL     where the app is served (default http://localhost:5173)
import { chromium, expect as baseExpect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { checkInPhone, openAdmin, openDisplay, uniqueName } from './lib/devices.mjs';
import {
  api,
  checkStackRunning,
  createTournamentViaApi,
  libraryToken,
} from './lib/local-stack.mjs';

const QUESTIONS_FILE = path.join('data', 'quiz-board', 'starter-questions.txt');
const TITLE = 'Quiz Board demo';
const ADMIN_PIN = '2580';
const expect = baseExpect.configure({ timeout: 20_000 });

// ---- Options -------------------------------------------------------------------------

function readOptions(argv) {
  const options = {
    delay: 1200,
    headless: false,
    close: false,
    cleanup: false,
    url: 'http://localhost:5173',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const [name, inline] = argv[index].split(/=(.*)/s);
    const value = () => inline ?? argv[++index];
    if (name === '--delay') options.delay = Number(value());
    else if (name === '--url') options.url = value();
    else if (name === '--headless') options.headless = true;
    else if (name === '--close') options.close = true;
    else if (name === '--cleanup') options.cleanup = true;
    else if (name === '--help' || name === '-h') options.help = true;
    else throw new Error(`Unknown option ${argv[index]}. Try --help.`);
  }
  if (!Number.isFinite(options.delay) || options.delay < 0) {
    throw new Error('--delay takes a number of milliseconds, such as --delay=800.');
  }
  options.url = options.url.replace(/\/+$/, '');
  return options;
}

const HELP = `Plays a short Quiz Board game on the running local app.

  npm run demo:quiz
  npm run demo:quiz -- --delay=600 --cleanup

Options:
  --delay=MS    pause between steps in milliseconds (default 1200)
  --headless    no windows
  --close       close the windows at the end instead of waiting for Enter
  --cleanup     delete the demo tournament and its players at the end
  --url=URL     where the app is served (default http://localhost:5173)
`;

// ---- Small helpers -------------------------------------------------------------------

let options;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Says what happens next, then waits a moment so it can be watched. */
let currentStep = 'Getting ready';
async function step(text) {
  currentStep = text;
  console.log(`  - ${text}`);
  await sleep(options.delay);
}

function fail(message) {
  console.error(`\nDemo not started: ${message}\n`);
  process.exit(1);
}

/** True when a window can be shown: always on Windows and macOS; on Linux, with a display. */
function displayAvailable() {
  if (process.platform !== 'linux') return true;
  return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

/**
 * Starts a browser: installed Chrome, then Edge (always there on Windows), then Playwright's
 * own Chromium. Resolves with the browser and how it was started, for the next windows.
 */
async function launch(headless, args = [], preferred) {
  const choices = preferred
    ? [preferred]
    : [{ channel: 'chrome' }, { channel: 'msedge' }, { label: 'Chromium' }];
  let lastError;
  for (const choice of choices) {
    try {
      const browser = await chromium.launch({
        ...(choice.channel ? { channel: choice.channel } : {}),
        headless,
        args,
      });
      return { browser, choice };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

// ---- The library ---------------------------------------------------------------------

/** Loads the starter questions through the library's import; lines already there are refused. */
async function importStarterQuestions(token) {
  const lines = readFileSync(QUESTIONS_FILE, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trim().startsWith('#'));
  const tally = { new: 0, already: 0 };
  const problems = [];
  for (let start = 0; start < lines.length; start += 500) {
    const chunk = lines.slice(start, start + 500);
    const imported = await api('library/quiz-board/import', {
      libraryToken: token,
      body: { lines: chunk, dryRun: false },
    });
    if (imported.status !== 200) {
      throw new Error(
        `The question import was refused: ${imported.body?.error?.message ?? imported.status}`,
      );
    }
    imported.body.results.forEach((result, index) => {
      if (result.status === 'new') tally.new += 1;
      // Lines already in the library are expected on a second run.
      else if (/already in the library/i.test(result.reason ?? '')) tally.already += 1;
      else problems.push(`${chunk[index]}\n      ${result.reason}`);
    });
  }
  console.log(
    `Questions from ${QUESTIONS_FILE}: ${tally.new} added, ${tally.already} already in the library, ${problems.length} refused.`,
  );
  for (const problem of problems) console.log(`    ${problem}`);
  return new Set(lines.map((line) => line.split('|')[0].trim()));
}

/** The Quiz Board library's questions, as the library page lists them. */
async function libraryItems(token) {
  const listed = await api('library/quiz-board/items', { libraryToken: token });
  if (listed.status !== 200) throw new Error(`Could not read the Quiz Board library.`);
  return listed.body.items.filter((entry) => !entry.used && !entry.archived);
}

// ---- Cleanup -------------------------------------------------------------------------

/** Deletes the demo tournament, then the profiles its players made. */
async function cleanUp(tournament) {
  const known = await api(`game-nights/${tournament.code}`, { adminToken: tournament.adminToken });
  const profileIds = (known.body?.gameNight?.participants ?? [])
    .map((participant) => participant.profileId)
    .filter(Boolean);
  const deleted = await api(`game-nights/${tournament.code}/delete`, {
    adminToken: tournament.adminToken,
    body: { adminPin: tournament.adminPin },
  });
  if (deleted.status >= 300) {
    console.log(`Could not delete the demo tournament (${deleted.status}).`);
    return;
  }
  if (profileIds.length > 0) {
    // Deleting a profile takes the admin of some tournament; a throwaway one does.
    const sweeper = await createTournamentViaApi({ adminPin: ADMIN_PIN });
    for (const profileId of profileIds) {
      await api(`profiles/${profileId}/delete`, {
        adminToken: sweeper.adminToken,
        body: { code: sweeper.code },
      });
    }
    await api(`game-nights/${sweeper.code}/delete`, {
      adminToken: sweeper.adminToken,
      body: { adminPin: sweeper.adminPin },
    });
  }
  console.log('Deleted the demo tournament and its players; its questions are unused again.');
}

// ---- The game ------------------------------------------------------------------------

async function play({ host, tv, phone, others, starterCategories, unused }) {
  const admin = host.page;
  const screen = tv.page;
  const [bea, cy] = others;
  const alex = phone;
  const names = [alex.name, bea.name, cy.name];

  // The organiser opens the evening and adds a Quiz Board event.
  await step('The host starts the game night and adds a Quiz Board event');
  await admin.getByRole('button', { name: /start game night/i }).click();
  const add = admin.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Quiz Board' });
  await add.getByLabel('Title').fill(TITLE);
  await add.getByRole('button', { name: 'Add event' }).click();
  const item = admin.getByRole('listitem', { name: TITLE });
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Quiz Board setup' });
  const round = setup.getByRole('group', { name: 'Round 1' });

  // Three categories that can still fill a column, the starter ones first.
  const picker = round.getByLabel('Add a category');
  await expect(picker).toBeEnabled();
  const playable = await picker
    .locator('option:not([disabled])')
    .evaluateAll((choices) => choices.map((choice) => choice.value).filter(Boolean));
  const categories = [
    ...playable.filter((name) => starterCategories.has(name)),
    ...playable.filter((name) => !starterCategories.has(name)),
  ].slice(0, 3);
  if (categories.length < 3) {
    throw new Error(
      'The Quiz Board library has fewer than three categories with an unused question at every level. Run the demo with --cleanup, delete old demo tournaments, or add questions.',
    );
  }
  await step(`The host picks three categories: ${categories.join(', ')}`);
  for (const category of categories) {
    await picker.selectOption(category);
    await expect(round.getByText(category, { exact: true })).toBeVisible();
    await expect(picker).toBeEnabled();
  }

  await step('The host places the wager square and chooses the final question');
  await setup.getByRole('checkbox', { name: 'Review the questions (optional)' }).check();
  const wagerSquare = setup
    .getByRole('list', { name: `${categories[2]} questions` })
    .getByRole('listitem')
    .nth(4);
  await wagerSquare.getByRole('button', { name: 'Make wager square' }).click();
  await expect(wagerSquare).toContainText('(wager square)');
  const finals = unused.filter((entry) => entry.data.level === 'final');
  const final =
    finals.find((entry) => starterCategories.has(entry.data.category)) ?? finals[0] ?? null;
  if (!final) {
    throw new Error(
      'The Quiz Board library has no unused final question. Run the demo with --cleanup or add one.',
    );
  }
  await setup.getByLabel('Choose one').selectOption(final.id);
  await expect(setup).toContainText(`Chosen: ${final.data.question}`);
  await expect(item).not.toContainText('needs');

  // Teams: Alex and Cy against Bea; each team votes on its name.
  await step('The host starts the event and forms two teams');
  await item.getByRole('button', { name: `Start ${TITLE}` }).click();
  const form = admin.getByRole('form', { name: 'Form teams' });
  await form.getByLabel('Number of teams').fill('2');
  await form.getByLabel('Choose the teams myself').check();
  await form.getByRole('combobox', { name: names[0] }).selectOption({ label: 'Team 1' });
  await form.getByRole('combobox', { name: names[1] }).selectOption({ label: 'Team 2' });
  await form.getByRole('combobox', { name: names[2] }).selectOption({ label: 'Team 1' });
  await form.getByRole('button', { name: 'Form teams' }).click();
  await admin
    .getByRole('region', { name: 'Draft teams' })
    .getByRole('button', { name: 'Confirm teams' })
    .click();

  await step('The teams name themselves on their phones: Owls and Foxes');
  for (const [player, teamName] of [
    [alex, 'Owls'],
    [bea, 'Foxes'],
  ]) {
    const vote = player.page.getByRole('region', { name: 'Name your team' });
    await vote.getByLabel('Suggest a name').fill(teamName);
    await vote.getByRole('button', { name: 'Suggest' }).click();
    await vote.getByRole('button', { name: `Rank ${teamName}` }).click();
    await vote.getByRole('button', { name: 'Lock in' }).click();
    await expect(vote.getByText('You have locked in your ranking.')).toBeVisible();
    await sleep(options.delay / 2);
  }
  const cyVote = cy.page.getByRole('region', { name: 'Name your team' });
  await cyVote.getByRole('button', { name: 'Rank Owls' }).click();
  await cyVote.getByRole('button', { name: 'Lock in' }).click();
  await expect(cy.page.getByRole('region', { name: 'The teams' })).toContainText('Foxes');
  await step('The host begins play');
  await admin.getByRole('button', { name: `Begin ${TITLE}` }).click();

  const hostControls = admin.getByRole('region', { name: 'Quiz Board host controls' });
  const buzzOf = (player) => player.page.locator('.quiz-buzz');
  /** Waits until the player's phone shows the buzzers open, then buzzes. */
  const buzz = async (player) => {
    await expect(buzzOf(player)).toHaveAccessibleName(/^Buzz\./);
    await buzzOf(player).click();
  };

  await step('Buzzer check: one phone from each team presses its buzzer');
  await expect(hostControls.getByRole('region', { name: 'Buzzer check' })).toBeVisible();
  await buzzOf(alex).click();
  await sleep(options.delay / 2);
  await buzzOf(bea).click();
  await expect(
    screen.getByRole('list', { name: 'Teams checked' }).getByText('phones work ✓'),
  ).toHaveCount(2);
  await step('The host starts round 1');
  await hostControls.getByRole('button', { name: 'Start round 1' }).click();
  const board = hostControls.getByRole('table', { name: 'Board' });
  const square = (category, value) =>
    board.getByRole('button', { name: `${category} ${value}`, exact: true });

  // Square one: the Owls buzz in and are right.
  await step(`The host opens ${categories[0]} for 200 and shows it to the room`);
  await square(categories[0], 200).click();
  await hostControls.getByRole('button', { name: 'Show to room' }).click();
  await step('The host opens the buzzers; the Owls buzz first');
  await hostControls.getByRole('button', { name: 'Open buzzers' }).click();
  await buzz(alex);
  await expect(buzzOf(alex)).toContainText('Your answer!');
  await step('Right: Owls');
  await hostControls.getByRole('button', { name: /^Right: Owls/ }).click();
  await step('Continue: the Owls pick next');
  await hostControls.getByRole('button', { name: 'Continue' }).click();

  // Square two: the Foxes buzz first and are wrong; the Owls then get it right.
  await step(`The Owls pick ${categories[1]} for 100`);
  await square(categories[1], 100).click();
  await hostControls.getByRole('button', { name: 'Show to room' }).click();
  await hostControls.getByRole('button', { name: 'Open buzzers' }).click();
  await step('The Foxes buzz first, then the Owls');
  await buzz(bea);
  await expect(buzzOf(bea)).toContainText('Your answer!');
  await buzz(alex);
  await expect(buzzOf(alex)).toContainText('In: 2nd');
  await step('Wrong: Foxes (a score never drops below zero)');
  await hostControls.getByRole('button', { name: /^Wrong: Foxes/ }).click();
  await expect(buzzOf(alex)).toContainText('Your answer!');
  await step('Right: Owls');
  await hostControls.getByRole('button', { name: /^Right: Owls/ }).click();
  await hostControls.getByRole('button', { name: 'Continue' }).click();

  // Square three: the Foxes get one back.
  await step(`The Owls pick ${categories[2]} for 300`);
  await square(categories[2], 300).click();
  await hostControls.getByRole('button', { name: 'Show to room' }).click();
  await hostControls.getByRole('button', { name: 'Open buzzers' }).click();
  await step('The Foxes buzz first and are right');
  await buzz(bea);
  await expect(buzzOf(bea)).toContainText('Your answer!');
  await hostControls.getByRole('button', { name: /^Right: Foxes/ }).click();
  await hostControls.getByRole('button', { name: 'Continue' }).click();

  // The wager square: the Foxes stake the minimum and answer alone.
  await step(`The Foxes pick ${categories[2]} for 500: the wager square`);
  await board
    .getByRole('button', { name: `${categories[2]} 500, wager square`, exact: true })
    .click();
  await hostControls.getByRole('button', { name: 'Show to room' }).click();
  await expect(screen.getByRole('heading', { name: 'Foxes wagers' })).toBeVisible();
  await step('The Foxes wager the minimum, 100');
  await hostControls.getByRole('button', { name: 'Confirm team' }).click();
  await hostControls.getByRole('button', { name: 'Minimum: 100' }).click();
  await step('The host shows the question; the Foxes are right');
  await hostControls.getByRole('button', { name: 'Show the question' }).click();
  await sleep(options.delay);
  await hostControls.getByRole('button', { name: 'Right +100' }).click();
  await hostControls.getByRole('button', { name: 'Continue' }).click();
  const scores = screen.getByRole('list', { name: 'Scores' });
  await expect(scores).toContainText('400');

  // The final question: wagers and answers on phones, then the reveal.
  await step('The host starts the final question and shows its category');
  await hostControls.getByRole('button', { name: 'Start the final question' }).click();
  await hostControls.getByRole('button', { name: 'Show the category' }).click();
  const wagerOf = (player) => player.page.getByRole('region', { name: 'Your team’s wager' });
  await step('Each team wagers on a phone and locks it in');
  for (const [player, amount] of [
    [alex, '100'],
    [bea, '200'],
  ]) {
    await wagerOf(player)
      .getByLabel(/^Wager/)
      .fill(amount);
    await wagerOf(player).getByRole('button', { name: 'Save' }).click();
    await wagerOf(player).getByRole('button', { name: 'Lock in' }).click();
    await expect(wagerOf(player)).toContainText('locked in');
    await sleep(options.delay / 2);
  }
  await step('The host closes the wagers and shows the final question');
  await hostControls.getByRole('button', { name: 'Close wagers and show the question' }).click();
  await expect(screen.getByText(final.data.question)).toBeVisible();
  const answerOf = (player) => player.page.getByRole('region', { name: 'Your team’s answer' });
  await step('Each team answers on a phone and locks it in');
  for (const [player, answer] of [
    [alex, 'A wild guess'],
    [bea, final.data.answer],
  ]) {
    await answerOf(player).getByLabel('Answer').fill(answer);
    await answerOf(player).getByRole('button', { name: 'Save' }).click();
    await answerOf(player).getByRole('button', { name: 'Lock in' }).click();
    await sleep(options.delay / 2);
  }
  await step('The host closes the answers and starts the reveal, lowest score first');
  await hostControls.getByRole('button', { name: 'Close answers and start the reveal' }).click();
  await step('The Owls answered wrong');
  await hostControls.getByRole('button', { name: 'Owls wrong' }).click();
  await step('The Owls’ wager is revealed');
  await hostControls.getByRole('button', { name: 'Next: reveal the wager' }).click();
  await hostControls.getByRole('button', { name: 'Next team' }).click();
  await step('The Foxes answered right');
  await hostControls.getByRole('button', { name: 'Foxes right' }).click();
  await step('The Foxes’ wager is revealed');
  await hostControls.getByRole('button', { name: 'Next: reveal the wager' }).click();
  await hostControls.getByRole('button', { name: 'Finish the reveal' }).click();
  await expect(screen.getByRole('heading', { name: 'Foxes wins!' })).toBeVisible();
  await step('The Foxes win! The host finishes the event');
  await admin.getByRole('button', { name: 'Finish event' }).click();
  await expect(admin.getByRole('button', { name: 'Finish event' })).toHaveCount(0);
}

// ---- Main ----------------------------------------------------------------------------

async function main() {
  try {
    options = readOptions(process.argv.slice(2));
  } catch (error) {
    fail(error.message);
  }
  if (options.help) {
    console.log(HELP);
    return;
  }
  let headless = options.headless;
  if (!headless && !displayAvailable()) {
    console.log('No display found, so the demo runs headless (without windows).');
    headless = true;
  }

  // The stack, the app, and the library.
  try {
    await checkStackRunning();
  } catch (error) {
    fail(error.message);
  }
  const served = await fetch(options.url, { signal: AbortSignal.timeout(10_000) }).catch(
    () => null,
  );
  if (!served?.ok) {
    fail(
      `the app does not answer at ${options.url}. Start it with "npm run start:local" in another terminal, or pass --url=<address> if it is served elsewhere.`,
    );
  }
  let token;
  try {
    token = await libraryToken();
  } catch {
    fail(
      'the organiser PIN was refused. Set ORGANISER_PIN in this terminal, or in supabase/functions/.env, to the PIN the app was started with (the default is 1234).',
    );
  }
  const starterCategories = await importStarterQuestions(token);
  const unused = await libraryItems(token);

  // Three windows side by side: host, TV, and phone; the other two players are hidden.
  const layout = {
    host: { x: 0, y: 0, width: 620, height: 900 },
    tv: { x: 620, y: 0, width: 880, height: 600 },
    phone: { x: 1500, y: 0, width: 420, height: 940 },
  };
  const windowArgs = ({ x, y, width, height }) => [
    `--window-position=${x},${y}`,
    `--window-size=${width},${height}`,
  ];
  const browsers = [];
  let first;
  try {
    first = await launch(headless, windowArgs(layout.host));
  } catch (error) {
    if (headless) {
      fail(
        `no browser could be started (${error.message.split('\n')[0]}). Install Google Chrome, or run "npx playwright install chromium".`,
      );
    }
    console.log('Windows could not be opened here, so the demo runs headless.');
    headless = true;
    try {
      first = await launch(true, []);
    } catch (again) {
      fail(
        `no browser could be started (${again.message.split('\n')[0]}). Install Google Chrome, or run "npx playwright install chromium".`,
      );
    }
  }
  browsers.push(first.browser);
  const more = async (args, hidden = headless) =>
    (await launch(hidden, args, first.choice)).browser;
  const tvBrowser = await more(windowArgs(layout.tv));
  const phoneBrowser = await more(windowArgs(layout.phone));
  const hiddenBrowser = await more([], true);
  browsers.push(tvBrowser, phoneBrowser, hiddenBrowser);
  const closeAll = () => Promise.all(browsers.map((browser) => browser.close().catch(() => {})));

  const tournament = await createTournamentViaApi({
    teamMode: 'fixed',
    teamNameMode: 'manual',
    adminPin: ADMIN_PIN,
  });
  console.log(`\nDemo tournament created: join code ${tournament.code}.`);
  let interrupted = false;
  const finishUp = async () => {
    await closeAll();
    if (options.cleanup) await cleanUp(tournament);
    else {
      console.log(
        `The demo tournament ${tournament.code} stays, with its results; its questions stay used. To delete it, open it with that join code, take admin control with the admin PIN ${ADMIN_PIN}, and use "Delete tournament"; or run the demo with --cleanup next time.`,
      );
    }
  };
  process.once('SIGINT', () => {
    interrupted = true;
    console.log('\nStopping the demo.');
    void finishUp().then(() => process.exit(130));
  });

  try {
    const wide = { baseURL: options.url, viewport: headless ? { width: 1280, height: 800 } : null };
    const phoneContext = {
      baseURL: options.url,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    };
    const host = await openAdmin(first.browser, tournament, wide);
    const tv = await openDisplay(tvBrowser, tournament, wide);
    await tv.page.mouse.click(20, 20); // lets the display play sounds
    const names = [uniqueName('Alex'), uniqueName('Bea'), uniqueName('Cy')];
    console.log(`Players: ${names.join(', ')} (the first is on the phone window).`);
    const [phone, bea, cy] = await Promise.all([
      checkInPhone(phoneBrowser, tournament, names[0], phoneContext),
      checkInPhone(hiddenBrowser, tournament, names[1], phoneContext),
      checkInPhone(hiddenBrowser, tournament, names[2], phoneContext),
    ]);
    phone.name = names[0];
    bea.name = names[1];
    cy.name = names[2];
    for (const device of [host, phone, bea, cy]) {
      device.page.on('dialog', (dialog) => void dialog.accept());
    }
    await play({ host, tv, phone, others: [bea, cy], starterCategories, unused });
    console.log('\nThe demo game is over.');
  } catch (error) {
    if (interrupted) return;
    // Playwright's messages carry colour codes and a long call log; the first lines say enough.
    const detail = stripVTControlCharacters(error.message)
      .split('\n')
      .filter((line) => line.trim())
      .slice(0, 6)
      .join('\n  ');
    console.error(`\nThe demo stopped during "${currentStep}":\n  ${detail}`);
    await finishUp();
    process.exit(1);
  }

  if (!options.close && !headless) {
    console.log('The windows stay open. Press Enter (or Ctrl+C) to close them.');
    const input = createInterface({ input: process.stdin, output: process.stdout });
    await new Promise((resolve) => {
      input.once('line', resolve);
      input.once('close', resolve);
      input.once('SIGINT', () => {
        interrupted = true;
        resolve();
      });
    });
    input.close();
  }
  await finishUp();
}

await main();
