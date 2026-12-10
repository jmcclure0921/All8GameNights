# Adding an event type

This guide is for whoever adds the next kind of event to Game Night Showdown, person or
coding agent. It describes the code as built. The contract it follows is
`specs/003-modular-tournament-system/contracts/event-plugin.md`; where that file's
"As built" section differs from the text above it, the "As built" section is right, and
so is this guide.

Read these alongside it:

- `supabase/functions/_shared/events/types.ts`: the server contract (`EventPlugin`).
- `src/events/types.ts`: the client contract (`ClientEventPlugin`).
- The practice event, the smallest complete example:
  `supabase/functions/_shared/events/_practice/index.ts` (rules, one file) and
  `tests/fixtures/events/practice/index.tsx` (screens, one file).
- Quiz Board and Challenges, the full examples:
  `supabase/functions/_shared/events/quiz-board/`, `src/events/quiz-board/`,
  `supabase/functions/_shared/events/challenges/` and `src/events/challenges/`.
- `supabase/functions/_shared/events/host-decides/` and `src/events/host-decides/`: the
  built-in tie-breaker (`role: 'tiebreaker'`).

## 1. What an event type is

An event type is **two folders and two registry lines**:

| Half    | Folder                                     | Registry line in                                |
| ------- | ------------------------------------------ | ----------------------------------------------- |
| Rules   | `supabase/functions/_shared/events/<key>/` | `supabase/functions/_shared/events/registry.ts` |
| Screens | `src/events/<key>/`                        | `src/events/registry.ts`                        |

`<key>` is the type's kebab-case key (`quiz-board`, `challenges`). It is stored with every
event and library item, so it never changes once used.

Each folder has an `index.ts` that exports the plugin object. The server registry imports
it and adds it to `builtIn`; the client registry does the same:

```ts
// supabase/functions/_shared/events/registry.ts
import { myEvent } from './my-event/index.ts';
const builtIn: EventPlugin[] = [
  quizBoard as EventPlugin,
  challenges as EventPlugin,
  hostDecides as EventPlugin,
  myEvent as EventPlugin,
];

// src/events/registry.ts
import { myEvent } from './my-event';
const builtIn: ClientEventPlugin[] = [/* …, */ myEvent as ClientEventPlugin];
```

The order of `builtIn` is the order the admin's "Event type" list offers them.

### Nothing outside the two folders may name an event type

No other file may import from an event type's folder or branch on its key. The platform
(engine, API, library area, tournament screens) works only through the registries and the
contract. ESLint enforces the import half: `eslint.config.js` has a `no-restricted-imports`
rule that refuses any path into a folder under an `events` directory, except in the two
registries, in the type folders themselves, and in `tests/**`.
`tests/unit/event-boundary.test.ts` checks that rule, and also fails when any type's key
appears as a quoted string (`'my-event'`, `"my-event"` or `` `my-event` ``) in `src/` or
`supabase/functions/` outside the type folders and the registries. So never write
`if (typeKey === 'my-event')` or `eventPlugin('my-event')` in platform code; if the platform
needs a particular type, the registry provides it (as `tournamentTiebreakerPlugin()` provides
the tie-breaker for a tie on the tournament's win), or add an optional field to the
contract.

Things that therefore need **no** change outside the folders:

- The database. Events keep `config`, `setup` and `state` as JSON, and library items live
  in the shared `library_items` table keyed by type. No migration is needed for a new
  type. (The one type-specific migration, `020_challenges_library.sql`, only carried the
  original app's challenges into the new library.)
- The API. Every route (`game-nights/{code}/events/...`, `library/{type}/...`) is generic.
- The library area, team forming and naming, the reveal, scoring, the leaderboard, the
  Hall of Fame, tie-breaks and the display's attention banner.

Styles: import the type's own CSS file from its client `index.ts` (Quiz Board imports
`./quiz-board.css`) and prefix its class names with the key.

## 2. The server plugin

Export an object of type `EventPlugin<Config, Setup, State, View, Item>` from
`supabase/functions/_shared/events/<key>/index.ts`. The files in `_shared/events` have no
Deno or database dependencies (import with explicit `.ts` extensions), so the rules run in
Vitest as well as in the Edge Functions. Keep it that way: no `Deno.*`, no `fetch`, no
database, no timers.

### Declarations

| Field                        | Meaning                                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`, `name`, `description` | Identity. `name` and `description` are shown when the admin adds an event.                                                                                                      |
| `kind`                       | `'individual'` or `'team'`. Team events get teams formed and named by the platform before `init`.                                                                               |
| `minPlayers`, `maxPlayers`   | Limits checked at start. Up to 200 players is allowed.                                                                                                                          |
| `minTeams`, `maxTeams`       | For team events; `0` for individual ones.                                                                                                                                       |
| `role?`                      | `'event'` (default) or `'tiebreaker'`. Tie-breakers are not offered in the add-event list.                                                                                      |
| `ties?`                      | `'tiebreaker'`: `results` may report `unresolved` ties and the platform runs tie-breakers. `'self'`: the type always settles its own ties (Challenges ranks level teams level). |
| `hostCanPlay`                | Whether the host may also be a player. If not, a host who is a player is barred and scores nothing.                                                                             |
| `needsPhones`                | Whether every player needs a phone checked in.                                                                                                                                  |
| `defaultAllowLateJoin`       | The add-event form's default for late arrivals.                                                                                                                                 |
| `defaultConfig`              | The options a new event starts with.                                                                                                                                            |

Who may play, and so score, is decided by the platform, never by a plugin: `playBlock` in
`engine.ts` is applied at every way into an event (the roster at the start, the team draft,
beginning after naming, late arrivals, returns from away), and `mayNotScore` again when
results are recorded. It reads `hostCanPlay` and `needsPhones` from your declarations. A
plugin only sees the players the roster gives it.

### Functions, when they are called, and what the engine guarantees

The engine is `supabase/functions/_shared/events/engine.ts`; tie handling is in `ties.ts`.

**`validateConfig(input): Config`**. Called when an event is created or its options are
changed (`supabase/functions/game-nights/events.ts`). Return clean options or throw
`EventError('VALIDATION_ERROR', message)`. Accept `undefined`/`null` as "use the defaults",
and accept your own output unchanged.

**`setup?`** (optional): content chosen before the event starts, usually from the library.

- `initial(config)`: the setup of a new event (shown before anything is saved).
- `validate(input, ctx)`: returns `{ setup, changes }` or throws an `EventError` (its
  message is shown). It is called with `ctx.phase === 'save'` each time the host saves
  setup (`POST .../events/{id}/setup`), and again with `ctx.phase === 'start'` when the
  event is started, with the saved setup (or `initial(config)` if never saved). What it
  returns is stored; `changes` are sentences shown to the host when the library changed
  underneath (an item archived or edited). `ctx.library.list()`, `ctx.library.get(ids)`
  and `ctx.library.lists()` are the only way to read the library; `ctx.random()` is the
  only randomness. **Copy everything play needs into `setup`**: the library is not
  reachable during play.
- `incomplete(setup)`: a sentence saying what is still missing (shown on the event's row,
  for example "Round 1 needs 3 more categories."), or `null`. Starting an incomplete event
  is refused with `SETUP_INCOMPLETE`.

**`init(roster, ctx): State`**. Called once, when the event starts, only after the player
and team limits hold, setup is complete, every player is on a team (team events) and
every team has its final name. Store **deadlines** (`ctx.now` plus a duration, as ISO
strings), never durations, and use `ctx.random()`, never `Math.random()`.

**`reduce(state, action, actor, roster, ctx): State`**. Called for every action posted to
`POST .../events/{id}/actions`, one at a time per event, in the order received. Rules:

- Never mutate `state`; return a new object. Returning a state equal by value means
  "nothing changed": no new version, no live message.
- Check `actor.role` yourself (`'host'`, `'player'`, `'viewer'`, `'system'`). Throw
  `EventError('ACTION_NOT_ALLOWED', …)` when this actor may not do it (HTTP 403) and
  `EventError('INVALID_ACTION', …)` when it makes no sense now. Messages are shown to
  people as they are.
- A viewer's action is refused before `reduce` is called. A repeated `idempotencyKey`
  returns the earlier outcome without calling `reduce`.
- The host can change during an event: the current host arrives as the actor each time.
  There is no "admin" inside a plugin, only the host.
- Unknown action types throw `INVALID_ACTION`.

**`addPlayer(state, player, roster, ctx)`**, **`removePlayer(state, participantId, roster, ctx)`**
and the optional **`returnPlayer(state, participantId, roster, ctx)`**. Called when a late
arrival is placed in the event, when a player leaves (`left: true`, with `leftReason`
`'away'`, `'removed'` or `'host'`), and when an away player comes back. Without
`returnPlayer`, a returning player stays out. Never wait on players who have
`hasDevice: false` or `left: true`: if everyone else has acted, move on. A player who left
is still a member of their team for `view`.

**`wakeAt?(state): Date | null`** and the `@wake` action: see section 5.

**`attention?(state, roster)`**: see section 6.

**`view(state, viewer, roster, ctx): View`**: see section 3. This is the only way state
leaves the server.

**`broadcast?(state, roster)`**: a small public summary. It is only used as a fallback,
when the public view is over 32,000 characters and devices are told to reload instead; it
then arrives in the client's `live` prop. It must hold nothing the public view does not.

**`finishWarning?(state, roster): string | null`**: a sentence that makes the host confirm
before finishing (for example "Ana has not answered any question."). The finish request
then returns 409 `FINISH_WARNING`; the host can finish anyway.

**`usedItemIds?(state): string[]`**: see section 4.

**`results(state, roster, ctx, tieBreaks?)`**: see section 7. Throw
`EventError('EVENT_NOT_READY', …)` when the event cannot finish yet.

### Errors

Throw `EventError(code, message)` from `types.ts`. Codes: `ACTION_NOT_ALLOWED`,
`INVALID_ACTION`, `EVENT_NOT_READY`, `SETUP_INCOMPLETE`, `ITEM_REFUSED` (library: a
duplicate or a refused edit), `VALIDATION_ERROR`. Any other exception is a bug and becomes
a 500.

### State rules

State, setup, config and library items are JSON-serialisable; keep state under 64 KB. No
I/O except through the contexts; no reading other events, other libraries or the scores.
A plugin never writes scores and never knows who the tournament admin is.

## 3. Views: public and private

After every change the engine calls `view` for the **public viewer**
(`{ role: 'viewer', participantId: null }`, `PUBLIC_VIEWER` in `live.ts`) and for every
audience: the host (`{ role: 'host', participantId }`, where `participantId` is set only
when the host is also playing) and each present player (`{ role: 'player', participantId }`).
If `role: 'system'` ever arrives, treat it like the host (the practice event does).

The live message on the tournament's channel carries the **public view** to every device,
plus the list of audiences whose own view changed. Each device lays its own **private
part** over the public view: the private part is worked out per **top-level key** (keys
whose value differs from the public view, and public keys the private view leaves out;
see `privatePart` in `live.ts`). Devices whose private part changed fetch their own view.

So:

- **The viewer view must not depend on who is looking.** Return the same thing for any
  `viewer.role === 'viewer'`, whatever its `participantId`, and for anyone who is not the
  host or a player in this event. It is what the TV display, spectators and every phone
  receive, so it must contain everything the room may see and nothing it may not:
  no answers before they are revealed, no hidden wagers, no library item ids of unplayed
  content, no other player's private input.
- **Private things go in their own top-level keys.** The host's extra data (answers,
  upcoming content, controls) and a player's own data (their answer, their wager) belong
  under keys the public view does not have, such as `host: {...}` or `mine: {...}`. Keep the
  other keys identical to the public view, so the private part stays small and a change
  for one player does not make everyone reload.
- **Keep the public view small.** It must stay under 32,000 characters (with the
  attention banner and wake time); above that every device reloads on every change. The
  server paces messages by size and number of devices (`LIVE_BUDGET_*`), so a smaller view
  reaches phones sooner. Do not repeat large text in several keys.
- Files: library data refers to an uploaded file as `{ "$file": "<fileId>" }`. A view may
  contain the same marker; the platform replaces it with `{ fileId, url }` for that caller
  only. A file never referenced in a caller's view is never released to them.

The practice event shows the pattern on a small scale (`role`, `answers`, `points` and
`myAnswer` differ by audience); Quiz Board's `view.ts` puts everything host-only under
`host`, and a player's view adds only their team (`myTeamId`) and their team's own final
entry. Its opening comment lists what the public view must never hold.

## 4. Library

A type with a `library` gets a section in the library area (**Libraries** in the top bar),
opened with the organiser PIN or the type's own PIN.

- `validateItem(input, ctx): Item`. Called whenever an item is added, edited or pasted.
  `ctx.existing` is every entry of the type (archived and used ones included), `ctx.previous`
  is the entry being edited, `ctx.lists` the current name lists. Throw
  `EventError('ITEM_REFUSED', reason)` for a duplicate or a change that is not allowed
  (for example changing a played question's answer), and any other `EventError` for
  invalid input. For a duplicate, pass `{ present: true }` as the third argument: an
  import then reports the item as already in the library rather than refused, so
  uploading a library's own download again adds nothing. Return the clean item.
- `describeItem(item): string`: a one-line label used in lists and messages.
- `importColumns?: string[]`: enables **Paste many items**. Each pasted line is split on
  `|` into these columns, trimmed, with the last column taking the rest of the line, then
  passed to `validateItem` as an object. A refused line is reported, not saved. Quiz Board
  uses `['category', 'level', 'question', 'answer']`; the API is
  `POST library/{type}/import` with `{ lines, dryRun }`. The same columns enable
  **Upload CSV**: the page reads the file on the device (quoted fields, a byte order mark,
  CRLF, a header row matched by name in any order, empty trailing columns) and sends
  `{ rows, dryRun }`, each row an object by column name, checked exactly like pasted lines.
  A saved row's result carries the new item's `id`; rows saved together keep the file's
  order as their order added.
  One request takes at most 500 lines or rows. The page sends a longer paste or file in
  parts of 200 (`src/features/library/import-batches.ts`): each dry-run part carries
  `pending`, the `item`s earlier parts returned as new, which the service adds to
  `ctx.existing` for that request only, so a repeat across parts is found; a save goes part
  by part, and if one fails the page says which lines were saved and which were not. So
  `validateItem` must read `ctx.existing` defensively (an entry's item may be any object),
  and its duplicate check is what makes sending the same file again safe.
- A value with more than one entry in one column (Challenges' equipment) must survive the
  round trip, including a value holding the separator. Challenges separates equipment
  names with commas and writes a name holding a comma or starting with a quote in double
  quotes, with inner quotes doubled, as in a CSV line (`"Super Smash Bros., Ultimate",
Dice`); unquoted text keeps its old meaning, and quoting it cannot read (an unclosed
  quote, text after a closing one) is refused with a message rather than guessed at.
- `exportItem?(item): Record<string, string>`: the item as import columns, the inverse of
  a pasted line. Enables **Download CSV** (`GET library/{type}/export`): a header row of
  the import columns, then the platform's read-only columns `used`, `archived`, `added`,
  `files` and `id`, which an upload ignores except that a row naming an item already in
  the library is reported as present and a row that carried files is refused (files do
  not travel in CSV). A download must upload into an empty library as the same items; add
  a round-trip unit test (see `tests/unit/library-export.test.ts`). Cells that a
  spreadsheet would read as a formula are written with a leading apostrophe and read back
  without it; the type need not care.
- `fields?: LibraryField[]` and `fieldValues?(item)`: what the library area sorts and
  filters items by. A field has a `key`, a `label`, optional `filter: false` or
  `sort: false`, and an optional `order` of values to put first (other values follow in
  natural order, so "2v2" comes after "1v1"). `fieldValues` gives each item's value per
  field key: text, `{ text, sort }` for text that sorts by a number (a time limit shown
  as "1:30" sorting by 90), a list of values (an item matches a filter by any of them),
  or `null`. The platform adds **Used** and **Date added** to every library. Quiz Board
  declares category, difficulty (with final) and kind; Challenges declares game or
  equipment, type, time limit and attempts.
- `lists?`, `listNames?(item)`, `renameListName?(item, list, from, to)`: name lists kept
  beside the items, such as Challenges' **Equipment**. Names an item uses join the list
  when it is saved; a name still used by any item cannot be removed; a rename (or merge)
  goes through every item via `renameListName`. See
  `supabase/functions/_shared/events/challenges/library.ts` and `equipment.ts`.
- Files: the client's `LibraryItemForm` gets `uploadFile(file)` which resolves with a
  `fileId`; store it in the item as `{ "$file": fileId }`. `fileIdsIn(value)` and
  `itemsUsingFile(entries, fileId, exceptId?)` in `helpers.ts` help refuse a file already
  attached elsewhere.

**Used items.** `usedItemIds(state)` returns the library item ids this state has shown to
anyone but the host. It is read after every change of a running event; ids not seen before
are recorded as used in this tournament at once, again at finish (from
`results.usedItemIds`) and at cancel. The list only ever grows: an undo does not take an
id out. Setup uses the usage history (`LibraryEntry.used` and `usage`) to prefer unused
items. A played item can be archived but not deleted. Deleting a tournament forgets its
usage.

## 5. Clocks and `@wake`

If the event changes by itself at some moment (a question closes, a countdown ends),
return that moment from `wakeAt(state)`. After each change the engine stores it as the
event's wake time and sends it to devices; once it has passed, a device viewing the
tournament asks the server to apply it (`POST .../events/{id}/tick`), and the server, by
its own clock, calls `reduce(state, { type: '@wake', payload: null }, { role: 'system' }, …)`
at most once per returned time. Early and repeated ticks change nothing.

- Handle `@wake` idempotently and re-check `ctx.now` against your own deadlines; refuse it
  from any actor but `'system'`.
- With several clocks, return the earliest: `earliestWake(...times)` in `helpers.ts`
  skips missing and unreadable times.
- Return `null` when nothing is pending.

## 6. Attention

`attention(state, roster)` names the players who must act on their phone now:
`{ message, participantIds, teamIds?, deadline? }` or `null`. The platform shows it as a
banner on the shared display (names, teams and a countdown) and as a prompt on those
players' phones when they are on another tab. Leave out players without a phone or who
left.

## 7. Results, ties and tournament points

`results` is called when the host finishes the event, and again after tie-breaks. It
returns `EventResults`:

- `players`: `{ [participantId]: { points, possible } }`. `points` are the **tournament
  points** the player earns from this event, whole numbers (non-integers are refused).
  `possible` is the most they could have earned, or `null` when there is no natural
  maximum; the engine then uses the highest points in the event. A player missing from
  `players` gets no score entry and the event does not count toward their points
  possible. Players who left keep what you give them; players barred as host get nothing
  whatever you return. Event-internal scores (a quiz score of 900) are not tournament
  points: convert them, as Quiz Board does with its `placePoints` option (150/100/50 for
  first to third).
- `teams?`, `teamLabels?`: team scores for the results screen, and optional text in place
  of a number (the practice event shows "3 of 5").
- `usedItemIds?`: see section 4.
- `recap?`: public data for the client's `ResultsView`.
- `unresolved?`: `[{ place, ids }]`, the entrants (team ids, or participant ids in an
  individual event) level on a place that matters. Only allowed with
  `ties: 'tiebreaker'`. The event then waits; for each group the host runs a tie-breaker
  or lets the tie stand, and `results` is called again with `tieBreaks`
  (`[{ ids, order }]`, `order` best first, entrants sharing an inner array level). Once
  every reported group has a `TieBreak`, return final results without `unresolved`.
- `order?`: returned only by tie-breakers (`role: 'tiebreaker'`); their points are ignored.
  A tied event offers every registered tie-breaker; a tie for the tournament's win uses the
  one `tournamentTiebreakerPlugin()` in the server registry returns (the built-in one).

A team event decides in `results` how team results become player points and what a late
joiner or early leaver receives.

## 8. Client plugin: the screens

Export a `ClientEventPlugin<View, Config, Setup, Item>` from `src/events/<key>/index.ts`
with the same `key`. The platform (`src/features/tournament/EventHost.tsx`) picks the
screen: `DisplayView` on the shared display (`?display=1`), `HostView` for the host,
`PlayerView` for a player in the event, `SpectatorView` for everyone else. A missing client
plugin falls back to a plain card.

Every view gets `EventViewProps<View>`:

| Prop                       | Meaning                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `event`                    | `EventSummary`: id, title, status, kind, players, teams, host, `wakeAt`, `attention`, `results`.                    |
| `view`                     | This device's view: the public view with its private part applied.                                                  |
| `viewer`                   | `{ role: 'host' \| 'player' \| 'viewer', participantId }`.                                                          |
| `participants`             | The tournament's participants (names, phones).                                                                      |
| `live`                     | The `broadcast` value when it is newer than `view` (only when the public view was too large); usually `null`.       |
| `refresh()`                | Fetches this device's view now, for example after the phone wakes.                                                  |
| `serverNow()`              | The server-aligned clock in ms. Use it for every countdown, never `Date.now()`.                                     |
| `dispatch(type, payload?)` | Sends an action; rejects with a message that can be shown as it is. Does nothing on the display and for spectators. |
| `busy`                     | An action is in flight.                                                                                             |

Optional screens:

- `ConfigForm` (`{ value, onChange }`): the event's options in the add-event form.
- `SetupView` (`SetupViewProps`: `setup`, `save(next)`, `library: { items, lists, add }`,
  `incomplete`, `checkedIn`): the host's setup panel. `save` runs `setup.validate` with
  `phase: 'save'`. `library.items` is the whole library, which can run to thousands of
  items: never draw one control per item. Offer the first `LIBRARY_PAGE` (50) matches with
  a search box, or a "Show more" button, using `matchesSearch` and `LIBRARY_PAGE` from
  `src/features/library/browse.ts` (Quiz Board's final question and Challenges' list of
  challenges to leave out do this).
- `LibraryItemForm` (`{ value, existing, lists, uploadFile, onSave }`): add and edit one
  item in the library area.
- `LibraryView` (`{ items, updateMany }`): list-level tools, such as Quiz Board's category
  counts and rename/merge.
- `ResultsView` (`{ event, recap, participants, display }`): shown for the most recently
  finished event, with `results.recap`.

Client types mirror the server's: keep a `types.ts` in the client folder describing the
view as the screens receive it (files arrive as `FileRef` from `src/lib/files.ts`).

**Helpers** shared by every type:

- `src/lib/countdown.ts`: `useCountdown(deadline, serverNow)` gives whole seconds left
  (null without a deadline, 0 once passed), updating on second boundaries;
  `secondsLeft` and `msToNextSecond` are the pure parts. It makes no server calls.
- `src/lib/sound.ts`: `unlockSound()` (call it inside a tap or key handler, such as the
  display's "tap to allow sound" or a player's first press), `soundUnlocked()`,
  `audioContext()` (one shared Web Audio context; generate tones with it, as
  `src/events/quiz-board/sounds.ts` does), `canVibrate()` and `vibrate(pattern)` (never
  rely on vibration).

**Platform rules for screens.** The app is served over plain HTTP on the home network, so
`crypto.subtle`, `crypto.randomUUID`, the async clipboard and wake locks are unavailable
(ESLint refuses them in `src/`). Screens must meet the accessibility targets: 16 px body
text, 44 px tap targets, 4.5:1 contrast, nothing drag-only on phones, and display text
readable from three metres. Phones sleep: refresh on `visibilitychange` (see
`src/events/quiz-board/useWake.ts`). Give every state words, not only colour or sound.

## 9. Testing

Run everything with the local stack up (`npm run start:local`) and, for the end-to-end
tests and the practice event, `ENABLE_TEST_EVENTS=1` in `supabase/functions/.env`.

**Unit tests** (`npm test`, Vitest with jsdom; files `tests/unit/**/*.test.ts`). Put the
type's tests in `tests/unit/<key>/`. Test the rules directly: they are pure functions.
Quiz Board and Challenges keep small builders (`tests/unit/<key>/builders.ts`: a roster,
a context at a fixed time, a helper that applies actions) and test each area (setup,
library, reduce, view, results). Test client helpers too (`client.test.ts`).

**Contract suite.** Add `tests/unit/<key>/contract.test.ts` calling
`describeEventPluginContract(plugin, fixture)` from `tests/contract/event-plugin.ts`, with
`{ config?, invalidConfigs, roster, now, play }` (`play` is a list of
`{ actor, action, at? }` that brings the event to a point where `results` works). It checks
identity and limits, config validation, a serialisable bounded state, projections for
every role, that `broadcast` holds only what the viewer may see, refusal of unknown and
onlooker actions, idempotent `@wake`, late join and leaving, whole-number results, and
`finishWarning`/`returnPlayer`. See `tests/unit/challenges/contract.test.ts`.

**Integration tests** (`npm run test:integration`, against the real stack; files
`tests/integration/*.test.ts`). Use `tests/integration/helpers.ts`: `tournamentWithPlayers`,
`createEvent`, `eventRoute` (start, setup, finish, cancel…), `eventAction`, `eventView`,
`tickEvent`, `snapshot`, `scores`, and `invoke` (with `libraryToken` for library routes).
Cover setup from the library, every action's permissions, the clocks via `tick`, results
in the score ledger, used items through finish and cancel, and **leak checks**: fetch the
view as the display (no credentials), as each player and as the host, and assert that
secrets appear only where allowed. Examples: `expectSecret` in
`tests/integration/quiz-board.test.ts`, "never holds an undealt challenge" in
`tests/integration/challenges.test.ts`, and "projects state for each role and never leaks
private answers" in `tests/integration/engine.test.ts`.

**End-to-end tests** (`npm run test:e2e`, Playwright against the running stack; the dev
server it starts builds in the practice event). Add `tests/e2e/<key>.spec.ts` using
`tests/e2e/harness.ts`: `createTournamentViaApi`, `openAdmin`, `openDisplay`,
`checkInPhone`, `openPlayer`, `joinByCode`, `uniqueName`, `libraryToken` and `api` to seed
library items (see `seedQuizLibrary` and `seedChallenges`; retire what you add). Play a
whole event with a host, a few phones and the display, and assert what the display and
phones must not show. Select by role and accessible name, which also keeps the screens
accessible.

**Accessibility audit.** Add a test to `tests/e2e/accessibility.spec.ts` that opens the
type's screens on a phone-sized window in each state and runs `audit(page)` (text size,
tap targets, contrast); see the Quiz Board and Challenges tests there.

**Checks before you finish:**

```text
npm run build
npm run lint
npm test
npm run test:integration
npm run test:e2e
deno check supabase/functions/game-nights/index.ts supabase/functions/library/index.ts supabase/functions/leaderboard/index.ts supabase/functions/profiles/index.ts
```

`deno check` needs Deno 2 installed; it type-checks the Edge Functions, including every
event type's rules, the way the Deno runtime sees them (`.ts` import extensions, no DOM).

## 10. Checklist

- [ ] The event has a specification stating: tie handling; kind, limits, host may play,
      phones needed, late join default; options, setup and item shapes; actions and who may
      do each; what each role sees and what is private; timers; points, maximum possible,
      team-to-player points, late joiners and leavers; the four screens.
- [ ] `supabase/functions/_shared/events/<key>/index.ts` exports the `EventPlugin`; one
      line added to the server registry.
- [ ] `src/events/<key>/index.ts` exports the `ClientEventPlugin` with the same key; one
      line added to the client registry.
- [ ] Nothing outside the two folders imports them or names the key (`npm run lint`
      passes; search for the key).
- [ ] `validateConfig` accepts its own output and `undefined`.
- [ ] Setup copies everything play needs; `incomplete` explains what is missing.
- [ ] `reduce` never mutates, checks the actor, and refuses with `EventError`.
- [ ] The viewer view is the same for every onlooker and holds nothing private; private
      data sits in its own top-level keys; the public view stays well under 32,000
      characters with a full roster.
- [ ] `@wake` is idempotent, system-only and checks `ctx.now`; `wakeAt` returns the
      earliest pending time or null.
- [ ] Nobody waits on players without a phone or who left.
- [ ] `usedItemIds` lists every item shown to anyone but the host.
- [ ] `results` gives whole-number tournament points with `possible`, and reports ties
      only with `ties: 'tiebreaker'`.
- [ ] Four screens (plus optional config, setup, library and results screens) meet the
      accessibility targets and use `serverNow` for countdowns.
- [ ] Unit tests, the contract suite, integration tests with leak checks, an end-to-end
      spec and an accessibility audit pass, together with build, lint and `deno check`.
- [ ] The README's library and event descriptions mention the new type.
