# Implementation Plan: Modular Tournament Platform

**Branch**: `003-modular-tournament-system` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/003-modular-tournament-system/spec.md`

## Summary

Turn the single-activity game night into a tournament platform on which event types are built separately. This feature delivers persistent profiles with QR check-in and device-bound player identity, admin control by PIN, a score ledger, an event framework (one table, one action path, per-role projection, hosts that can be delegated, setup and a per-type library), fixed or random teams with a ranked-choice naming vote, a display mode for a shared screen, safeguards for mistakes, and an all-time Hall of Fame. It ships no playable event type: a practice event that lives only in the test fixtures proves the framework. The old challenge, team, and open scoring features are removed. The platform is deployed together with the first event type, which has its own specification.

## Technical Context

**Language/Version**: TypeScript 5.8; React 19; Deno Edge Functions; PostgreSQL (Supabase)

**Primary Dependencies**: Existing Vite/React frontend, Supabase Postgres, Realtime, and Edge Functions. New: a QR rendering library and a small SHA-256 implementation for the browser, and a Postgres driver for the Edge Function action path. Confirm each one's maintenance, license, and current API when its task is implemented. No router library: the app reads the join code and mode from URL query parameters.

**Storage**: Supabase Postgres, with one additive migration per delivery increment. Browser local storage holds the device id, admin token, player token per tournament, library session, and remembered profile.

**Testing**: Vitest unit tests for pure helpers and the practice event's rules; integration tests against local Supabase for database functions, Edge Function handlers, concurrency, and projection; Playwright end-to-end flows against the real local stack with several browser contexts; a thirty-client latency check; TypeScript build and ESLint.

**Target Platform**: Phones are the primary player device; a laptop, cast tab, or television browser is the display. The app and a local Supabase stack run on one machine on the organiser's home network and are reached by its LAN address over plain HTTP. Nothing is exposed to the internet.

**LAN consequences**: A LAN address over plain HTTP is not a secure browser context. Web Crypto's `subtle` API, the Screen Wake Lock API, notifications, and the async clipboard are unavailable on phones. Hashing uses bundled code (random values remain available), copy-link has a manual fallback, and nothing depends on keeping phones awake. The join QR must encode the address the admin is using; the admin is warned when that is `localhost`. Round trips take a few milliseconds, which is what makes buzzer-style events practical.

**Project Type**: Single web application with server-side Edge Functions and a relational database.

**Performance Goals**: With thirty devices, 95% of accepted changes visible everywhere within one second (SC-009); thirty simultaneous actions each applied exactly once (SC-010); deadlines applied within two seconds (SC-011).

**Constraints**: Host-only and player-private event state never reaches another device. Every score change goes through the ledger. Completed tournaments are immutable until reopened. Existing completed results survive migration. No privileged credentials in the browser. Event state changes are serialized per event. Event types are reachable only through the two registries.

**Scale/Scope**: One friend group per deployment; up to roughly thirty to forty players per tournament, a handful of events per tournament, low hundreds of profiles, libraries of a few thousand items per event type. Hosting hardware is the organiser's choice and is validated by the latency check rather than assumed.

## Constitution Check

| Principle                          | Plan check                                                                                                                                                                                                                                                                                                                                                  | Status                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Maintainable, Modular Architecture | Event types are isolated behind one server contract and one client contract. Shared code never branches on an event type; adding one is two folders and two registry lines, enforced by a lint rule and a contract test suite. Check-in, scoring, teams, hosts, libraries, display, and history are separate modules.                                       | Pass                                  |
| Secure by Design                   | Trust levels enforced in one auth layer: organiser PIN, library PIN, tournament admin, event host, player, viewer. Tokens are device-generated and stored only as hashes; PINs are stored hashed and attempt-limited. Event state is projected per viewer on the server. The open score endpoint is removed. Threat review in [research.md](./research.md). | Pass with documented tradeoffs        |
| Verifiable Quality                 | Practice event plus contract tests; integration tests for races, ledger totals, lifecycle, projection, hosts, teams, voting, libraries; end-to-end multi-device flows on the real stack; measured latency and concurrency.                                                                                                                                  | Pass                                  |
| Stable Integration Contracts       | [contracts/tournament-api.md](./contracts/tournament-api.md) and [contracts/event-plugin.md](./contracts/event-plugin.md). Removed endpoints are listed; the bundled frontend is their only consumer and ships in the same release. Migration guidance in [data-model.md](./data-model.md).                                                                 | Pass with coordinated breaking change |
| Operational Readiness              | Stable error codes; save failures surfaced; snapshot refetch on reconnect; a rejected-action log without names or secrets (FR-086); measurable accessibility targets (FR-085); a connection warning on the display.                                                                                                                                         | Pass                                  |

Accepted, documented tradeoffs: profiles are picked rather than authenticated; Wi-Fi details and viewer access rely on LAN-only hosting; PINs are short secrets suited to a home network.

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
├── app/                      # shell, join/display/library entry, tab layout
├── lib/                      # api client, device identity, server clock, sha-256
├── features/
│   ├── tournament/           # creation, event list, event host shell, settings
│   ├── check-in/             # join code, check-in screen, profile picker
│   ├── roster/               # players tab: away, move requests, remove, restore
│   ├── scoring/              # scoreboard, breakdown, adjustments, corrections
│   ├── teams/                # forming, placement, naming vote, reveal
│   ├── hosts/                # host offers, accept/decline, take back
│   ├── library/              # standalone library area and PINs
│   ├── display/              # shared-screen shell and header
│   └── history/              # Hall of Fame
└── events/
    ├── registry.ts           # the one client-side list of event types (only the built-in tie-breaker in this feature)
    ├── types.ts              # client plugin contract
    └── fallback/             # plain view for unknown event types

supabase/
├── functions/
│   ├── _shared/
│   │   ├── auth.ts              # organiser, library, admin, host, player, viewer
│   │   ├── db.ts                # direct connection and per-event lock
│   │   └── events/
│   │       ├── registry.ts      # the one server-side list of event types (only the built-in tie-breaker in this feature)
│   │       ├── types.ts         # server plugin contract
│   │       └── engine.ts        # lifecycle, actions, wake-ups, projection, results
│   ├── game-nights/             # tournament, check-in, roster, events, teams, hosts, scores
│   ├── library/                 # library items, usage, PINs
│   ├── profiles/                # rename, delete, anonymise
│   └── leaderboard/             # Hall of Fame
└── migrations/                  # 006 onwards, one per increment

tests/
├── fixtures/events/practice/ # the practice event's client half (server half is in supabase/functions/_shared/events/_practice/)
├── contract/                 # reusable event plugin contract suite
├── unit/
├── integration/
└── e2e/
```

**Structure Decision**: Keep the single React application and Supabase project. Keep the `game_nights` table and `game-nights` function path as the tournament's storage and API root; "tournament" is the product term. The registries ship empty; the practice event is registered only when the test flag is set, so it can never be offered on a real night.

## Implementation Decisions

- **Identity**: The device generates a random token and sends only its SHA-256 hash at check-in, making retries idempotent. A rejected token is discarded by the client, which explains and falls back. Moving to a new phone is a pending token hash on the player that the admin approves.
- **Admin**: The creating device and any device that enters the admin PIN register their own admin token hash, so there can be several admin devices. PIN attempts are limited per device and per tournament.
- **Organiser and libraries**: The organiser PIN comes from server configuration. Entering it, or an event type's PIN, yields a short-lived library session scoped to all or one event type. Creating a tournament requires the organiser PIN.
- **Join link**: The QR encodes the app URL with the join code as a query parameter; display mode is another parameter. No server routing.
- **Ledger**: `score_entries` is the source of truth; `participants.score` is a trigger-maintained cache. Event entries carry points and points possible. Corrections are further entries attributed to the event.
- **Events**: One `events` table holds type key, options, setup, status, late-join flag, host, JSON state, and results. No per-type tables or endpoints.
- **Engine**: Each action runs load, authorize, plugin rule, save, and notify inside one database transaction holding the event's row lock, through a direct Postgres connection, giving strict arrival order. Finishing writes ledger entries and library usage in the same transaction.
- **Time**: No scheduler. Snapshots carry server time and each event's next `wakeAt`; every client calls `tick` when it passes and the server applies whatever is due once.
- **Projection and updates**: All event data leaves the server through the plugin's `view` for the caller's role. Realtime messages carry only a scope hint (`all` or an event id) on a channel only the server can send to; clients then fetch either the full snapshot or just that event's view.
- **Roles**: `resolveViewer` yields admin, player, or viewer for the tournament; `resolveEventActor` yields host, player, or viewer for an event. The admin is not host while a player holds the role.
- **Teams**: Owned by a team set with stages draft, naming, reveal, ready. Random mode creates a set per team event; fixed mode keeps one, editable by the admin between events. Counting is instant runoff in a database function, also exposed read-only for the live standing.
- **Attention**: The platform knows who is still to act in the naming vote; plugins can report the same through an optional `attention` method. The display and phones render it.
- **Display**: A viewer-level mode with its own shell and header. Wi-Fi details are stored with the tournament and returned to viewers, which relies on LAN-only hosting.
- **Removal of old features**: Open scoring, tournament-wide teams, and the challenge draw and timer endpoints and screens are deleted. The `challenges`, `challenge_rounds`, and `teams` tables are left in place for the later event specification that will reuse or retire them.
- **Hall of Fame**: Derived from completed tournaments, score entries, and profiles. Ranking is wins, then earned over possible.

## Delivery Increments

Each increment has its own migration and passes build, lint, and tests. None is deployed for a real night until the last one and the first event type are ready.

1. Foundations: schema, auth layer, device identity, server clock, organiser PIN, tournament creation with admin PIN.
2. Check-in and roster (US1, part of US5).
3. Ledger scoring (US3).
4. Event framework with the practice event; removal of old features (US2, US12).
5. Role screens and player/admin home (US4, US5).
6. Teams and naming (US8).
7. Event hosts (US9).
8. Setup and libraries (US10).
9. Display mode (US7).
10. Hall of Fame (US6).
11. Corrections and housekeeping (US11).
12. Additions required by the first event type: live public data on updates, tie-breakers, library files and bulk import, setup re-validation at Start, display sound; then polish.

## Complexity Tracking

| Item                                         | Why needed                                                                                          | Simpler alternative rejected because                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| JSON event state instead of typed tables     | New event types must not require schema or shared-code changes (FR-030).                            | Per-event tables make every new event a migration and a router change.                                                                 |
| Direct database connection for event actions | Simultaneous actions must not be lost or reordered (FR-028).                                        | Optimistic retries over the HTTP data API drop actions under contention and do not preserve order.                                     |
| Server-side per-role projection              | Host-only and private data must not reach other devices (FR-027).                                   | Hiding data in the UI exposes it to anyone inspecting network traffic.                                                                 |
| Cached score total alongside the ledger      | Cheap standings and a consistency check.                                                            | Summing the ledger on every read adds work to the most frequent query.                                                                 |
| Per-type library with separate PINs          | Content is prepared before the night, reused, and must stay hidden from players (FR-034 to FR-037). | Storing content in each event loses reuse and usage history; one shared PIN cannot give one person access to a single event's content. |
