# Tasks: Modular Tournament Platform

**Input**: Design documents from `specs/003-modular-tournament-system/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/tournament-api.md, contracts/event-plugin.md

**Organization**: Tasks are grouped by user story and ordered by the delivery increments in plan.md, which differ from story priority order where one story depends on another. This feature ships no playable event types; the practice event is a test fixture.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1-US12)

## Phase 1: Setup

**Purpose**: Dependencies and scaffolding every later phase builds on.

- [x] T001 Add the QR rendering dependency and a small bundled SHA-256 implementation to `package.json` after confirming maintenance status, license, and current API; record both choices in `specs/003-modular-tournament-system/research.md`.
- [x] T002 Rename `src/features/game-night/` to `src/features/tournament/` and update imports in `src/app/App.tsx`, `src/features/history/`, and `tests/`, with no behavior change.
- [x] T003 [P] Add the organiser PIN and test-flag settings to `.env.example`, `supabase/config.toml`, and `README.md`, including the LAN address requirement.
- [ ] T004 [P] Replace the mocked end-to-end backend with a real-stack harness in `tests/e2e/harness.ts` (local Supabase reset, several browser contexts, helpers for admin, player, display) and extend `tests/integration/helpers.ts` with token, check-in, event, and ledger helpers.

---

## Phase 2: Foundational

**Purpose**: Schema, credentials, and device plumbing required by every story (increment 1).

- [x] T005 Create `supabase/migrations/006_foundations.sql` per data-model.md: `site_settings`, `profiles`, new `game_nights` columns, `admin_devices`, `participants` extensions, `rejected_actions`, constraints, grants, and the profile backfill for existing participants.
- [x] T006 Implement credential resolution in `supabase/functions/_shared/auth.ts` for organiser PIN, library session, admin device, event host, player, and viewer; invalid credentials return `401` and are never downgraded.
- [x] T007 [P] Implement per-device and per-tournament rate limiting keyed on `X-Device-Id` in `supabase/functions/_shared/rate-limit.ts`, keeping the per-IP invalid-code throttle.
- [x] T008 [P] Implement the rejected-action log writer (no names, no secrets) in `supabase/functions/_shared/errors.ts`.
- [x] T009 [P] Implement device identity, token generation, and bundled SHA-256 hashing in `src/lib/device.ts` and `src/lib/sha256.ts`, with unit tests in `tests/unit/device.test.ts`.
- [x] T010 [P] Implement the server-aligned clock from `serverNow` in `src/lib/server-clock.ts` with unit tests in `tests/unit/server-clock.test.ts`.
- [x] T011 Update `src/lib/api-client.ts` to send device, admin, player, and library headers, and to discard a rejected credential with an explanation.
- [x] T012 Change tournament creation in `supabase/functions/game-nights/` and `src/features/tournament/CreateTournament.tsx` to require the organiser PIN and take an admin PIN, team mode, and team-name mode; warn when the app is opened as `localhost`.
- [x] T013 [P] Add integration coverage for the migration backfill, credential resolution, and creation rules in `tests/integration/foundations.test.ts`.

---

## Phase 3: User Story 1 - Check in by scanning one code

**Purpose**: A guest scans one code, picks or creates a profile, and is remembered (increment 2).

**Independent test**: Two phones check in, one by picking a past profile; reloading keeps both identified; the roster updates live.

- [x] T014 [US1] Create `supabase/migrations/007_check_in.sql` with the atomic check-in function, move requests, away, removal, restore, and profile switch.
- [x] T015 [US1] Implement profile search, check-in, move request, and undo handlers in `supabase/functions/game-nights/check-in.ts` per the API contract, including automatic rejoin by token.
- [x] T016 [US1] Implement roster handlers (add without device, away, release, remove, restore, switch profile, approve move) in `supabase/functions/game-nights/roster.ts`.
- [x] T017 [P] [US1] Build the join-code entry and check-in screen with the debounced profile picker, "Not me", "Just watching", and the move-to-this-phone offer in `src/features/check-in/`.
- [x] T018 [P] [US1] Build the admin Players tab (away, move requests, remove, restore, switch profile, rename, add phoneless player) in `src/features/roster/`.
- [x] T019 [P] [US1] Show the join QR and code on the admin screen, encoding the address in use, in `src/features/tournament/JoinPanel.tsx`.
- [x] T020 [P] [US1] Implement profile rename, delete-without-history, and anonymise in `supabase/functions/profiles/` with integration tests in `tests/integration/profiles.test.ts`.
- [x] T021 [US1] Add integration tests for duplicate check-in, removed-player refusal, simultaneous check-ins of one profile, move approval, undo limits, and rate limits in `tests/integration/check-in.test.ts`.
- [x] T022 [US1] Add an end-to-end flow for check-in, remembered device, wrong-profile recovery, and phone move in `tests/e2e/check-in.spec.ts`.

---

## Phase 4: User Story 3 - Trustworthy scoring

**Purpose**: Every score change is a ledger entry; players cannot change scores (increment 3).

**Independent test**: An admin adjustment with a reason appears in the breakdown; a player device has no score control and a direct request is rejected.

- [x] T023 [US3] Create `supabase/migrations/008_ledger.sql` with `score_entries`, the total-maintaining trigger, the legacy backfill, and the adjustment function that rejects completed tournaments.
- [x] T024 [US3] Implement `GET /scores` and `POST /scores/adjustments` in `supabase/functions/game-nights/scores.ts` and remove the open participant score endpoint.
- [x] T025 [P] [US3] Build the scoreboard with per-player breakdown and the admin adjustment form in `src/features/scoring/`.
- [x] T026 [US3] Add integration tests for ledger totals, idempotent adjustments, bounds, completed-tournament refusal, and backfill equality in `tests/integration/ledger.test.ts`.

---

## Phase 5: User Story 2 - Run a tournament as a set of events

**Purpose**: The event framework, proven with the practice event; old features removed (increment 4).

**Independent test**: With the test flag on, an admin adds, starts, plays, and finishes a practice event and points reach the scoreboard; with it off, no event types are offered.

- [ ] T027 [US2] Create `supabase/migrations/009_events.sql` with `events`, `event_players`, lifecycle constraints (one forming or active event per tournament), and the finish function writing entries with `possible`.
- [ ] T028 [US2] Define the server plugin contract in `supabase/functions/_shared/events/types.ts` and the registry in `supabase/functions/_shared/events/registry.ts` (holding only `host-decides` once Phase 14 adds it), loading test fixtures only under the test flag.
- [ ] T028a [US2] Spike before building the engine: on the intended hosting machine, measure 200 actions in a burst with 30 clients polling once a second against a throwaway function using a pooled direct connection and a row lock; confirm the edge runtime keeps workers warm, that views can be read without the lock, how fast a server-sent realtime message with a payload arrives, and that clients cannot send on the channel. Record results and any design change in `specs/003-modular-tournament-system/research.md`.
- [ ] T029 [US2] Implement the direct database connection and per-event row lock in `supabase/functions/_shared/db.ts`.
- [ ] T030 [US2] Implement the engine in `supabase/functions/_shared/events/engine.ts`: start checks, strict arrival-order actions with idempotency keys, `tick` and `wakeAt`, per-role projection, add and remove player, finish, and cancel (recording used library items on both).
- [ ] T031 [US2] Implement event endpoints (create, update, duplicate, delete, excluded, start, players, actions, tick, view, finish, cancel) in `supabase/functions/game-nights/events.ts`, with late join automatic for individual events.
- [ ] T032 [US2] Change realtime to server-only sends with a scope hint, and refetch the snapshot or one event's view accordingly in `src/features/tournament/useTournament.ts` (renamed from `useLiveGameNight.ts`).
- [ ] T033 [P] [US2] Define the client plugin contract, empty registry, and fallback card in `src/events/`.
- [ ] T034 [P] [US2] Build the practice event's server half in `supabase/functions/_shared/events/_practice/` and client half in `tests/fixtures/events/practice/` in individual and team forms, with unit tests of its rules in `tests/unit/practice-event.test.ts`.
- [ ] T035 [US2] Build the admin event list (add, configure, reorder, duplicate, delete, pre-start roster with reasons, start, finish, cancel with confirmations) in `src/features/tournament/EventList.tsx` and the event host shell in `src/features/tournament/EventHost.tsx`.
- [ ] T036 [US2] Remove the timed challenge, free-form teams, and old score screens, their handlers, and their tests; stop reading and writing their tables, which stay in place per data-model.md, in `supabase/migrations/009_events.sql`.
- [ ] T037 [US2] Add integration tests for lifecycle, limits, thirty simultaneous actions applied exactly once, deadline application within two seconds, projection secrecy, mid-event leavers, and late join in `tests/integration/engine.test.ts`.
- [ ] T038 [US2] Add an end-to-end practice event flow across admin and two phones in `tests/e2e/event.spec.ts`.

---

## Phase 6: User Story 12 - Add an event type without changing existing ones

**Purpose**: Guard the plugin boundary (increment 4).

**Independent test**: The contract suite passes for the practice event and the lint rule fails on a deliberate cross-reference.

- [ ] T039 [P] [US12] Add a reusable plugin contract test suite in `tests/contract/event-plugin.ts` and run it against the practice event.
- [ ] T040 [P] [US12] Add an ESLint rule in `eslint.config.js` forbidding imports of a specific event type outside the two registries.
- [ ] T041 [P] [US12] Write `docs/adding-an-event.md` from the plugin contract, including what each event spec must state.

---

## Phase 7: User Stories 4 and 5 - Role screens, player home, admin on any device

**Purpose**: Each role gets its own screen; admin control by PIN; the admin plays (increment 5).

**Independent test**: A second device gains admin control by PIN; a player sees events, history, scoreboard, the active event, and their team; the admin plays an event by default.

- [ ] T042 [US5] Implement admin PIN claim, PIN change, and sit-out in `supabase/functions/game-nights/admin.ts` with attempt limits, and the claim screen in `src/features/tournament/AdminClaim.tsx`.
- [ ] T043 [US5] When an admin device checks in, record that player as the admin's player, and include them in events by default, in `supabase/functions/game-nights/` and `src/features/tournament/`.
- [ ] T044 [US4] Build the tab layout and view selection by role, event membership, and display mode in `src/app/`.
- [ ] T045 [P] [US4] Build the player home (event list, history, scoreboard, active event, my team, away switch) in `src/features/tournament/PlayerHome.tsx`.
- [ ] T046 [P] [US4] Build the phone spectator shell in `src/features/tournament/SpectatorHome.tsx`.
- [ ] T047 Add integration tests for PIN limits and admin-as-player rules in `tests/integration/admin.test.ts` and an end-to-end role-screen flow in `tests/e2e/roles.spec.ts`.

---

## Phase 8: User Story 8 - Teams that name themselves

**Purpose**: Fixed or random teams, private draft, ranked-choice naming, reveal (increment 6).

**Independent test**: A team practice event forms three teams, two phones vote a name with a live result and lock-in, the reveal waits for the host, and a second event reuses fixed teams.

- [ ] T048 [US8] Create `supabase/migrations/010_teams.sql` with `team_sets`, `set_teams`, `set_team_members`, `team_name_options`, `team_name_ballots`, and stage constraints.
- [ ] T049 [US8] Implement team forming (count, random or assigned placement, draft moves, confirm, cancel discarding unready sets) in `supabase/functions/game-nights/teams.ts`.
- [ ] T050 [P] [US8] Implement instant-runoff counting with tie rules as a pure helper in `supabase/functions/_shared/ranked-choice.ts` with unit tests in `tests/unit/ranked-choice.test.ts`.
- [ ] T051 [US8] Implement naming (options, generated names, ballots, lock-in, live standing, 90-second deadline, extend, close, random fallback) and the reveal and begin stages in `supabase/functions/game-nights/naming.ts`.
- [ ] T052 [US8] Implement fixed-team reuse, moves between events, unplaced-arrival blocking, absent-team sit-out, and the late-arrival prompt in `supabase/functions/game-nights/teams.ts`.
- [ ] T053 [P] [US8] Build the host's forming and placement screens (tap-to-move, no drag-only) in `src/features/teams/Forming.tsx`.
- [ ] T054 [P] [US8] Build the player naming vote, live standing, and reveal screens in `src/features/teams/Naming.tsx` and `src/features/teams/Reveal.tsx`.
- [ ] T055 [US8] Add integration tests for draft privacy, vote outcomes, deadline and extension, fixed-team reuse, and late arrivals in `tests/integration/teams.test.ts`, and an end-to-end naming flow in `tests/e2e/teams.spec.ts`.

---

## Phase 9: User Story 9 - Hand an event to another host

**Purpose**: Offer, accept or decline, take back (increment 7).

**Independent test**: A player accepts the host role, the admin device shows a player's view, and the admin takes the role back.

- [ ] T056 [US9] Create `supabase/migrations/011_hosts.sql` with host and pending-offer columns and the barred-host rule.
- [ ] T057 [US9] Implement offer, respond, and reclaim with the stop-playing confirmation where `hostCanPlay` is false in `supabase/functions/game-nights/hosts.ts`.
- [ ] T058 [P] [US9] Build the offer, accept or decline, and take-back controls in `src/features/hosts/`.
- [ ] T059 [US9] Add integration tests for host-only access, admin lockout while a player hosts, barred hosts scoring nothing, and withdrawn offers in `tests/integration/hosts.test.ts`, and an end-to-end handover in `tests/e2e/hosts.spec.ts`.

---

## Phase 10: User Story 10 - Prepare events ahead and reuse content

**Purpose**: Per-event setup and a per-type library with usage history (increment 8).

**Independent test**: Library items added days before are picked in setup, an incomplete event refuses to start, and used items show their history.

- [ ] T060 [US10] Create `supabase/migrations/012_library.sql` with `library_items`, `library_usage`, `library_pins`, and `library_sessions`.
- [ ] T061 [US10] Implement setup save and validation, the incomplete-start refusal, and usage recording at finish in `supabase/functions/_shared/events/engine.ts` and `supabase/functions/game-nights/events.ts`.
- [ ] T062 [US10] Implement library sessions, items, archive, and per-type PINs in `supabase/functions/library/`.
- [ ] T063 [P] [US10] Build the standalone library area (PIN entry, types, items with usage, add, edit, archive) in `src/features/library/`.
- [ ] T064 [P] [US10] Build the setup shell hosting an event type's `SetupView` in `src/features/tournament/EventSetup.tsx`, and add setup and library to the practice event.
- [ ] T065 [US10] Add integration tests for scope by PIN, player lockout, archive-not-delete, and usage history in `tests/integration/library.test.ts`, and an end-to-end setup flow in `tests/e2e/library.spec.ts`.

---

## Phase 11: User Story 7 - Present on a shared screen

**Purpose**: Display mode with the join and Wi-Fi header (increment 9).

**Independent test**: A TV browser shows the lobby with both codes, the running event's display view, the phone banner with names, and a connection warning when offline.

- [ ] T066 [US7] Implement the Wi-Fi settings endpoint in `supabase/functions/game-nights/` and the admin form in `src/features/tournament/Settings.tsx`.
- [ ] T067 [US7] Build the display shell (lobby, forming and naming progress, event `DisplayView`, results, scoreboard) in `src/features/display/`.
- [ ] T068 [P] [US7] Build the header with Wi-Fi code first then join code, large in the lobby and a slim strip during events, in `src/features/display/Header.tsx`.
- [ ] T069 [P] [US7] Build the "check your phones" banner with names and deadline, and the connection warning, in `src/features/display/`.
- [ ] T070 [US7] Add an end-to-end display flow checking that nothing host-only or private is shown in `tests/e2e/display.spec.ts`.

---

## Phase 12: User Story 6 - Hall of Fame

**Purpose**: Cross-tournament records ranked by wins (increment 10).

**Independent test**: The all-time table orders by wins then share of possible points, and earlier results still appear.

- [ ] T071 [US6] Create `supabase/migrations/013_hall_of_fame.sql` with the views for wins, attendance, earned and possible points, and event records, excluding anonymised names and zero-score winners.
- [ ] T072 [US6] Implement the new response in `supabase/functions/leaderboard/` per the API contract.
- [ ] T073 [P] [US6] Build the Hall of Fame (tournaments, all-time, event records) in `src/features/history/`.
- [ ] T074 [US6] Add integration tests for ordering, tie-breaks, legacy handling, and corrections not changing possible points in `tests/integration/hall-of-fame.test.ts`.

---

## Phase 13: User Story 11 - Fix mistakes

**Purpose**: Corrections and housekeeping (increment 11).

**Independent test**: A finished event's result is corrected for a team, a completed tournament is reopened by PIN, and a tournament is deleted.

- [ ] T075 [US11] Create `supabase/migrations/014_corrections.sql` for correction entries, reopen, and cascading tournament deletion.
- [ ] T076 [US11] Implement event corrections, reopen, and delete in `supabase/functions/game-nights/` per the API contract.
- [ ] T077 [P] [US11] Build the correction form, reopen, and delete controls with confirmations in `src/features/scoring/` and `src/features/tournament/Settings.tsx`.
- [ ] T078 [US11] Add integration tests for corrections, reopen, deletion, and no-winner-when-nobody-scored in `tests/integration/corrections.test.ts`.

---

## Phase 14: Additions for the first event type

**Purpose**: Platform capabilities the quiz board specification relies on (increment 12).

- [ ] T079 Add `broadcast` support: call it after each accepted action in `supabase/functions/_shared/events/engine.ts`, carry `version` and `live` on the realtime message, and expose `live` and `refresh()` to event views in `src/features/tournament/useTournament.ts`.
- [ ] T080 Create `supabase/migrations/015_tiebreak_and_files.sql` with `events.parent_event_id`, `role`, `tie`, the `tiebreak` status, `game_nights.winner_tiebreak`, and `library_files`.
- [ ] T081 Implement the tie-breaker step in the engine and `supabase/functions/game-nights/events.ts`: unresolved results, child event with tied entrants only, stand, repeat, and final results with `tieBreaks`.
- [ ] T082 [P] Build the `host-decides` tie-breaker in `supabase/functions/_shared/events/host-decides/` and `src/events/host-decides/`, and the host's tie screen in `src/features/tournament/TieBreak.tsx`.
- [ ] T083 Implement the tournament-level tie choice on complete (joint winners or tie-breaker) in `supabase/functions/game-nights/` and `src/features/tournament/Settings.tsx`.
- [ ] T084 Implement library file upload, a private storage bucket, signed upload and download addresses, de-duplication by hash, sweep on upload, batch item updates, and `$file` replacement in views in `supabase/functions/library/` and the engine, with size and type limits.
- [ ] T085 [P] Implement bulk import with dry run in `supabase/functions/library/` and the paste-and-preview screen in `src/features/library/`.
- [ ] T086 Change `validateItem` to receive existing and previous items, and re-run `setup.validate` at Start with a change summary for the host.
- [ ] T087 [P] Add the tap-to-allow-sound prompt to `src/features/display/`.
- [ ] T088 Extend the practice event to use `broadcast`, a library file, bulk import, and an unresolved tie, and add integration tests in `tests/integration/additions.test.ts` covering each, including that files and private state never reach the wrong role.

---

## Phase 15: Polish

**Purpose**: Cross-cutting checks before deployment alongside the first event type.

- [ ] T089 [P] Audit every screen against the accessibility targets (16 px text, 44 px targets, 4.5:1 contrast, no drag-only, display readable from three metres) and fix findings.
- [ ] T090 [P] Add a thirty-client latency and concurrency check in `tests/integration/load.test.ts` measuring SC-009 to SC-011 on the intended hosting machine.
- [ ] T091 [P] Review the rejected-action log, error messages, and save-failure handling across features.
- [ ] T092 Update `README.md` with LAN hosting, the organiser PIN, the library area, and the test flag.
- [ ] T093 Run the full quickstart in `specs/003-modular-tournament-system/quickstart.md` on real phones and a television, and record results.
- [ ] T094 Run `npm run build`, `npm run lint`, `npm run test`, `npm run test:integration`, and `npm run test:e2e`.

---

## Dependencies

- Phases 1 and 2 block everything.
- Phase 3 (check-in) and Phase 4 (ledger) block Phase 5 (events).
- Phase 5 blocks Phases 6 to 11, 13, and 14. Phases 8, 9, 10, and 11 are independent of each other once Phase 7 is done.
- Phase 12 needs Phases 4 and 5; Phase 13 needs Phase 12 for the no-winner rule.
- Nothing is deployed for a real night until Phase 15 passes and the first event type (its own spec) is ready.
