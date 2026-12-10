// A Quiz Board game from setup to results, with a host, three phones in two teams, and the
// shared display. Every question is original sample text made up for the test.
import { expect } from '@playwright/test';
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

test('a host runs a Quiz Board game for three phones in two teams and a display', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const seeded = await seedQuizLibrary();
  const tournament = await createTournamentViaApi({ teamMode: 'fixed', teamNameMode: 'manual' });
  const admin = await openAdmin(browser, tournament);
  admin.page.on('dialog', (dialog) => void dialog.accept());
  const display = await openDisplay(browser, tournament);
  const screen = display.page;
  await screen.mouse.click(20, 20);
  const names = [uniqueName('Alex'), uniqueName('Bea'), uniqueName('Cy')];
  const [alex, bea, cy] = await Promise.all(
    names.map((name) => checkInPhone(browser, tournament, name)),
  );
  for (const phone of [alex, bea, cy]) phone.page.on('dialog', (dialog) => void dialog.accept());

  // Add the event with the default place points, then set it up from the library.
  await admin.page.getByRole('button', { name: /start game night/i }).click();
  const add = admin.page.getByRole('form', { name: 'Add an event' });
  await add.getByLabel('Event type').selectOption({ label: 'Quiz Board' });
  await add.getByLabel('Title').fill('Quiz night');
  await expect(add.getByLabel('First place')).toHaveValue('150');
  await add.getByRole('button', { name: 'Add event' }).click();
  const item = admin.page.getByRole('listitem', { name: 'Quiz night' });
  await expect(item).toContainText('Round 1 needs 3 more categories.');
  await item.getByRole('button', { name: 'Setup' }).click();
  const setup = item.getByRole('region', { name: 'Quiz Board setup' });
  const round = setup.getByRole('group', { name: 'Round 1' });
  for (const category of seeded.categories) {
    await round.getByLabel('Add a category').selectOption(category);
    await expect(round.getByText(category, { exact: true })).toBeVisible();
  }
  await expect(setup.getByRole('status')).toHaveText('About 26 minutes');
  // Review the questions and place the round's one wager square by hand.
  await setup.getByRole('checkbox', { name: 'Review the questions (optional)' }).check();
  const breads = setup
    .getByRole('list', { name: `${seeded.categories[2]} questions` })
    .getByRole('listitem')
    .nth(4);
  await expect(breads).toContainText(seeded.answer(2, 5));
  await breads.getByRole('button', { name: 'Make wager square' }).click();
  await expect(breads).toContainText('(wager square)');
  await setup.getByLabel('Find a question').fill(seeded.final.question);
  await setup
    .getByLabel('Choose one')
    .selectOption({ label: `★ ${seeded.final.category}: ${seeded.final.question}` });
  await expect(setup).toContainText(`Chosen: ${seeded.final.question}`);
  await expect(item).not.toContainText('needs');

  // Start: teams are formed and named, then play opens on the buzzer check.
  await item.getByRole('button', { name: 'Start Quiz night' }).click();
  const form = admin.page.getByRole('form', { name: 'Form teams' });
  await form.getByLabel('Number of teams').fill('2');
  await form.getByLabel('Choose the teams myself').check();
  await form.getByRole('combobox', { name: names[0] }).selectOption({ label: 'Team 1' });
  await form.getByRole('combobox', { name: names[1] }).selectOption({ label: 'Team 2' });
  await form.getByRole('combobox', { name: names[2] }).selectOption({ label: 'Team 1' });
  await form.getByRole('button', { name: 'Form teams' }).click();
  await admin.page
    .getByRole('region', { name: 'Draft teams' })
    .getByRole('button', { name: 'Confirm teams' })
    .click();
  // Each team names itself; the names show once everyone has locked in.
  for (const [phone, teamName] of [
    [alex, 'Owls'],
    [bea, 'Foxes'],
  ] as const) {
    const vote = phone.page.getByRole('region', { name: 'Name your team' });
    await vote.getByLabel('Suggest a name').fill(teamName);
    await vote.getByRole('button', { name: 'Suggest' }).click();
    await vote.getByRole('button', { name: `Rank ${teamName}` }).click();
    await vote.getByRole('button', { name: 'Lock in' }).click();
    await expect(vote.getByText('You have locked in your ranking.')).toBeVisible();
  }
  const cyVote = cy.page.getByRole('region', { name: 'Name your team' });
  await cyVote.getByRole('button', { name: 'Rank Owls' }).click();
  await cyVote.getByRole('button', { name: 'Lock in' }).click();
  await expect(cy.page.getByRole('region', { name: 'The teams' })).toContainText('Owls');
  await expect(cy.page.getByRole('region', { name: 'The teams' })).toContainText('Foxes');
  await admin.page.getByRole('button', { name: 'Begin Quiz night' }).click();

  const host = admin.page.getByRole('region', { name: 'Quiz Board host controls' });
  await expect(host.getByRole('region', { name: 'Buzzer check' })).toBeVisible();
  const buzzOf = (phone: typeof alex) => phone.page.locator('.quiz-buzz');
  await buzzOf(alex).click();
  await buzzOf(bea).click();
  const tiles = screen.getByRole('list', { name: 'Teams checked' });
  await expect(tiles.getByText('phones work ✓')).toHaveCount(2);
  await expect(buzzOf(cy)).toContainText('Working');
  await host.getByRole('button', { name: 'Start round 1' }).click();

  // A square: only the host sees it until it is shown, and closing keeps it playable.
  const board = host.getByRole('table', { name: 'Board' });
  const lakes = seeded.categories[0];
  await board.getByRole('button', { name: `${lakes} 200`, exact: true }).click();
  await expect(host).toContainText(seeded.answer(0, 2));
  await expect(screen.getByText(seeded.question(0, 2))).toHaveCount(0);
  await host.getByRole('button', { name: 'Close', exact: true }).click();
  await board.getByRole('button', { name: `${lakes} 200`, exact: true }).click();
  await host.getByRole('button', { name: 'Show to room' }).click();
  await expect(screen.getByRole('heading', { name: seeded.question(0, 2) })).toBeVisible();
  await expect(screen.getByText(seeded.answer(0, 2))).toHaveCount(0);
  await expect(alex.page.getByText(seeded.answer(0, 2))).toHaveCount(0);

  // Early presses send nothing; then two teams buzz, one of them twice.
  await buzzOf(bea).click();
  await expect(buzzOf(bea)).toContainText('Too early');
  await host.getByRole('button', { name: 'Open buzzers' }).click();
  await expect(screen.getByText('Buzzers open')).toBeVisible();
  await expect(buzzOf(bea)).toHaveAccessibleName(/^Buzz\./);
  await buzzOf(bea).click();
  await expect(buzzOf(bea)).toContainText('Your answer!');
  // Phones see the buzzers open within a moment; a press before that is too early.
  await expect(buzzOf(alex)).toHaveAccessibleName(/^(Buzz\.|In: 2nd)/);
  await expect(buzzOf(cy)).toHaveAccessibleName(/^(Buzz\.|In: 2nd)/);
  await buzzOf(alex).click();
  await buzzOf(cy).click();
  await expect(buzzOf(alex)).toContainText('In: 2nd');
  await expect(buzzOf(cy)).toContainText('In: 2nd');

  // Rulings: wrong for Foxes (not below zero), right for Owls; undo twice and re-rule.
  await host.getByRole('button', { name: /^Wrong: Foxes/ }).click();
  await expect(buzzOf(bea)).toContainText('Marked wrong');
  await host.getByRole('button', { name: /^Right: Owls/ }).click();
  await expect(screen.getByText(seeded.answer(0, 2))).toBeVisible();
  const scores = screen.getByRole('list', { name: 'Scores' });
  await expect(scores).toContainText('Owls');
  await expect(scores).toContainText('200');
  await host.getByRole('button', { name: 'Undo last ruling' }).click();
  await host.getByRole('button', { name: 'Undo last ruling' }).click();
  await expect(host.getByRole('button', { name: /^Right: Foxes/ })).toBeVisible();
  await host.getByRole('button', { name: /^Right: Foxes/ }).click();
  await host.getByRole('button', { name: 'Continue' }).click();
  await expect(host).toContainText('Foxes picks');

  // A dead phone: the host adds a team to the order by hand.
  await board.getByRole('button', { name: `${seeded.categories[1]} 100`, exact: true }).click();
  await host.getByRole('button', { name: 'Show to room' }).click();
  await host.getByRole('button', { name: 'Open buzzers' }).click();
  await host.getByLabel('Add a team to the order').selectOption({ label: 'Owls' });
  await host.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(buzzOf(alex)).toContainText('Your answer!');
  await host.getByRole('button', { name: /^Right: Owls/ }).click();
  await host.getByRole('button', { name: 'Continue' }).click();

  // The wager square: the picking team is chosen already; a quick stake, then the question.
  await expect(screen.getByLabel(/wager square/)).toHaveCount(0);
  await board
    .getByRole('button', { name: `${seeded.categories[2]} 500, wager square`, exact: true })
    .click();
  await host.getByRole('button', { name: 'Show to room' }).click();
  await expect(screen.getByRole('heading', { name: 'Owls wagers' })).toBeVisible();
  await expect(screen.getByText(seeded.question(2, 5))).toHaveCount(0);
  await host.getByRole('button', { name: 'Confirm team' }).click();
  await host.getByRole('button', { name: 'Minimum: 100' }).click();
  await expect(screen.getByText(/stake 100/)).toBeVisible();
  await host.getByRole('button', { name: 'Show the question' }).click();
  await expect(screen.getByRole('heading', { name: seeded.question(2, 5) })).toBeVisible();
  await expect(buzzOf(alex)).toHaveCount(0);
  await host.getByRole('button', { name: 'Right +100' }).click();
  await expect(screen.getByText(seeded.answer(2, 5))).toBeVisible();
  await host.getByRole('button', { name: 'Continue' }).click();

  // An adjustment shows on the display.
  await host.getByText('Adjust a score').click();
  await host.getByLabel('Team to adjust').selectOption({ label: 'Foxes (200)' });
  await host.getByLabel('Amount').fill('300');
  await host.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(scores).toContainText('500');

  // The final question: wagers on phones with lock-in, answers, and the reveal.
  await host.getByRole('button', { name: 'Start the final question' }).click();
  await host.getByRole('button', { name: 'Show the category' }).click();
  const wagerOf = (phone: typeof alex) =>
    phone.page.getByRole('region', { name: 'Your team’s wager' });
  await wagerOf(alex)
    .getByLabel(/^Wager/)
    .fill('100');
  await wagerOf(alex).getByRole('button', { name: 'Save' }).click();
  await expect(wagerOf(cy)).toContainText('100');
  await wagerOf(cy).getByRole('button', { name: 'Lock in' }).click();
  await expect(wagerOf(alex)).toContainText('locked in');
  await wagerOf(alex).getByRole('button', { name: 'Unlock' }).click();
  await wagerOf(alex).getByRole('button', { name: 'Lock in' }).click();
  await wagerOf(bea)
    .getByLabel(/^Wager/)
    .fill('400');
  await wagerOf(bea).getByRole('button', { name: 'Save' }).click();
  await expect(alex.page.getByText('400')).toHaveCount(0);
  await host.getByRole('button', { name: 'Close wagers and show the question' }).click();
  await expect(screen.getByText(seeded.final.question)).toBeVisible();
  const answerOf = (phone: typeof alex) =>
    phone.page.getByRole('region', { name: 'Your team’s answer' });
  await answerOf(bea).getByLabel('Answer').fill(seeded.final.answer);
  await answerOf(bea).getByRole('button', { name: 'Save' }).click();
  await answerOf(bea).getByRole('button', { name: 'Lock in' }).click();
  await answerOf(cy).getByLabel('Answer').fill('A wild guess');
  await answerOf(cy).getByRole('button', { name: 'Save' }).click();
  await expect(alex.page.getByText(seeded.final.answer)).toHaveCount(0);
  await expect(screen.getByText('A wild guess')).toHaveCount(0);
  await host.getByRole('button', { name: 'Last 20 seconds' }).click();
  await expect(alex.page.getByRole('timer')).toBeVisible();
  await host.getByRole('button', { name: 'Close answers and start the reveal' }).click();

  // Owls (200) reveal first, then Foxes (500).
  await host.getByRole('button', { name: 'Owls wrong' }).click();
  await expect(screen.getByText('A wild guess')).toBeVisible();
  await host.getByRole('button', { name: 'Undo this team’s ruling' }).click();
  await host.getByRole('button', { name: 'Owls wrong' }).click();
  await host.getByRole('button', { name: 'Next: reveal the wager' }).click();
  await host.getByRole('button', { name: 'Next team' }).click();
  await host.getByRole('button', { name: 'Foxes right' }).click();
  await host.getByRole('button', { name: 'Next: reveal the wager' }).click();
  await host.getByRole('button', { name: 'Finish the reveal' }).click();
  await expect(screen.getByRole('heading', { name: 'Foxes wins!' })).toBeVisible();
  await expect(scores).toContainText('900');

  await admin.page.getByRole('button', { name: 'Finish event' }).click();
  await expect(admin.page.getByRole('button', { name: 'Finish event' })).toHaveCount(0);

  for (const device of [admin, display, alex, bea, cy]) await device.context.close();
});

test('the organiser adds Quiz Board questions by form and renames a category', async ({
  browser,
}) => {
  const tag = uniqueName('Kites').split(' ')[1];
  const category = `Kites ${tag}`;
  const context = await browser.newContext();
  const shelf = await context.newPage();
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
  await library.getByRole('button', { name: 'Add an item' }).click();
  const form = library.getByRole('form', { name: 'New question' });
  await form.getByLabel('Category', { exact: true }).fill(category);
  await form.getByRole('combobox', { name: /^Difficulty/ }).selectOption('1');
  await form
    .getByRole('textbox', { name: 'Question', exact: true })
    .fill(`Sample ${category} opener`);
  await form.getByLabel('Answer', { exact: true }).fill(`Reply ${tag} one`);
  await form.getByRole('button', { name: 'Save question' }).click();

  // The next question keeps the category and moves on a difficulty.
  await library.getByRole('button', { name: 'Add an item' }).click();
  await expect(form.getByRole('combobox', { name: /^Difficulty/ })).toHaveValue('2');
  await expect(form.getByLabel('Category', { exact: true })).toHaveValue(category);
  await form
    .getByRole('textbox', { name: 'Question', exact: true })
    .fill(`sample ${category} OPENER!`);
  await form.getByLabel('Answer', { exact: true }).fill(`Reply ${tag} two`);
  await form.getByRole('button', { name: 'Save question' }).click();
  await expect(form.getByRole('alert')).toBeVisible();
  // The same answer in the category is pointed out, but allowed.
  await form
    .getByRole('textbox', { name: 'Question', exact: true })
    .fill(`Sample ${category} follow-up`);
  await form.getByLabel('Answer', { exact: true }).fill(`Reply ${tag} one`);
  await expect(form.getByRole('status')).toContainText(`Sample ${category} opener`);
  await form.getByRole('button', { name: 'Save question' }).click();
  await library.getByRole('button', { name: 'Add an item' }).click();
  await expect(form.getByRole('combobox', { name: /^Difficulty/ })).toHaveValue('3');

  // The counts show what the category still needs; a rename moves every question.
  const counts = library.getByRole('region', { name: 'Categories' });
  await expect(counts.getByRole('row', { name: new RegExp(category) })).toContainText('Not yet');
  const rename = counts.getByRole('form', { name: 'Rename or merge a category' });
  await rename.getByLabel('Rename or merge').selectOption({ label: category });
  await rename.getByLabel('New name, or a category to merge into').fill(`Gliders ${tag}`);
  await rename.getByRole('button', { name: 'Move questions' }).click();
  await expect(counts.getByRole('status')).toHaveText(`Moved 2 questions to Gliders ${tag}.`);
  await expect(counts.getByRole('row', { name: new RegExp(`Gliders ${tag}`) })).toBeVisible();

  await context.close();
});
