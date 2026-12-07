# Adding an event type

An event type is two folders that share a `key`, plus one line in each registry. Nothing
else in the codebase may refer to a specific event type; an ESLint rule enforces this.

| Half    | Folder                                     | Registry                                        |
| ------- | ------------------------------------------ | ----------------------------------------------- |
| Rules   | `supabase/functions/_shared/events/<key>/` | `supabase/functions/_shared/events/registry.ts` |
| Screens | `src/events/<key>/`                        | `src/events/registry.ts`                        |

The full contract is in
`specs/003-modular-tournament-system/contracts/event-plugin.md`. The practice event
(`supabase/functions/_shared/events/_practice/` and `tests/fixtures/events/practice/`) is a
small, complete example; it is registered only when the test flag is set.

## Before writing code: the event's specification

Every event type has its own specification, which must state:

- Whether it settles ties itself or uses a tie-breaker, and which ties matter.
- Its kind (individual or team), player limits, team limits for team events, whether the
  host may play, whether every player needs a phone, and whether late arrivals may join by
  default.
- Its options, and its setup and library item shapes if it has any.
- The host and player actions, and who may perform each.
- What each role sees, and explicitly what is host-only or private to one player.
- Its timers, and what happens when each ends.
- How points are earned, the most a player could earn (or that there is no natural
  maximum), how team points become player points, and what late joiners and players who
  leave receive.
- Its four screens: host, player, shared display, and phone spectator.

## The rules (server plugin)

Export an object implementing `EventPlugin` from
`supabase/functions/_shared/events/types.ts`:

1. **Declarations**: `key` (kebab-case, never changed once used), `name`, `description`,
   `kind`, `minPlayers`, `maxPlayers`, `minTeams`, `maxTeams`, `hostCanPlay`,
   `needsPhones`, `defaultAllowLateJoin`, and `defaultConfig`.
2. **`validateConfig(input)`** returns clean options or throws
   `EventError('VALIDATION_ERROR', message)`. It must accept its own output unchanged.
3. **`init(roster, ctx)`** builds the starting state. Store deadlines (`ctx.now` plus a
   duration), never durations, and use `ctx.random()` rather than `Math.random()`.
4. **`reduce(state, action, actor, roster, ctx)`** applies one action and returns the next
   state without changing the one it was given. Throw `EventError('ACTION_NOT_ALLOWED')`
   when this actor may not do it and `EventError('INVALID_ACTION')` when the action makes
   no sense now. Returning a state equal by value means "nothing changed": no version, no
   live message.
5. **`wakeAt(state)`** (optional) returns the next moment the event must change by itself.
   The engine then delivers `{ type: '@wake' }` from the `system` actor once that moment
   has passed. Handling `@wake` must be idempotent and must check `ctx.now` itself.
6. **`addPlayer` and `removePlayer`** keep the event going when someone arrives late or
   leaves. Never wait for players with `hasDevice: false` or `left: true`.
7. **`view(state, viewer, roster, ctx)`** is the only way state leaves the server. The
   `viewer` projection is also what the shared display and spectators get, so it must hold
   nothing private. There is no "admin" inside a plugin, only the host.
8. **`broadcast(state, roster)`** (optional) is public data sent with each live update so
   screens can react before refetching. It must contain only what the viewer projection
   contains.
9. **`attention(state, roster)`** (optional) names who must act on their phone now, for
   the display banner.
10. **`results(state, roster, ctx)`** returns each player's `points` and `possible` (or
    `null` when there is no natural maximum; the engine then uses the highest score in the
    event), team scores for team events, and an optional public `recap`. Throw
    `EventError('EVENT_NOT_READY')` when the event cannot finish yet. A plugin never writes
    scores itself.

Plugins do no input or output of their own: everything they need arrives through the
roster and the contexts, and state stays JSON-serialisable and under 64 KB.

## The screens (client plugin)

Export a `ClientEventPlugin` from `src/events/types.ts` with `HostView`, `PlayerView`,
`DisplayView`, and `SpectatorView`, and optionally `ConfigForm`, `SetupView`, and
`ResultsView`. Each view receives `EventViewProps`:

- `view`: the projection for this device's role; `live`: a newer public broadcast value,
  when there is one.
- `dispatch(type, payload)`: sends an action and rejects with a message you can show.
- `serverNow()`: the server-aligned clock; use it for every countdown.
- `refresh()`: fetch this device's projection now.

Screens must meet the accessibility targets: 16 px body text, 44 px tap targets, 4.5:1
contrast, nothing drag-only on phones, and display screens readable from three metres.

## Registering and testing

1. Add one line to each registry.
2. Run the plugin contract suite against the new type: add a test under `tests/contract/`
   that calls `describeEventPluginContract(plugin, fixture)` from
   `tests/contract/event-plugin.ts` with a valid roster, some invalid options, and a short
   script of actions that brings the event to a point where it can finish.
3. Unit-test the rules in `tests/unit/`, and add integration and end-to-end coverage for
   anything the specification calls out (secrecy, timers, scoring).
