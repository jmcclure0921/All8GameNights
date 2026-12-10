# Notes for coding agents

Game Night Showdown: a React and Vite app (`src/`) with Supabase Edge Functions in Deno
(`supabase/functions/`) and a Postgres database (`supabase/migrations/`), run on one machine
on a home network. The README explains running it; specifications are in `specs/`.

## Adding or changing an event type

- Guide: [docs/adding-an-event-type.md](docs/adding-an-event-type.md). Follow it; it
  matches the code as built.
- Contract: `specs/003-modular-tournament-system/contracts/event-plugin.md`. Its last
  section, "As built: changes made during the build", overrides the text above it.
- An event type is two folders (`supabase/functions/_shared/events/<key>/` and
  `src/events/<key>/`) plus one line in each registry. Nothing else may import them or
  name the key; ESLint enforces the imports.
- Smallest example: the practice event (`supabase/functions/_shared/events/_practice/`,
  `tests/fixtures/events/practice/`). Full examples: Quiz Board and Challenges.

## Checks

Start the local stack first with `npm run start:local` (Docker and the Supabase CLI
needed). For end-to-end tests and the speed test, set `ENABLE_TEST_EVENTS=1` in
`supabase/functions/.env` and restart it.

```text
npm run build              # type-check and build
npm run lint               # must report 0 errors
npm test                   # unit and contract tests
npm run test:integration   # against the running stack; see the README's "Validation"
npm run test:e2e           # Playwright against the running stack
deno check supabase/functions/game-nights/index.ts supabase/functions/library/index.ts supabase/functions/leaderboard/index.ts supabase/functions/profiles/index.ts
```

Integration tests need `ORGANISER_PIN` set to the PIN the functions use (default 1234) and,
for database tests, `TEST_DATABASE_URL`
(`postgresql://postgres:postgres@127.0.0.1:54322/postgres` locally).

## Ground rules

- The app runs over plain HTTP on the home network: no `crypto.subtle`,
  `crypto.randomUUID`, async clipboard or wake locks in `src/`.
- Migrations are additive; never edit an applied one.
- Scripts must run on Windows (PowerShell) as well as Linux and macOS: write them in Node
  (`scripts/*.mjs`) and call them from npm scripts, with no shell-specific syntax.
- Sample data and questions are original.
