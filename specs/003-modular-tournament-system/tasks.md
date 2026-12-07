# Tasks: Modular Tournament System

**Input**: Design documents from `specs/003-modular-tournament-system/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/tournament-api.md, contracts/event-plugin.md

**Organization**: Tasks are grouped by user story so each capability can be implemented and verified as an increment. Phases follow the delivery increments in plan.md, which differ slightly from story priority order where one story depends on another.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1-US10)

## Phase 1: Setup

**Purpose**: Dependencies and folder moves that every later phase builds on.

- [ ] T001 Add the QR rendering dependency to `package.json` after confirming its maintenance status, license, and current API; record the choice in `specs/003-modular-tournament-system/research.md`.
- [ ] T002 Rename `src/features/game-night/` to `src/features/tournament/` and update imports in `src/app/App.tsx`, `src/features/history/`, and `tests/`, with no behavior change.
- [ ] T003 [P] Extend `tests/e2e/mock-backend.ts` and `tests/integration/helpers.ts` with helpers for player tokens, check-in, events, and score entries used by later phases.

---

## Phase 2: Foundational

**Purpose**: Schema, credential resolution, and device storage required by every user story.

- [ ] T004 Create `supabase/migrations/006_modular_tournaments.sql` per data-model.md: `profiles`, new `participants` columns, `score_entries` with the total-maintaining trigger, `events`, `event_players`, `team_sets`, `set_teams`, `set_team_members`, tournament team and name modes, constraints, grants, notification triggers, and the legacy backfill in the documented order.
- [ ] T005 Add database functions in `supabase/migrations/006_modular_tournaments.sql` for atomic check-in (`check_in_profile`), admin adjustment (`add_score_adjustment`), locked event action (lock, authorize, save), event start (`start_event`), and event finish (`finish_event`), each rejecting completed tournaments; change `apply_score_delta` to insert a score entry so the old score screen stays consistent with the ledger until it is retired.
- [ ] T006 [P] Add integration coverage for the migration backfill (profiles per distinct name, legacy entries equal prior scores, cached total equals ledger sum) in `tests/integration/migration.test.ts`.
- [ ] T007 Extend `supabase/functions/_shared/game-night-auth.ts` with `resolveViewer(request, night)` returning admin, player, or viewer from the `Authorization` and `X-Player-Token` headers, rejecting invalid credentials with `401`; update `supabase/functions/_shared/http.ts` CORS headers to allow `X-Player-Token`.
- [ ] T008 [P] Add `src/lib/device-identity.ts` to store and read the admin capability and player token per tournament and the remembered profile in local storage; update `src/lib/api-client.ts` to send both headers and a random device id, to discard a credential rejected with `401` and fall back to viewer or check-in with an explanation, and to expose a server-aligned clock from the snapshot's `serverNow`; hash tokens with a bundled SHA-256 because Web Crypto is unavailable over plain HTTP on a LAN address.
- [ ] T009 [P] Add unit tests for `src/lib/device-identity.ts` in `tests/unit/device-identity.test.ts`.
- [ ] T010 Update `src/app/App.tsx` to restore the admin capability and tournament from device storage on load, so admin control survives a reload (FR-025).
- [ ] T011 Extend shared types in `src/features/tournament/types.ts` and `src/lib/api-types.ts` with viewer, profile, score entry, event summary, and event type shapes from contracts/tournament-api.md.
- [ ] T012 Update `supabase/functions/game-nights/shared.ts` and `read.ts` so the snapshot returns `viewer`, profile-linked participants with `checkedIn` and `removed`, and empty `events` and `eventTypes` arrays, resolved through `resolveViewer`.

**Checkpoint**: Schema migrated, credentials resolved in one place, devices remember their role.

---

## Phase 3: User Story 1 - Check in by scanning one code (Priority: P1) 🎯 MVP

**Goal**: One QR code takes a person to check-in, where they pick or create a profile and the device is remembered.

**Independent Test**: Create a tournament, open the join link on a second device, register, and verify the roster updates and the device is recognized after reload.

### Tests for User Story 1

- [ ] T013 [P] [US1] Add integration coverage for profile search, new-profile and existing-profile check-in, simultaneous claims of one profile, retry with the same token hash after a lost reply, thirty check-ins from one address within the limits, release and re-claim, removal, completed-tournament rejection, and rate limits in `tests/integration/check-in.test.ts`.
- [ ] T014 [P] [US1] Add an end-to-end scenario for join link → check-in → remembered after reload → refused duplicate claim → admin release in `tests/e2e/check-in.spec.ts`.

### Implementation for User Story 1

- [ ] T015 [US1] Add `supabase/functions/game-nights/check-in.ts` with profile search and check-in handlers, input validation, device-generated token hashes with idempotent retry, and per-tournament and per-device rate limits; route them in `supabase/functions/game-nights/index.ts`.
- [ ] T016 [US1] Update `supabase/functions/game-nights/participants.ts` so admin add creates or links a profile without a token, and add release and remove handlers; route them in `supabase/functions/game-nights/index.ts`.
- [ ] T017 [P] [US1] Add check-in and roster calls to `src/features/tournament/game-night-api.ts`.
- [ ] T018 [P] [US1] Add `src/features/check-in/JoinCode.tsx` showing the QR code for the join link and the six-digit code.
- [ ] T019 [US1] Add `src/features/check-in/CheckInScreen.tsx` with debounced type-ahead profile matches showing history, taken profiles disabled, create-new, and the remembered-profile one-tap path; store the returned token through `src/lib/device-identity.ts`.
- [ ] T020 [US1] Update `src/app/App.tsx` to read the join code from the URL query parameter and open check-in directly, falling back to the tournament view when the device is already checked in, and to a clear message when the tournament is completed or missing.
- [ ] T021 [US1] Replace the add-player form in `src/features/tournament/HostControls.tsx` with a roster showing check-in status and add-on-behalf, release, and remove controls; show `JoinCode` on the admin view in `src/features/tournament/GameNightPage.tsx`.

**Checkpoint**: Players join by scanning; every device knows whether it is admin, a specific player, or a spectator.

---

## Phase 4: User Story 3 - Trustworthy scoring with a visible breakdown (Priority: P1)

**Goal**: Scores come only from the ledger; everyone can see totals and where points came from.

**Independent Test**: Apply admin adjustments, verify totals equal the sum of entries with origins shown, and verify a player device cannot change a score.

### Tests for User Story 3

- [ ] T022 [P] [US3] Add integration coverage for admin adjustments (validation, idempotency, completed-tournament rejection), ledger read, total equals sum of entries, and `404` from the removed public score endpoint in `tests/integration/scoring.test.ts`.
- [ ] T023 [P] [US3] Add unit tests for breakdown grouping and standings ranking in `tests/unit/scoring.test.ts`.

### Implementation for User Story 3

- [ ] T024 [US3] Add `supabase/functions/game-nights/scores.ts` with the ledger read and admin adjustment handlers; remove `supabase/functions/game-nights/score.ts` and its route in `supabase/functions/game-nights/index.ts`.
- [ ] T025 [P] [US3] Add `src/features/scoring/score-utils.ts` to group entries by event and admin action per player.
- [ ] T026 [US3] Move `Scoreboard.tsx` to `src/features/scoring/Standings.tsx`, remove player score controls and the shared-code disclosure, and add an expandable per-player breakdown.
- [ ] T027 [US3] Add `src/features/scoring/AdminAdjustment.tsx` (player, amount, reason) shown to the admin while the tournament is active.

**Checkpoint**: The previous open scoring path is gone; standings are ledger-backed.

---

## Phase 5: User Story 2 - Run a tournament as a set of events (Priority: P1)

**Goal**: The admin builds a tournament from event types and runs them one at a time, with limits, per-event teams, and late join. Delivered with the score-round event.

**Independent Test**: Add two events, run each to completion, and verify limits, team building, late-join behavior, and that finishing writes score entries.

### Tests for User Story 2

- [ ] T028 [P] [US2] Add unit tests for the engine (limit checks, balanced team building, strict action ordering, idempotent actions, wake-ups delivered once, finish writes results, cancel writes nothing) using a fake plugin in `tests/unit/event-engine.test.ts`.
- [ ] T029 [P] [US2] Add unit tests for score-round rules (team kind, award to team and player, undo, player and team results, late player on an admin-chosen team, results) in `tests/unit/score-round.test.ts`.
- [ ] T030 [P] [US2] Add integration coverage for event create, update, delete, start, late join enabled and disabled, one active event per tournament, finish, and cancel in `tests/integration/events.test.ts`.
- [ ] T031 [P] [US2] Add an end-to-end scenario running a two-team score round from start to finished standings in `tests/e2e/tournament-events.spec.ts`.

### Implementation for User Story 2

- [ ] T032 [P] [US2] Add the server plugin contract in `supabase/functions/_shared/events/types.ts` per contracts/event-plugin.md.
- [ ] T033 [US2] Add `supabase/functions/_shared/events/engine.ts` implementing create, configure, start (roster, limits, teams for team-kind events only, `init`), late join (`addPlayer`), act (`reduce` under the event lock with idempotency), tick (`wakeAt` and `@wake`), remove player, finish (player results to ledger, team results stored on the event), cancel, and per-viewer projection.
- [ ] T084 [P] [US2] Add an integration test in `tests/integration/event-concurrency.test.ts` that fires thirty simultaneous player actions at one event and asserts each is applied exactly once and in a single consistent order.
- [ ] T085 [US2] Write a throwaway mini-quiz plugin (private per-player answers, a deadline using `wakeAt`, a player without a device) under `tests/fixtures/events/mini-quiz/`, run it through the engine and projection tests, record any contract changes in `contracts/event-plugin.md`, and keep it as the test-only plugin used by T043 and T049.
- [ ] T034 [P] [US2] Add the score-round server plugin in `supabase/functions/_shared/events/score-round/index.ts`.
- [ ] T035 [US2] Add `supabase/functions/_shared/events/registry.ts` listing the score-round plugin.
- [ ] T036 [US2] Add `supabase/functions/game-nights/events.ts` with the event endpoints from contracts/tournament-api.md; route them in `supabase/functions/game-nights/index.ts`; include events, event types, and the projected `view` in `supabase/functions/game-nights/shared.ts`.
- [ ] T037 [US2] Remove tournament-wide team handlers (`supabase/functions/game-nights/teams.ts`, `src/features/tournament/TeamControls.tsx`) and their routes; reject completing a tournament while an event is active in `supabase/functions/game-nights/complete.ts`; allow start without a roster in `start.ts`.
- [ ] T038 [P] [US2] Add the client plugin contract in `src/events/types.ts` and the registry in `src/events/registry.ts`.
- [ ] T039 [P] [US2] Add the score-round client plugin (`HostView`, `PlayerView`, `ConfigForm`) in `src/events/score-round/`.
- [ ] T040 [US2] Add `src/features/tournament/EventList.tsx` for the admin to add, configure, reorder, delete, start, finish, and cancel events, including player exclusions, team count at start, late-join toggle, and limit messages.
- [ ] T041 [US2] Add `src/features/tournament/EventHost.tsx` that selects the plugin component by viewer role and roster membership, supplies `dispatch`, and falls back to a generic card for unknown types; render it from `src/features/tournament/GameNightPage.tsx`.

**Checkpoint**: A full tournament can be run with score-round events; scores flow only through event results and admin adjustments.

---

## Phase 6: User Story 4 - Separate admin and player screens for each event (Priority: P2)

**Goal**: Each role sees its own screen and only its own data. Delivered with the timed-challenge event, which has per-player assignments.

**Independent Test**: Run a timed-challenge event with an admin and a player device; verify controls appear only for the admin and that projected data differs by role.

### Tests for User Story 4

- [ ] T042 [P] [US4] Add unit tests for timed-challenge rules (unique draw per event, one unfinished round per player, independent timers, reset versus finish, exhausted catalogue, results) and its per-role `view` in `tests/unit/timed-challenge.test.ts`.
- [ ] T043 [P] [US4] Add integration coverage that a player token cannot perform admin actions and that the snapshot `view` for player and viewer omits a field marked admin-only by a test plugin in `tests/integration/event-projection.test.ts`.
- [ ] T044 [P] [US4] Rewrite `tests/e2e/challenge-timer.spec.ts` to run the timed challenge as an event with separate admin and player pages.

### Implementation for User Story 4

- [ ] T045 [US4] Add the timed-challenge server plugin in `supabase/functions/_shared/events/timed-challenge/index.ts`, reading the catalogue through the engine context, and list it in `supabase/functions/_shared/events/registry.ts`.
- [ ] T046 [US4] Add the timed-challenge client plugin in `src/events/timed-challenge/`, moving `src/features/challenge/ChallengePanel.tsx` and `src/features/timer/ChallengeTimer.tsx` into it, and list it in `src/events/registry.ts`.
- [ ] T047 [US4] Remove `supabase/functions/game-nights/draw-challenge.ts`, `challenge-timer.ts`, their routes, and the challenge-round fields from the snapshot and `src/features/tournament/types.ts`.
- [ ] T048 [US4] Add the player home in `src/features/tournament/PlayerHome.tsx` as a tabbed shell (Now, Events, Scoreboard, Hall of Fame) with a persistent strip showing who the device is and their current team and members; keep the active event mounted across tabs and badge the Now tab when an event starts or needs input; give spectators the same views read-only.
- [ ] T080 [P] [US4] Add `src/features/tournament/EventTimeline.tsx` listing every event with order, title, type, individual or team, status, and finished results (player points and, for team events, that event's team ranking); return `results`, teams, and members for finished events from `supabase/functions/game-nights/shared.ts`.
- [ ] T081 [P] [US4] Add an end-to-end scenario in `tests/e2e/player-home.spec.ts` for tab navigation during an active event, finished results in the event list, and the team strip.

**Checkpoint**: Two different event types run through the same engine with role-specific screens.

---

## Phase 7: User Story 5 - Admin plays in an event (Priority: P2)

**Goal**: An admin who has checked in can opt in to an event before it starts.

**Independent Test**: Check in on the admin device, opt in, finish the event, and verify the admin's player received a score entry.

### Tests for User Story 5

- [ ] T049 [P] [US5] Add integration coverage for admin opt-in while pending, refusal after start with late join disabled, acceptance after start with late join enabled, and refusal for a plugin with `hostCanPlay: false` in `tests/integration/events.test.ts`.

### Implementation for User Story 5

- [ ] T050 [US5] Enforce admin opt-in rules in `supabase/functions/_shared/events/engine.ts` and pass the admin's participant id in the actor.
- [ ] T051 [US5] Add an admin check-in entry point and a per-event "I'm playing" toggle in `src/features/tournament/EventList.tsx`, disabled with an explanation when the event type does not allow it.

**Checkpoint**: The admin can both run and play.

---

## Phase 8: User Story 6 - Hall of Fame across tournaments (Priority: P2)

**Goal**: Past tournaments plus all-time and per-event-type records by profile.

**Independent Test**: Complete two tournaments with a shared profile and verify the combined statistics and both tournament entries.

### Tests for User Story 6

- [ ] T052 [P] [US6] Extend `tests/integration/leaderboard.test.ts` for all-time statistics, event-type records, legacy results, and removed event types still appearing.
- [ ] T053 [P] [US6] Extend `tests/unit/leaderboard.test.ts` and `tests/e2e/leaderboard.spec.ts` for the new sections.

### Implementation for User Story 6

- [ ] T054 [US6] Extend `supabase/functions/leaderboard/index.ts` to return `allTime` and `eventRecords` derived from completed tournaments and score entries joined to profiles.
- [ ] T055 [US6] Update `src/features/history/LeaderboardPage.tsx` and `leaderboard-utils.ts` with tabs for tournaments, all-time, and event records.

**Checkpoint**: History carries across nights by profile.

---

## Phase 9: User Story 8 - Present the tournament on a shared screen (Priority: P2)

**Goal**: A display mode for the TV that follows the tournament with no controls and no private information.

**Independent Test**: Open the display link in a second window, run an event from the admin device, and verify the display follows the lobby, event, and final-results states.

### Tests for User Story 8

- [ ] T063 [P] [US8] Add an end-to-end scenario in `tests/e2e/display-mode.spec.ts` that opens display mode without credentials and checks the lobby (QR, roster, standings), the switch to an event's display screen and back, the absence of controls, and final results.
- [ ] T064 [P] [US8] Extend `tests/unit/event-plugin-contract.test.ts` to assert every registered client plugin provides a `DisplayView`, and `tests/integration/event-projection.test.ts` to assert an uncredentialed snapshot contains no admin-only fields.

### Implementation for User Story 8

- [ ] T065 [US8] Update `src/app/App.tsx` to recognise the display parameter on the join link and render the display shell with no navigation, sending no credentials.
- [ ] T066 [US8] Add `src/features/display/DisplayShell.tsx` with a fixed header (labelled join QR, optional labelled Wi-Fi QR) above lobby, running-event, between-event standings, and final-results states, and large-format styles in `src/features/display/display.css`.
- [ ] T082 [P] [US8] Add `src/features/display/wifi.ts` to build the Wi-Fi QR payload with correct escaping, with unit tests in `tests/unit/wifi.test.ts` (special characters, open network, missing details).
- [ ] T083 [US8] Add Wi-Fi columns to the display increment's migration, the save endpoint in `supabase/functions/game-nights/index.ts`, the snapshot field in `shared.ts`, and a Wi-Fi details form on the admin view; warn on the admin view when the app was opened as `localhost` because the join QR would not work for guests.
- [ ] T067 [P] [US8] Add `DisplayView` to the score-round and timed-challenge client plugins in `src/events/score-round/` and `src/events/timed-challenge/`; update `src/features/tournament/EventHost.tsx` to select it in display mode and as the spectator fallback.
- [ ] T068 [US8] Add "Open display" and "Copy display link" controls beside the join code in `src/features/check-in/JoinCode.tsx`.

**Checkpoint**: The room can follow the whole tournament on one shared screen.

---

## Phase 10: User Story 9 - Fixed or random teams that name themselves (Priority: P2)

**Goal**: Tournament-level team mode and team-name mode, admin-chosen count and placement when teams are formed, and a ranked-choice naming vote.

**Independent Test**: Run two team events in a fixed/manual tournament and in a random/random tournament; verify carry-over versus redraw, the vote, privacy of options, and generated fallbacks.

### Tests for User Story 9

- [ ] T069 [P] [US9] Add integration tests against the database functions for instant-runoff counting (majority, elimination, exhausted ballots, ties, no ballots), balanced draw, and uncapped uneven assigned teams with no empty team in `tests/integration/team-naming.test.ts`.
- [ ] T070 [P] [US9] Add integration coverage in `tests/integration/teams.test.ts` for mode selection at creation and immutability, random versus assigned placement, moving players while forming, fixed-team reuse and limit refusal, late-arrival placement as the only fixed-team change, option and ballot validation, non-member rejection, live standing, lock-in making a ballot final, close on all locked in, deadline (counting unlocked rankings), and host close, generated fallback, and tournament-unique names.
- [ ] T071 [P] [US9] Extend `tests/integration/event-projection.test.ts` to assert name options and ballots are returned only to team members and the admin while a vote is open.
- [ ] T072 [P] [US9] Add an end-to-end scenario in `tests/e2e/team-naming.spec.ts` with two player pages on one team ranking names, a display page showing progress then the reveal, and a second event reusing fixed teams.

### Implementation for User Story 9

- [ ] T073 [US9] Add a new migration `supabase/migrations/008_team_modes.sql` with `team_name_options`, `team_name_ballots`, the team set `stage`, the `forming` event status, and database functions `form_teams`, `move_team_member`, `confirm_teams`, `place_late_player`, and `close_team_naming` (instant runoff, generated fallback, unique names, discard of an unconfirmed set on cancel).
- [ ] T074 [US9] Accept and return `teamMode` and `teamNameMode` on tournament creation in `supabase/functions/game-nights/index.ts` and `shared.ts`; add the two choices to `src/features/tournament/HostSetup.tsx`.
- [ ] T075 [US9] Extend `supabase/functions/_shared/events/engine.ts` so start takes count and placement, reuses the fixed team set, requires placement of unplaced players, holds the event in `forming` through the draft and naming stages, and runs `init` on begin; add the move, confirm, and begin endpoints in `supabase/functions/game-nights/events.ts`.
- [ ] T076 [US9] Add `supabase/functions/game-nights/team-names.ts` with the option and ballot handlers and automatic begin when a vote completes or, through `tick`, when its deadline passes; route them in `supabase/functions/game-nights/index.ts`; add the `teamSet` projection to `supabase/functions/game-nights/shared.ts`.
- [ ] T077 [P] [US9] Add `src/features/teams/FormTeams.tsx` for the admin: team count, random draw with adjustment or manual assignment, placement of late arrivals, vote progress, and close/begin controls.
- [ ] T078 [P] [US9] Add `src/features/teams/NameYourTeam.tsx` for players: submit a name, add a generated one, reorder options to rank (with a non-drag alternative), the team's live ranked-choice standing, who has locked in, a lock-in button, countdown, and the result.
- [ ] T079 [US9] Show team forming and the name reveal in `src/features/display/DisplayShell.tsx`, and render the forming step from `src/features/tournament/EventHost.tsx` and `PlayerHome.tsx`.

**Checkpoint**: Team events honour the tournament's team and naming modes.

---

## Phase 10b: User Story 10 - Hand an event to another host (Priority: P2)

**Goal**: The tournament admin can hand one event's host role to a checked-in player and take it back.

**Independent Test**: Offer, accept, run, and finish an event from a player device while the admin plays; verify no power outside the event and that the role ends with it.

### Tests for User Story 10

- [ ] T086 [P] [US10] Add integration coverage in `tests/integration/event-host.test.ts` for offer, accept, decline, withdraw, reclaim, host endpoints refused to the admin while delegated and to the host outside their event, host projection reaching only the current host, `hostCanPlay` true (no change) and false (removed, no score entry, cannot rejoin), and the role ending on finish and cancel.
- [ ] T087 [P] [US10] Add an end-to-end scenario in `tests/e2e/event-host.spec.ts` with an admin page and a player page: offer and accept, the player runs and finishes the event, the admin sees only the player view, then reclaim mid-event with the stop-playing warning.

### Implementation for User Story 10

- [ ] T088 [US10] Add migration `supabase/migrations/009_event_hosts.sql` with the host, offer, and barred-player fields on `events` and functions `offer_event_host`, `respond_event_host`, and `reclaim_event_host`.
- [ ] T089 [US10] Add `resolveEventActor(viewer, event)` to `supabase/functions/_shared/game-night-auth.ts` returning host, player, or viewer, and use it for every event endpoint and projection in `supabase/functions/_shared/events/engine.ts`; add the host endpoints in `supabase/functions/game-nights/events.ts`.
- [ ] T090 [P] [US10] Add host controls to `src/features/tournament/EventList.tsx` (offer to a player, pending state, withdraw, take back with the host-or-reassign choice and stop-playing warning) and show the host on each event.
- [ ] T091 [P] [US10] Add the accept-or-decline prompt and a "You are hosting" state to `src/features/tournament/PlayerHome.tsx`, render `HostView` for the current host in `src/features/tournament/EventHost.tsx`, and show "Hosted by" in `src/features/display/DisplayShell.tsx`.

**Checkpoint**: Any checked-in player can run a single event; the organiser can play.

---

## Phase 11: User Story 7 - Add a new event type without changing existing ones (Priority: P3)

**Goal**: Prove and document that event types are self-contained.

**Independent Test**: Add a throwaway event type and confirm only its two folders and two registry lines change.

- [ ] T056 [P] [US7] Add a lint rule in `eslint.config.js` forbidding imports of `src/events/<key>/` from anywhere except `src/events/registry.ts`, and a unit test in `tests/unit/event-registry.test.ts` asserting server and client registries list the same keys.
- [ ] T057 [P] [US7] Add a contract test suite in `tests/unit/event-plugin-contract.test.ts` that runs every registered server plugin through init, late join, projection for each role, and results, and checks declared limits are consistent.
- [ ] T058 [US7] Write `docs/adding-an-event.md` with a worked example and the plugin rules from contracts/event-plugin.md.

---

## Phase 12: Polish & Cross-Cutting Concerns

- [ ] T059 [P] Update `README.md` for tournaments, check-in, events, scoring, and the deploy-between-nights migration note.
- [ ] T060 [P] Review mobile layout and accessibility of check-in, player home, and event screens in `src/app/App.css`.
- [ ] T061 Remove dead code and types left from retired endpoints; run `npm run build`, `npm run lint`, `npm run test`, `npm run test:integration`, and `npm run test:e2e`.
- [ ] T062 Walk through `specs/003-modular-tournament-system/quickstart.md` end to end on a phone and a desktop browser.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)** → **Foundational (Phase 2)** → all user stories.
- **US1 (Phase 3)**: needs Phase 2 only.
- **US3 (Phase 4)**: needs Phase 2; the UI is clearer after US1 but is testable with admin-added players.
- **US2 (Phase 5)**: needs US1 (roster) and US3 (ledger writes).
- **US4 (Phase 6)**: needs US2 (engine).
- **US5 (Phase 7)**: needs US1 and US2.
- **US6 (Phase 8)**: needs Phase 2; richer after US2.
- **US8 (Phase 9)**: needs US2 and US4 (events to display); the lobby alone needs only US1.
- **US9 (Phase 10)**: needs US2 (team events) and US1 (player tokens for voting); the display parts need US8.
- **US10 (Phase 10b)**: needs US2 and US4 (events and role projection) and US5 (playing rules for hosts).
- **US7 (Phase 11)**: needs US2 and US4 (two plugins to test against).
- **Polish (Phase 12)**: after the desired stories.

### Parallel Opportunities

- Within Phase 2: T006, T008, T009 alongside T007.
- Test tasks marked [P] in each story can be written together before implementation.
- Server and client plugin halves (T034 and T039; T045 and T046) can proceed in parallel once the contracts in T032 and T038 exist.
- US6 can proceed in parallel with US4 and US5.

## Implementation Strategy

### MVP

Phases 1-3: players check in by QR and devices are remembered. The existing scoring and challenge screens keep working for the admin during this increment.

### Incremental Delivery

1. Phases 1-3 → check-in.
2. Phases 4-5, released together → ledger scoring and events with the score round; public score changes and tournament-wide teams removed.
3. Phase 6 → timed challenge as an event; old challenge endpoints removed.
4. Phases 7-8 → admin as player, Hall of Fame.
5. Phase 9 → display mode for the shared screen.
6. Phase 10 → team modes and the naming vote.
7. Phase 10b → event hosts.
8. Phases 11-12 → contract hardening, docs, polish.

Each numbered step ends with build, lint, and the relevant test suites passing.
