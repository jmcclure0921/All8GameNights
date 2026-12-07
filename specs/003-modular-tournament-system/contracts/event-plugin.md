# Event Plugin Contract

An event type is two folders that share a `key`:

- a **server plugin** (rules) under `supabase/functions/_shared/events/<key>/`
- a **client plugin** (screens) under `src/events/<key>/`

Adding an event type means adding those folders and one line in each registry (`supabase/functions/_shared/events/registry.ts`, `src/events/registry.ts`). Nothing else in the codebase may reference a specific event type. This feature ships both registries empty; the practice event under `tests/fixtures/events/practice/` is registered only when the test flag is set.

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
  hostCanPlay: boolean;
  needsPhones: boolean; // every player needs their own device
  defaultAllowLateJoin: boolean;
  defaultConfig: Config;

  validateConfig(input: unknown): Config;

  // Setup and library (optional; event spec)
  setup?: {
    initial(config: Config): Setup;
    validate(input: unknown, ctx: SetupContext<Item>): Promise<Setup>;
    // Why the event cannot start yet, or null when ready.
    incomplete(setup: Setup): string | null;
  };
  library?: {
    // existing: every item of this type, including used and archived ones. Throw to refuse (e.g. a duplicate).
    validateItem(input: unknown, existing: { id: string; item: Item; used: boolean }[]): Item;
    // When true, the platform refuses edits to items that have been used.
    lockUsedItems?: boolean;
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

  // A player left a running event (away, removed, or became host where hostCanPlay is false).
  // The event must be able to continue.
  removePlayer(
    state: State,
    participantId: string,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;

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
  ): { message: string; participantIds: string[]; deadline?: Date } | null;

  // What this viewer may see. The only way state leaves the server.
  view(state: State, viewer: Actor, roster: Roster, ctx: EventContext<Config, Setup>): View;

  // Optional. Library items used so far; called when an event is cancelled so they are still recorded.
  usedItemIds?(state: State): string[];

  // Final results. Throw EventError('EVENT_NOT_READY', message) if it cannot finish yet.
  results(state: State, roster: Roster, ctx: EventContext<Config, Setup>): EventResults;
}

interface EventResults {
  players: Record<string, { points: number; possible: number | null }>; // null = no natural maximum
  teams?: Record<string, number>; // team events: this event's team scores
  usedItemIds?: string[]; // library items this event used
}

type Actor =
  | { role: 'host'; participantId: string | null } // whoever hosts now; participantId set when also playing
  | { role: 'player'; participantId: string }
  | { role: 'viewer'; participantId: string | null } // spectator, display, a player not in the event, or the admin while someone else hosts
  | { role: 'system' }; // the engine, for '@wake' only

interface Roster {
  players: RosterPlayer[]; // { participantId, displayName, teamId, joinedLate, hasDevice, left }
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

interface SetupContext<Item> {
  // This event type's own library only.
  library: {
    list(): Promise<{ id: string; item: Item; usage: { gameNightId: string; usedAt: string }[] }[]>;
    get(ids: string[]): Promise<{ id: string; item: Item }[]>;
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
- `results` is called once, at finish. Player points go to the score ledger with their `possible`; where `possible` is null the engine substitutes the highest points in the event. Players who left keep what `results` gives them; players barred as host get nothing. `usedItemIds` are recorded as used in this tournament. On cancel, `results` is not called; the plugin's `usedItemIds(state)`, if present, is recorded instead.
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
  LibraryItemForm?: ComponentType<{ value: Item | null; onSave(item: Item): Promise<void> }>;
}

interface EventViewProps<View> {
  event: EventSummary; // id, title, status, kind, players, teams, host
  view: View; // projection for this viewer
  viewer: { role: 'host' | 'player' | 'viewer'; participantId: string | null };
  participants: Participant[];
  serverNow(): number; // server-aligned clock in ms; use for every countdown
  dispatch(type: string, payload?: unknown): Promise<void>; // rejects with a displayable message
  busy: boolean;
}

interface SetupViewProps<Setup, Item> {
  setup: Setup;
  save(next: Setup): Promise<void>;
  library: { items: LibraryEntry<Item>[]; add(item: Item): Promise<void> }; // entries include usage history
  incomplete: string | null;
}
```

The platform picks the component from the viewer's role, whether they are in the event, and whether the app is in display mode. `DisplayView` and `SpectatorView` both receive the viewer projection and `dispatch` does nothing. A missing client plugin falls back to a plain card with the event's name, players, teams, and status.

Screens must meet the platform's accessibility targets (FR-085): 16 px body text, 44 px tap targets, 4.5:1 contrast, nothing drag-only on phones; display screens readable from three metres.

## What each event specification must state

- Kind, player and team limits, whether the host may play, whether phones are needed, default late join.
- Options, and setup and library item shapes if any.
- Host and player actions and who may perform each.
- What each role sees, and explicitly what is host-only or private.
- Timers, and what happens when they end.
- How points are earned, the maximum possible per player (or that there is none), how team points become player points, and what late joiners and leavers receive.
- The four screens.

## The practice event (test fixture)

Key `practice`, registered in two forms (`practice` individual, `practice-team` team) from one implementation. A short round of questions drawn from its library in setup: each player answers privately on their phone before a deadline (`wakeAt`), the host sees all answers, the viewer projection shows only who has answered, phoneless players are skipped, results give one point per correct answer with a known maximum. It exists to exercise every method above and is never listed for admins.
