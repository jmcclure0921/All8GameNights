// The specs' `test`: Playwright's, with every browser context watched for library items
// the pages create (an item saved, a file's rows saved, a list name added), which are noted
// in the run's ledger and taken out when the run ends (see global-setup.ts).
import { test as base, type BrowserContext, type Request } from '@playwright/test';
import { notePending, recordResponse } from '../../scripts/lib/test-ledger.mjs';

const watched = new WeakSet<BrowserContext>();

function watch(context: BrowserContext) {
  if (watched.has(context)) return;
  watched.add(context);
  const ledger = process.env.TEST_LIBRARY_LEDGER;
  const pendings = new WeakMap<Request, string | null>();
  const sent = (request: Request): unknown => {
    try {
      return request.postDataJSON();
    } catch {
      return undefined;
    }
  };
  // The library area's calls, and a host adding an item from an event's setup.
  const relevant = (request: Request) =>
    request.method() === 'POST' &&
    request.url().includes('/functions/v1/') &&
    request.url().includes('/library');
  context.on('request', (request) => {
    if (!relevant(request)) return;
    pendings.set(
      request,
      notePending(ledger, new URL(request.url()).pathname, 'POST', sent(request)),
    );
  });
  context.on('response', (response) => {
    const request = response.request();
    if (!relevant(request)) return;
    void response
      .json()
      .catch(() => null)
      .then((body: unknown) =>
        recordResponse(
          ledger,
          new URL(response.url()).pathname,
          'POST',
          response.status(),
          body,
          sent(request),
          pendings.get(request) ?? null,
        ),
      );
  });
}

export const test = base.extend<object, { watchContexts: void }>({
  // Contexts a spec opens itself with `browser.newContext()`.
  watchContexts: [
    async ({ browser }, run) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        watch(context);
        return context;
      };
      await run();
    },
    { scope: 'worker', auto: true },
  ],
  // The `page` fixture's context.
  context: async ({ context }, run) => {
    watch(context);
    await run(context);
  },
});
