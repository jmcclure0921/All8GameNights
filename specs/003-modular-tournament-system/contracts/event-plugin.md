# Event Plugin Contract

An event type is two folders that share a `key`:

- a **server plugin** (rules) under `supabase/functions/_shared/events/<key>/`
- a **client plugin** (screens) under `src/events/<key>/`

Adding an event type means adding those folders and one line in each registry (`supabase/functions/_shared/events/registry.ts`, `src/events/registry.ts`). Nothing else in the codebase may reference a specific event type. This feature ships the registries with only the built-in `host-decides` tie-breaker; the practice event (server half in `supabase/functions/_shared/events/_practice/`, client half in `tests/fixtures/events/practice/`) is registered only when the test flag is set.

Every event type has its own specification, which must state everything marked **(event spec)** below.

## Server plugin

```ts
interface EventPlugin<Config, Setup, State, View, Item = never> {
  key: string; // stable, kebab-case; stored on events, score entries, and library items
  name: string;
  description: string;

  // Declarations (event spec)
  kind: 'individual' | 'team';
  minPlayers: number;
  maxPlayers: number;
  minTeams: number; // team events only
  maxTeams: number; // team events only; there is no per-team player limit
  role?: 'event' | 'tiebreaker'; // default 'event'; tie-breakers are offered only for breaking ties
  ties?: 'self' | 'tiebreaker'; // default 'self'; 'tiebreaker' permits results() to return unresolved
  hostCanPlay: boolean;
  needsPhones: boolean; // every player needs their own device
  defaultAllowLateJoin: boolean;
  defaultConfig: Config;

  validateConfig(input: unknown): Config;

  // Setup and library (optional; event spec)
  setup?: {
    initial(config: Config): Setup;
    // Called on every save (phase 'save') and once when the event is started (phase 'start').
    // changes: short messages for the host about anything altered. Throw EventError('SETUP_INCOMPLETE', reason) to refuse a start.
    validate(input: unknown, ctx: SetupContext<Item>): Promise<{ setup: Setup; changes: string[] }>;
    // Why the event cannot start yet, or null when ready.
    incomplete(setup: Setup): string | null;
  };
  library?: {
    // Throw to refuse. existing: every item of this type, including used and archived ones (e.g. to forbid duplicates).
    // previous: the item being edited and whether it has been used (e.g. to lock some fields of used items).
    validateItem(
      input: unknown,
      ctx: { existing: LibraryEntry<Item>[]; previous?: LibraryEntry<Item> },
    ): Item;
    // Optional. Column names for pasted bulk import; each pasted line becomes an object passed to validateItem.
    importColumns?: string[];
    // Short label shown in lists, e.g. the question text.
    describeItem(item: Item): string;
  };

  // Called once when play begins, with the fixed roster and named teams.
  init(roster: Roster, ctx: EventContext<Config, Setup>): State | Promise<State>;

  // A player joined a running event. For a team event player.teamId is already set.
  addPlayer(
    state: State,
    player: RosterPlayer,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;

  // A player left a running event (away, removed, or became host where hostCanPlay is false); the roster entry
  // has left: true and leftReason. The event must be able to continue.
  removePlayer(
    state: State,
    participantId: string,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;

  // Optional. A player who left as away has come back; their roster entry has left: false again.
  // Without this method a returning player stays out of the event.
  returnPlayer?(
    state: State,
    participantId: string,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;

  // Optional. A reason the host should think twice before finishing (for example, people who have not played).
  // The host can finish anyway. Use EventError('EVENT_NOT_READY') in results for a hard refusal.
  finishWarning?(state: State, roster: Roster): string | null;

  // Apply one action. Throw EventError('ACTION_NOT_ALLOWED' | 'INVALID_ACTION', message) to reject.
  reduce(
    state: State,
    action: EventAction,
    actor: Actor,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State | Promise<State>;

  // Optional. The next moment the event must change by itself, or null.
  wakeAt?(state: State): Date | null;

  // Optional. Who needs to do something on their phone right now, for the display banner.
  attention?(
    state: State,
    roster: Roster,
  ): { message: string; participantIds: string[]; teamIds?: string[]; deadline?: Date } | null;

  // What this viewer may see. The only way state leaves the server.
  view(state: State, viewer: Actor, roster: Roster, ctx: EventContext<Config, Setup>): View;

  // Optional. Public data delivered with the live update itself. Must contain only what the viewer projection contains.
  broadcast?(state: State, roster: Roster): unknown;

  // Optional. Library items used so far; called when an event is cancelled so they are still recorded.
  usedItemIds?(state: State): string[];

  // Final results. Throw EventError('EVENT_NOT_READY', message) if it cannot finish yet.
  // tieBreaks holds the outcome of each tie previously reported as unresolved.
  results(
    state: State,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
    tieBreaks?: TieBreak[],
  ): EventResults;
}

interface EventResults {
  players: Record<string, { points: number; possible: number | null }>; // null = no natural maximum
  teams?: Record<string, number>; // team events: this event's team scores, used for ranking
  teamLabels?: Record<string, string>; // optional text shown in place of the number, e.g. "3 of 5"
  usedItemIds?: string[]; // library items this event used
  // Ties that matter, as groups of team ids (team events) or participant ids. When present, nothing is recorded yet:
  // the platform runs the tie-breaker step and calls results again with tieBreaks.
  unresolved?: { place: number; ids: string[] }[];
  // Optional public summary (for example a winner and highlights) stored with the results and shown by ResultsView.
  recap?: unknown;
  // Tie-breaker event types only: entrants from first to last; entrants in the same inner array are still level.
  order?: string[][];
}

interface TieBreak {
  ids: string[]; // the group that was reported
  order: string[][]; // a single inner array holding every id means the host let the tie stand
}

type Actor =
  | { role: 'host'; participantId: string | null } // whoever hosts now; participantId set when also playing
  | { role: 'player'; participantId: string }
  | { role: 'viewer'; participantId: string | null } // spectator, display, a player not in the event, or the admin while someone else hosts
  | { role: 'system' }; // the engine, for '@wake' only

interface Roster {
  players: RosterPlayer[]; // { participantId, displayName, teamId, joinedLate, hasDevice, left, leftReason?: 'away' | 'removed' | 'host' }
  teams: { id: string; name: string }[];
}

interface EventAction {
  type: string;
  payload: unknown;
}

interface EventContext<Config, Setup> {
  config: Config;
  setup: Setup;
  now: Date; // server time; store deadlines, not durations
  random(): number; // [0, 1); injected so rules are testable
}

interface LibraryEntry<Item> {
  id: string;
  item: Item;
  used: boolean;
  archived: boolean;
  usage: { gameNightId: string; usedAt: string }[];
}

interface SetupContext<Item> {
  phase: 'save' | 'start';
  random(): number;
  // This event type's own library only.
  library: {
    list(): Promise<LibraryEntry<Item>[]>;
    get(ids: string[]): Promise<LibraryEntry<Item>[]>;
  };
}
```

### Guarantees the engine gives a plugin

- `init` runs only after limits are satisfied, setup is complete, every player is on a team (team events), and every team has its final name. Team forming, naming, and the reveal are the engine's business.
- Individual events receive no teams. Team events receive at least `minTeams` teams taking part, each with at least one player; sizes may be uneven. A fixed team with nobody present is not in the roster for that event.
- Team ids are stable for the life of a team set, so with fixed teams the same ids recur across events. A plugin must not keep data about a team outside its own state.
- Actions are applied strictly one at a time per event, in the order the server received them. A repeated `idempotencyKey` returns the earlier outcome without calling `reduce`.
- The host can change during an event; the current host arrives as the actor on each call.
- If `wakeAt` returns a time, the engine delivers `{ type: '@wake' }` from the system actor shortly after it passes, at most once per returned time, provided a device is viewing the tournament.
- `results` is called at finish, and again after tie-breaks. Player points go to the score ledger with their `possible`; where `possible` is null the engine substitutes the highest points in the event. Players who left keep what `results` gives them; players barred as host get nothing. `usedItemIds` are recorded as used in this tournament. On cancel, `results` is not called; the plugin's `usedItemIds(state)`, if present, is recorded instead.
- `setup.validate` is called when setup is saved and again when the event is started, with the saved setup as input, or `setup.initial(config)` if setup was never saved; what it returns is stored, and the host is shown a summary if it differs.
- A tie-breaker receives a roster holding only the tied entrants' players, takes its `kind` from the event it settles, and must return `order`; any points it returns are ignored. An event with `ties: 'tiebreaker'` must return final results, without `unresolved`, once every reported group has a `TieBreak`.
- Every change to an event's state increases its `version` and sends a realtime message for that event. A call that returns the state unchanged (compared by value) changes no version and sends nothing. `broadcast`, if present, is called after every change, including `@wake`, `addPlayer`, and `removePlayer`, and its value rides on that message.
- A player missing from `results.players` receives no score entry and the event does not count toward their points possible.
- Pasted import lines are split on the vertical bar into `importColumns`, trimmed, with the last column taking the rest of the line; throw `EventError('ITEM_REFUSED', reason)` from `validateItem` for a duplicate and anything else for an invalid line.
- Idempotent replays re-project the current state for the caller; outcomes are never stored per role.
- A player marked `left` is still a member of their team for the purposes of `view`.
- Library item data refers to an uploaded file as `{ "$file": "<fileId>" }`, so the platform can find references. A view may contain the same marker for a file attached to one of the event's items; the platform replaces it with `{ "fileId", "url" }` for that caller, where `url` stays valid for several hours and is stable across refetches, so clients key playback on `fileId`. A file never referenced in a caller's view is never released to that caller.
- Library contents reach a plugin only through `SetupContext` during setup. Anything needed during play must be copied into `setup` or `state`.

### Rules for plugins

- State, setup, and library items are JSON-serializable. State should stay under 64 KB.
- No I/O except through the contexts. No reading other events, other libraries, or the ledger.
- Anything returned by `view` for a viewer is visible to that viewer. The `viewer` projection is also what the shared screen and spectators receive, so it must contain everything they need and nothing the room should not see.
- A plugin never writes scores and never knows who the tournament admin is. "Admin-only" does not exist inside a plugin; there is only host-only.
- `@wake` must be idempotent and re-check `ctx.now`.
- Events that need every player to act must not wait on players with `hasDevice: false` or `left: true`.
- A team event decides in `results` how team points become player points and what a late joiner or early leaver receives.

## Client plugin

```ts
interface ClientEventPlugin<View = unknown, Config = unknown, Setup = unknown, Item = unknown> {
  key: string;
  HostView: ComponentType<EventViewProps<View>>;
  PlayerView: ComponentType<EventViewProps<View>>;
  DisplayView: ComponentType<EventViewProps<View>>; // shared screen: large, landscape, no controls
  SpectatorView: ComponentType<EventViewProps<View>>; // phone-sized, read-only
  ConfigForm?: ComponentType<{ value: Config; onChange(next: Config): void }>;
  SetupView?: ComponentType<SetupViewProps<Setup, Item>>;
  LibraryItemForm?: ComponentType<{
    value: Item | null;
    existing: LibraryEntry<Item>[];
    uploadFile(file: File): Promise<{ fileId: string }>; // identical files return the same id
    onSave(item: Item): Promise<void>;
  }>;
  // Optional list-level tools for the library area (for example rename or merge a category).
  LibraryView?: ComponentType<{
    items: LibraryEntry<Item>[];
    updateMany(changes: { id: string; item: Item }[]): Promise<void>;
  }>;
  // Optional. Shown for the most recently finished event until the host dismisses it; receives results.recap.
  ResultsView?: ComponentType<{
    event: EventSummary;
    recap: unknown;
    participants: Participant[];
    display: boolean;
  }>;
}

interface EventViewProps<View> {
  event: EventSummary; // id, title, status, kind, players, teams, host
  view: View; // projection for this viewer
  viewer: { role: 'host' | 'player' | 'viewer'; participantId: string | null };
  participants: Participant[];
  live: unknown | null; // latest broadcast value, which may be newer than view
  refresh(): Promise<void>; // fetch this viewer's projection now (e.g. on waking)
  serverNow(): number; // server-aligned clock in ms; use for every countdown
  dispatch(type: string, payload?: unknown): Promise<void>; // rejects with a displayable message
  busy: boolean;
}

interface SetupViewProps<Setup, Item> {
  setup: Setup;
  save(next: Setup): Promise<void>;
  library: { items: LibraryEntry<Item>[]; add(item: Item): Promise<void> }; // entries include usage history
  incomplete: string | null;
  checkedIn: number; // players currently checked in to the tournament
}
```

The platform picks the component from the viewer's role, whether they are in the event, and whether the app is in display mode. `DisplayView` and `SpectatorView` both receive the viewer projection and `dispatch` does nothing. A missing client plugin falls back to a plain card with the event's name, players, teams, and status.

Screens must meet the platform's accessibility targets (FR-085): 16 px body text, 44 px tap targets, 4.5:1 contrast, nothing drag-only on phones; display screens readable from three metres.

## What each event specification must state

- Whether it settles ties itself or uses a tie-breaker, and which ties matter.
- Kind, player and team limits, whether the host may play, whether phones are needed, default late join.
- Options, and setup and library item shapes if any.
- Host and player actions and who may perform each.
- What each role sees, and explicitly what is host-only or private.
- Timers, and what happens when they end.
- How points are earned, the maximum possible per player (or that there is none), how team points become player points, and what late joiners and leavers receive.
- The four screens.

## The practice event (test fixture)

Key `practice`, registered in two forms (`practice` individual, `practice-team` team) from one implementation. A short round of questions drawn from its library in setup: each player answers privately on their phone before a deadline (`wakeAt`), the host sees all answers, the viewer projection shows only who has answered, phoneless players are skipped, results give one point per correct answer with a known maximum. It exists to exercise every method above and is never listed for admins.

## The built-in tie-breaker

Key `host-decides`, `role: 'tiebreaker'`. The host sees the tied teams or players and puts them in order, or marks them level; everyone else sees who is tied and then the outcome. It has no options, setup, library, or timers.

## As built: changes made during the build

These were added while building the platform and the first two events. Where they differ from the text above, this section is what the code does.

- **Views and live messages**: `view` is called for every audience after each change. The viewer-level (public) view must not depend on who is looking; every device merges it with its own private view. The live message carries `version`, the public view (`public`), the audiences whose private view changed (`changed`), `since`, and `reload`. `broadcast` is only a fallback, used when the public view is over 32,000 characters. Message pacing is set by the `LIVE_BUDGET_*` configuration values.
- **Used items**: `usedItemIds` is read after every change and new ids are recorded at once, not only at finish or cancel. An id never leaves the list on undo.
- **Name lists beside a library type**: `library.lists?: { key, name, maxLength? }[]`, with `library.listNames?(item)` and `library.renameListName?(item, list, from, to)`. `validateItem`'s context gains `lists`; setup gets `SetupContext.library.lists()`; `SetupViewProps.library.lists` and a `lists` prop on `LibraryItemForm` on the client. Names are added, renamed (merged when the new name exists) or removed through `POST library/{type}/lists/{list}`; a name still used by any item cannot be removed.
- **Server helpers**: `earliestWake` (several clocks in one event), `itemsUsingFile`, `fileIdsIn`.
- **Client helpers**: `src/lib/sound.ts` (sound unlock on phones and the display, vibration where the device supports it) and `src/lib/countdown.ts` (local countdowns from server deadlines).
- **Limits**: an event type may allow up to 200 players.
