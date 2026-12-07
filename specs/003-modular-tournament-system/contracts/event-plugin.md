# Event Plugin Contract

An event type is two folders that share a `key`:

- `supabase/functions/_shared/events/<key>/` exports a **server plugin** (rules).
- `src/events/<key>/` exports a **client plugin** (screens).

Adding an event type means adding those folders and one line in each registry (`supabase/functions/_shared/events/registry.ts`, `src/events/registry.ts`). Nothing else in the codebase may reference a specific event type.

## Server plugin

```ts
interface EventPlugin<Config, State, View> {
  key: string; // stable, kebab-case; stored on events and score entries
  name: string;
  description: string;
  minPlayers: number;
  maxPlayers: number;
  kind: 'individual' | 'team'; // an event type is one or the other
  minTeams: number; // team events only; ignored (treated as 0) for individual events
  maxTeams: number; // team events only. There is no per-team player limit.
  adminCanPlay: boolean;
  defaultAllowLateJoin: boolean;
  defaultConfig: Config;

  // Throw EventError('VALIDATION_ERROR', message) for bad options.
  validateConfig(input: unknown): Config;

  // Called once at start with the fixed roster and teams.
  init(roster: Roster, config: Config, ctx: EventContext): State | Promise<State>;

  // Called when a player is added to a running event (late join enabled).
  // For a team event the admin has already placed the player; player.teamId is set.
  addPlayer(state: State, player: RosterPlayer, roster: Roster, ctx: EventContext): State;

  // Apply one action. Must be deterministic given its inputs.
  // Throw EventError('ACTION_NOT_ALLOWED' | 'INVALID_ACTION', message) to reject.
  reduce(
    state: State,
    action: EventAction,
    actor: Actor,
    roster: Roster,
    ctx: EventContext,
  ): State | Promise<State>;

  // What this viewer may see. The only way state leaves the server.
  view(state: State, viewer: Actor, roster: Roster, ctx: EventContext): View;

  // Final score per roster player. Throw EventError('EVENT_NOT_READY', message) if not finishable.
  results(state: State, roster: Roster): EventResults;
}

interface EventResults {
  players: Record<string /* participantId */, number>; // written to the score ledger
  teams?: Record<string /* teamId */, number>; // team events: this event's team ranking only
}

type Actor =
  | { role: 'admin'; participantId: string | null } // participantId set when the admin opted in
  | { role: 'player'; participantId: string } // a checked-in player in this event
  | { role: 'viewer'; participantId: string | null }; // spectator, or a player not in this event

interface Roster {
  players: RosterPlayer[]; // { participantId, displayName, teamId, joinedLate, isAdmin }
  teams: { id: string; name: string }[];
}

interface EventAction {
  type: string;
  payload: unknown;
}

interface EventContext {
  now: Date; // server time; store deadlines, not durations remaining
  random(): number; // [0, 1); injected so rules are testable
  catalog: {
    // read-only shared content
    challenges(): Promise<{ id: string; name: string; instructions: string }[]>;
  };
}
```

### Guarantees the engine gives a plugin

- `init` runs only after player and team limits are satisfied, every player is on a team, and every team has its final name. Team forming, fixed or random teams, and the naming vote are handled by the engine; a plugin never sees an unnamed or incomplete team.
- Team ids are stable for the life of a team set, so with fixed teams the same ids appear in every team event of the tournament. Plugins must not store data against a team beyond their own event state.
- `reduce` is never called for a non-active event or by an actor who is not the admin, a roster player, or a viewer the plugin chooses to allow (viewers are rejected before `reduce` unless the plugin opts in).
- Actions are applied one at a time per event: the engine saves with a version check and re-runs `reduce` on the latest state if another action landed first.
- A repeated `idempotencyKey` returns the earlier outcome without calling `reduce` again.
- `results` is called once, at finish. `players` is written to the score ledger atomically with the status change; missing players receive 0 and unknown ids are an engine error. `teams` is stored with the event and shown in the event list and on the display for that event; it never feeds a tournament-wide ranking.
- Individual events always receive a roster with no teams. Team events always receive at least `minTeams` teams, each with at least one player; team sizes may be uneven and are not capped.

### Rules for plugins

- State must be JSON-serializable and should stay small (target under 64 KB).
- No I/O except through `ctx`. No reading other events or the ledger.
- Never rely on the client to hide data: anything returned by `view` for a viewer is visible to that viewer.
- A plugin may not write scores; it only returns `results`.
- A team event decides how team points become player points inside `results`.

## Client plugin

```ts
interface ClientEventPlugin<View = unknown, Config = unknown> {
  key: string;
  AdminView: ComponentType<EventViewProps<View>>;
  PlayerView: ComponentType<EventViewProps<View>>;
  DisplayView: ComponentType<EventViewProps<View>>; // shared screen: large format, no controls
  SpectatorView?: ComponentType<EventViewProps<View>>; // read-only on a phone; defaults to DisplayView // read-only
  ConfigForm?: ComponentType<{ value: Config; onChange(next: Config): void }>;
}

interface EventViewProps<View> {
  event: EventSummary; // id, title, status, players, teams, version
  view: View; // projection for this viewer
  viewer: { role: 'admin' | 'player' | 'viewer'; participantId: string | null };
  participants: Participant[]; // names for display
  dispatch(type: string, payload?: unknown): Promise<void>; // posts an event action
  busy: boolean;
}
```

The tournament page picks the component by `viewer.role`, whether the viewer is in the event roster, and whether the app was opened in display mode. If the client has no plugin for an event's `typeKey` (type removed or app out of date), a generic read-only card is shown.

### Display view

- `DisplayView` receives the **viewer** projection: the same data a spectator gets. There is no display-only data, so a plugin's `view` for `role: 'viewer'` must contain everything the shared screen needs (for Jeopardy: the board, the revealed clue, who buzzed, scores) and nothing the room should not see (the answer, until the admin reveals it).
- `dispatch` is a no-op in display mode; the component must not render controls.
- Design for a large landscape screen read from a distance. The shell supplies the tournament header and handles the lobby, between-event standings, and final results; the plugin fills the rest.

## Event types in this feature

### `timed-challenge`

- Kind: individual. Limits: 1-64 players, admin may play, late join on by default.
- Config: `{ pointsPerCompletedChallenge: number }` (default 0, meaning the admin scores separately).
- Admin actions: `draw { participantId }`, `timer { participantId, action: start|pause|resume|reset|finish, durationSeconds? }`, `markCompleted { participantId, roundId, completed }`.
- Player actions: none (read-only view of their own challenge and timer first, then others').
- Display: every player's current challenge and countdown in a grid.
- Rules preserved from feature 002: a challenge is drawn at most once per event; one unfinished round per player; reset does not finish a round; timers are independent and stored as deadlines.
- Results: completed rounds × `pointsPerCompletedChallenge`.

### `score-round`

- Kind: team. Limits: 2-64 players, 2-8 teams, admin may play, late join on by default.
- Config: `{ presets: number[] }` (default `[1, 5, 10]`).
- Admin actions: `award { targetType: 'team' | 'player', targetId, points }` (non-zero integer, |points| ≤ 10,000), `undo`.
- Player actions: none.
- Late join: a late player starts at 0 on the team the admin placed them on.
- Display: team ranking and player scores for the round, largest first. This is the only place team rankings appear.
- Results: `players` is each player's own points plus their team's points; `teams` is each team's points.
