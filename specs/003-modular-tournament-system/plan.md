# Implementation Plan: Modular Tournament System

**Branch**: `003-modular-tournament-system` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/003-modular-tournament-system/spec.md`

## Summary

Turn the single-activity game night into a tournament made of pluggable events. Add persistent profiles with QR check-in and device-bound player tokens, a score ledger that replaces the mutable score column as the source of truth, a generic event engine (one table, one action endpoint, per-role state projection) with event types supplied as self-contained plugins, and an all-time Hall of Fame. The existing challenge-and-timer activity is re-homed as the first plugin and an admin-awarded "score round" is the second, so the plugin contract is proven by two different events before richer ones are built.

## Technical Context

**Language/Version**: TypeScript 5.8; React 19; Deno Edge Functions; PostgreSQL (Supabase)

**Primary Dependencies**: Existing Vite/React frontend, Supabase Postgres, Realtime, and Edge Functions. One new frontend dependency for rendering the QR code (candidate: `qrcode`; confirm maintenance, license, and current API when the task is implemented). No router library: the app reads the join code from a URL query parameter.

**Storage**: Supabase Postgres. One additive migration introducing profiles, player tokens, score entries, events, event players, team sets, and team-name votes, with backfill from existing participants. Browser local storage holds the admin capability, the player token per tournament, and the remembered profile.

**Testing**: Vitest unit tests for plugin rules and pure helpers, local Supabase integration tests for database functions and Edge Function handlers, Playwright end-to-end flows against the mock backend, TypeScript build, and ESLint.

**Target Platform**: Modern mobile and desktop browsers; phones are the primary player device. The app and a local Supabase stack run on a machine on the organiser's home network and are reached by its LAN address over plain HTTP; nothing is exposed to the internet. Hosted Supabase remains possible but is not the target.

**LAN consequences**: Pages served over plain HTTP from a LAN address are not a secure browser context, so Web Crypto's `subtle` API, the Screen Wake Lock API, and clipboard writes are unavailable on phones. Token hashing must use a bundled SHA-256 implementation (random values are still available), copy-link buttons need a fallback, and keeping phones awake is not possible without HTTPS. The join QR must encode the LAN address the admin is using; the admin screen warns when it was opened as `localhost`. Latency on a LAN is a few milliseconds, which is what makes buzzer-style events practical.

**Project Type**: Single web application with server-side Edge Functions and a relational database.

**Performance Goals**: 95% of accepted event actions and score changes visible to connected viewers within one second; QR scan to roster in under 30 seconds.

**Constraints**: Keep the existing admin capability and six-digit join code. Never deliver admin-only or other players' private event state to a device. All score changes go through the ledger. Completed tournaments are immutable. Existing completed results must survive the migration. No privileged credentials in the browser. Event state changes must be serialized per event.

**Scale/Scope**: One friend group per deployment; tens of players per tournament, a handful of events per tournament, low hundreds of profiles overall. Two event types ship with this feature.

## Constitution Check

| Principle                          | Plan check                                                                                                                                                                                                                                                                                                                                                                                                                         | Status                                |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Maintainable, Modular Architecture | Event types are isolated behind one narrow contract on the server and one on the client. Shared code never branches on a specific event type; the only shared edit to add an event is one registry line per side. Scoring, check-in, and Hall of Fame are separate modules with their own handlers.                                                                                                                                | Pass                                  |
| Secure by Design                   | Three trust levels enforced at the Edge Function boundary: admin capability, per-player device token, and anonymous join-code viewer. Tokens are stored hashed and compared in constant time. The public score endpoint is removed. Event state is projected per viewer on the server so private data never reaches other devices. Check-in and profile search are rate-limited. Threat review is in [research.md](./research.md). | Pass with documented product tradeoff |
| Verifiable Quality                 | Plugin rules are pure functions with unit tests. Integration tests cover check-in races, ledger totals, event lifecycle, limits, late join, role projection, and completed-tournament rejection. End-to-end tests cover check-in, running both event types, and the Hall of Fame.                                                                                                                                                  | Pass                                  |
| Stable Integration Contracts       | [contracts/tournament-api.md](./contracts/tournament-api.md) and [contracts/event-plugin.md](./contracts/event-plugin.md) define the HTTP and plugin contracts. Three endpoint groups are removed (public score, tournament-wide teams, challenge draw/timer); the bundled frontend is their only consumer and ships in the same change. Migration guidance is in [data-model.md](./data-model.md).                                | Pass with coordinated breaking change |
| Operational Readiness              | Stable error codes for every rejection; save failures surfaced in the UI; snapshot refetch on reconnect remains the recovery path; event state carries a version so lost or conflicting updates are detectable.                                                                                                                                                                                                                    | Pass                                  |

Selecting a previous profile at check-in is not identity verification. This is a user-selected casual-play tradeoff, bounded by one active check-in per profile per tournament, the admin release control, and rate limits.

## Project Structure

### Documentation (this feature)

```text
specs/003-modular-tournament-system/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── tournament-api.md
│   └── event-plugin.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── app/                      # shell, join-link handling, page selection
├── lib/                      # api client, config, device identity storage
├── features/
│   ├── tournament/           # tournament page, admin event list, roster (from game-night/)
│   ├── check-in/             # QR display, check-in screen, profile picker
│   ├── teams/                # team forming, placement, naming vote
│   ├── display/              # shared-screen shell: lobby, event display, final results
│   ├── scoring/              # standings, per-player breakdown, admin adjustment
│   └── history/              # Hall of Fame: tournaments, all-time, event records
└── events/
    ├── registry.ts           # the one client-side list of event types
    ├── types.ts              # client plugin contract
    ├── timed-challenge/      # HostView, PlayerView, DisplayView
    └── score-round/

supabase/
├── functions/
│   ├── _shared/
│   │   ├── game-night-auth.ts   # admin, player, and viewer resolution
│   │   └── events/
│   │       ├── registry.ts      # the one server-side list of event types
│   │       ├── types.ts         # server plugin contract
│   │       ├── engine.ts        # start, act, finish, cancel, project
│   │       ├── timed-challenge/
│   │       └── score-round/
│   ├── game-nights/             # tournament, check-in, events, scores handlers
│   └── leaderboard/             # Hall of Fame
└── migrations/
    └── 006_modular_tournaments.sql

tests/
├── unit/                     # plugin rules, ledger and standings helpers
├── integration/              # check-in, ledger, event engine, Hall of Fame
└── e2e/                      # check-in, run tournament, Hall of Fame
```

**Structure Decision**: Keep the single React application and Supabase project. Keep the `game_nights` table and the `game-nights` function path as the tournament's storage and API root so existing data, join codes, and deployments continue to work; "tournament" is the product term. Event types live in their own folders on each side and are reached only through the two registries.

## Implementation Decisions

- **Identity**: Check-in creates a tournament player (the existing `participants` row, now linked to a profile). The device generates its own high-entropy player token and sends only the hash, so a retried check-in is naturally idempotent and no token is ever stored or returned in plaintext. The token is sent in a dedicated header so it can accompany the admin capability on the same device. A rejected token is discarded by the client, which falls back to viewer or check-in.
- **Remembering devices**: The browser stores the admin capability and player token per tournament, and the last profile used. A later tournament offers that profile for one-tap check-in.
- **Join link**: The QR encodes the app URL with the join code as a query parameter. No server routing or hosting fallback is required.
- **Ledger**: `score_entries` is the source of truth. `participants.score` remains as a trigger-maintained total so existing readers and constraints keep working. Existing non-zero scores are backfilled as one legacy entry each.
- **Events**: One `events` table holds type key, options, status, late-join flag, versioned JSON state, and results. No per-event-type tables or endpoints. The timed-challenge plugin reads the existing `challenges` catalogue through the engine context.
- **Engine**: A single action endpoint runs load, authorize, plugin rule, and save inside one database transaction holding the event's row lock, so actions are applied strictly in arrival order with nothing lost. Edge Functions use a direct Postgres connection for this path (confirm the current recommended driver and pooling mode for Supabase Edge Functions before implementing). Finishing an event writes its ledger entries and locks the event in the same way.
- **Time**: There is no scheduler. Every snapshot carries the server's time and each event's next `wakeAt`; every connected client calls a `tick` endpoint when it passes and the server, using its own clock, applies whatever is due exactly once. Clients derive a clock offset from the snapshot and use it for all countdowns.
- **Event host**: `events.host_participant_id` names a delegated host; null means the admin. Host resolution happens in one place in the auth layer and yields the plugin actor role `host`. Host-only projection goes to the current host only, so the admin is an ordinary player or viewer of an event someone else hosts. Offers are accepted on the player's device; the admin can reclaim at once.
- **Rate limits**: Counted per tournament and per device id, not per IP, because a party shares one address.
- **Role projection**: Every read of an event passes through the plugin's `view(state, viewer)` on the server. The snapshot endpoint accepts optional admin or player credentials and returns the matching projection.
- **Display mode**: A third way to open a tournament, selected by a URL parameter alongside the join code. It uses viewer-level access, so it receives the same public projection as a spectator and can never hold private data. The shell renders a fixed header with the join QR and optional Wi-Fi QR above a lobby (roster, standings), the running event's `DisplayView`, or final results. No new credential or server role.
- **Wi-Fi QR**: Wi-Fi details are stored with the tournament and returned in the snapshot, so a display opened on any device with the join code shows the code. This is safe only because the site is reachable solely from that network; if the app is ever exposed publicly this must move behind the admin capability. The QR is rendered locally as a standard Wi-Fi payload.
- **Player navigation**: The player home is a small tabbed shell (Now, Events, Scoreboard, Hall of Fame) with a persistent identity and team strip. The active event stays mounted while other tabs are open, and the Now tab is badged when an event starts or needs input.
- **Event kind**: Each event type declares `individual` or `team`. The engine forms teams only for team events and stores optional per-team results on the event for that event's ranking.
- **Teams**: Owned by a team set, not by an event. The tournament's team mode decides whether each team event creates a new set (random) or reuses the single set formed at the first team event (fixed). The admin chooses the team count and random-or-assigned placement when a set is formed. The previous tournament-wide team tables and handlers are retired; the balanced draw and space-themed name list are reused.
- **Team naming**: A shared pre-event step, not part of any event type. An event waits in a `forming` status while teams are placed and, with manual names, while members submit options and ranked ballots. Counting is instant runoff in a database function. Options and ballots are projected only to that team's members and the admin. The plugin's `init` runs only after every team has a name.
- **Team rankings**: Shown per event by the event type. No tournament-wide team ranking and no team record in the Hall of Fame.
- **Removed behavior**: The shared-code score endpoint is removed. Challenge draw and timer endpoints are replaced by timed-challenge event actions. Historic `challenge_rounds` rows are kept but no longer read.
- **Hall of Fame**: Derived from completed tournaments and score entries joined to profiles. Legacy participants are linked to one profile per distinct case-insensitive name.
- **Realtime**: Unchanged model. Database triggers send the existing payload-free notification for the new tables; clients refetch their own projection.

## Delivery Increments

1. Foundations: migration, auth resolution, device storage, ledger-backed standings (US3 read side).
2. Check-in by QR (US1).
3. Event engine with the score-round event (US2, US3 write side).
4. Timed-challenge event and per-role screens (US2, US4).
5. Admin as player (US5).
6. Hall of Fame (US6).
7. Display mode for the shared screen (US8).
8. Team modes and the team-name vote (US9). Until then, team events use a random draw with generated names.
9. Contract hardening and plugin author guide (US7).

Each increment has its own migration and leaves the app usable. Increments 1 and 2 keep the previous scoring and challenge screens, with the old score function writing ledger entries. Increment 3 removes the previous scoring path and is released together with the ledger UI, so there is never a release with no practical way to score.

Before the timed-challenge event is built, a throwaway mini-quiz event (private per-player answers and a deadline) is written against the contract and run through the engine tests, then deleted. It exists to expose contract gaps while only one real event depends on it.

## Complexity Tracking

| Item                                         | Why needed                                                                 | Simpler alternative rejected because                                                                               |
| -------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Direct database connection for event actions | Simultaneous player actions must not be lost or reordered (FR-065).        | Optimistic version retries over the HTTP data API drop actions under contention and do not preserve arrival order. |
| JSON event state instead of typed tables     | New event types must not require schema or shared-code changes (FR-024).   | Per-event tables keep database constraints but make every new event a migration and a router change.               |
| Server-side per-role projection              | Admin-only and private data must not reach other devices (FR-020).         | Sending full state and hiding it in the UI exposes answers to anyone inspecting network traffic.                   |
| Cached score total alongside the ledger      | Existing queries, constraints, and Hall of Fame read `participants.score`. | Dropping the column forces every reader to change in the same step and loses a cheap consistency check.            |
