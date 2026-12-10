// A library of 3,000 questions stays usable: the page draws one page of items at a time
// (a count of what is drawn, not a timing), "Show more" adds the next page, and sorting,
// filtering and searching cover every item, so one far past the first page is found and
// can be archived.
import { expect } from '@playwright/test';
import pg from 'pg';
import { api } from '../../scripts/lib/local-stack.mjs';
import { localDatabaseUrl } from '../../scripts/lib/test-ledger.mjs';
import { test } from './fixtures';
import { libraryToken, newToken, stackEnvironment } from './harness';

const COUNT = 3000;
const PART = 200;

async function forget(categories: string[]) {
  const client = new pg.Client({ connectionString: localDatabaseUrl() });
  await client.connect();
  try {
    await client.query(
      `delete from public.library_items
       where type_key = 'quiz-board' and data->>'category' = any($1::text[])`,
      [categories],
    );
  } finally {
    await client.end();
  }
}

test('a library of 3,000 questions is drawn a page at a time and searched whole', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const tag = newToken().slice(0, 6);
  const bulk = `Bulk ${tag}`;
  const rare = `Rare ${tag}`;
  // The first question added is in a category of its own; newest first, it comes last.
  const lines = Array.from({ length: COUNT }, (_, index) => {
    const category = index === 0 ? rare : bulk;
    return `${category} | ${(index % 5) + 1} | Bulk ${tag} number ${String(index + 1).padStart(4, '0')}? | Reply ${index + 1}`;
  });
  try {
    const token = await libraryToken();
    for (let start = 0; start < COUNT; start += PART) {
      const saved = await api<{ saved: number }>('library/quiz-board/import', {
        method: 'POST',
        libraryToken: token,
        body: { lines: lines.slice(start, start + PART), dryRun: false },
      });
      expect(saved.status).toBe(200);
      expect(saved.body.saved).toBe(Math.min(PART, COUNT - start));
    }

    await page.goto('/');
    await page.getByRole('button', { name: 'Libraries' }).click();
    const open = page.getByRole('form', { name: 'Open the libraries' });
    await open.getByLabel('PIN', { exact: true }).fill(stackEnvironment().organiserPin);
    await open.getByRole('button', { name: 'Open' }).click();
    await page
      .getByRole('group', { name: 'Event types' })
      .getByRole('button', { name: /^Quiz Board \(\d+\)$/ })
      .click();
    const library = page.getByRole('region', { name: 'Quiz Board library' });
    const items = library.getByRole('list', { name: 'Items in Quiz Board' }).getByRole('listitem');

    // One page is drawn, however long the library.
    await expect(items).toHaveCount(50);
    await expect(
      library.getByText(/^Showing the first 50 of \d+ matching items \(\d+ in all\)\.$/),
    ).toBeVisible();
    await expect(items.first()).toContainText(`number ${COUNT}?`);
    expect(await library.locator('*').count()).toBeLessThan(3000);
    await library.getByRole('button', { name: 'Show 50 more' }).click();
    await expect(items).toHaveCount(100);

    // A filter reaches the item beyond the first page.
    const browse = library.getByRole('group', { name: 'Sort and filter' });
    await browse.getByLabel('Category').selectOption(rare);
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText(`Bulk ${tag} number 0001?`);
    await expect(library.getByText(/^Showing 1 of \d+ items\.$/)).toBeVisible();
    await browse.getByLabel('Category').selectOption('');

    // So does a search, and the item it finds can be acted on.
    await browse.getByLabel('Search').fill(`${tag} number 0002`);
    await expect(items).toHaveCount(1);
    await items.first().getByRole('button', { name: 'Archive' }).click();
    await expect(library.getByText('No items match these filters.')).toBeVisible();

    // A search for the whole category matches thousands but still draws one page.
    await browse.getByLabel('Search').fill(`Bulk ${tag}`);
    await expect(items).toHaveCount(50);
    await expect(
      library.getByText(
        new RegExp(`^Showing the first 50 of ${COUNT - 1} matching items \\(\\d+ in all\\)\\.$`),
      ),
    ).toBeVisible();
  } finally {
    await forget([bulk, rare]);
  }
});
