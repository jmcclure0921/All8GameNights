# Tasks: Challenges Event

**Input**: Design documents from `specs/005-challenge-event/`

**Prerequisites**: plan.md, spec.md, data-model.md, contracts/actions.md, research.md; platform spec 003 through increment 12.

**Organization**: Tasks follow the delivery order in plan.md and are grouped by user story. Requirement numbers in brackets say what each task covers.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1-US10)

## Phase 1: Setup

**Purpose**: Scaffolding. Requires platform increment 12.

- [ ] C001 Create the two plugin folders with `supabase/functions/_shared/events/challenges/index.ts` and `src/events/challenges/index.ts` exporting the declarations from the spec (key `challenges`, team event, 2 to 8 teams, 2 or more players, `hostCanPlay: true`, `needsPhones: false`, `defaultAllowLateJoin: true`, `ties: 'self'`), and add one line to each registry.
- [ ] C002 [P] Define `Item`, `Config`, `Setup`, `State`, `View`, `Live`, `Recap`, and action payload types in `supabase/functions/_shared/events/challenges/types.ts` per data-model.md and contracts/actions.md.
- [ ] C003 [P] Add test builders (rosters with uneven teams, libraries with equipment and usage, setups with a pool, states at each challenge phase, a fixed clock and seeded random) in `tests/unit/challenges/builders.ts`.

---

## Phase 2: User Story 7 - A library of challenges and equipment

**Purpose**: Challenges and equipment in, duplicates out, the existing eight carried over.

**Independent test**: Add an equipment item and a two-against-two challenge that needs it; paste five more; retire one; the eight existing challenges are present; duplicates are refused.

- [ ] C004 [US7] Implement `validateItem` for equipment and challenges (lengths and ranges, defaults for attempts and passes needed, name-key duplicates including retired ones, fixed `type`, equipment spelling taken from the list, no lock on played items), the derived equipment list, and `describeItem` in `supabase/functions/_shared/events/challenges/library.ts` [FR-001, FR-002, FR-003, FR-004, FR-005].
- [ ] C005 [US7] Implement paste parsing (form, time as seconds or minutes:seconds, attempts as `3` or `2 of 3`, comma-separated equipment, blank form and time) and `importColumns` in `supabase/functions/_shared/events/challenges/library.ts`, accepting either six columns or one whole line [FR-006].
- [ ] C006 [P] [US7] Unit-test every library rule and every paste form in `tests/unit/challenges/library.test.ts`, including a pasted line that names new equipment and a rename batch.
- [ ] C007 [P] [US7] Build `src/events/challenges/LibraryItemForm.tsx`: challenge or equipment; name, instructions, solo or matched with side size, equipment chosen from the list or typed new, attempts and passes needed, optional time limit; duplicate warning from `existing` [FR-001, FR-003, FR-004].
- [ ] C008 [P] [US7] Build `src/events/challenges/LibraryView.tsx`: the equipment list with how many challenges need each name, rename and merge through one `updateMany`, and removal explained as unavailable while a challenge needs the name [FR-002].
- [ ] C009 [US7] Create `supabase/migrations/016_challenges_library.sql` (the next free number): copy each row of the retired `challenges` table into `library_items` for type `challenges` per data-model.md, skipping names already present, "Mirror Match" as matched one against one, the rest solo, no equipment; leave the old tables untouched [FR-008].

---

## Phase 3: User Story 8 - Choose what gets dealt

**Purpose**: Optional setup, the pool frozen at Start, the deal.

**Independent test**: With "Use new ones first" on and fewer players than unplayed challenges, only unplayed challenges are dealt; with nothing available the start is refused with the reason.

- [ ] C010 [US8] Implement `validateConfig` and `defaultConfig` in `supabase/functions/_shared/events/challenges/index.ts` and `src/events/challenges/ConfigForm.tsx` (pass points, team bonus, default time limit) [FR-049].
- [ ] C011 [US8] Implement `setup.initial`, `validate`, and `incomplete` in `supabase/functions/_shared/events/challenges/setup.ts`: defaults that need no setup, pruning with `changes` on save, and at Start the equipment on hand, the playable pool, the deal order with "Use new ones first" from `usage`, the cap, retired challenges never in the pool, and the `SETUP_INCOMPLETE` refusal [FR-005, FR-009, FR-010, FR-012, FR-014].
- [ ] C012 [US8] Implement dealing in `supabase/functions/_shared/events/challenges/deal.ts`: one per player in pool order, playability for the holder's team and an opposing team, new passes when the deck runs out with teammate avoidance, the next deal for a late joiner or replacement, and the opponent draw (random team able to field the side, least-used members first) [FR-011, FR-012, FR-013, FR-019, FR-028].
- [ ] C013 [P] [US8] Unit-test setup in `tests/unit/challenges/setup.test.ts` (no setup, unticked equipment, left out, stale ids, empty library, new first, cap) and dealing in `tests/unit/challenges/deal.test.ts` (each once before any twice, teammates not sharing, all matched, unplayable matched, a player with nothing playable).
- [ ] C014 [P] [US8] Build `src/events/challenges/SetupView.tsx`: equipment ticked with counts, challenges with last played and a leave-out switch, "Use new ones first", counts of available solo and matched challenges beside the platform's player count, and a note that no setup is needed [FR-007, FR-009].

---

## Phase 4: User Story 1 - Deal, play, and record a challenge

**Purpose**: The core loop for a solo challenge with one attempt.

**Independent test**: Four players in two teams are dealt; after "Open play" one starts, a teammate taps Done, the holder records a pass, and the team shows one more passed.

- [ ] C015 [US1] Implement `init`, `addPlayer` (deal at once; nothing new for a returning holder), `removePlayer` (own challenge kept), `sitOut` for a late joiner, and helpers for sides, who is on a clock, start blocks, and team shares in `supabase/functions/_shared/events/challenges/state.ts` [FR-011, FR-015, FR-030, FR-043].
- [ ] C016 [US1] Implement `start`, `done`, the expiry step, and the earliest deadline for `wakeAt` in `supabase/functions/_shared/events/challenges/clock.ts`, with the time limit resolved from the challenge or the event default [FR-029, FR-031, FR-032, FR-035].
- [ ] C017 [US1] Implement the attempts model for one attempt in `supabase/functions/_shared/events/challenges/attempts.ts`: `outcome` by the holder only after the clock has stopped or run out, the result with time taken and whether time ran out, and `undo` by snapshot within 15 seconds of server time [FR-033, FR-034, FR-035].
- [ ] C018 [US1] Implement action dispatch in `supabase/functions/_shared/events/challenges/reduce.ts`: expiry before every action, `@wake` from the system actor only, the actor's relation to the challenge from the roster, `openPlay`, refusal of every action from viewers and players who have left, and displayable error messages [FR-015, FR-031, FR-033, FR-043].
- [ ] C019 [US1] Implement `view` (one projection for every role, joining names and instructions from `setup.pool`, never the deck), `broadcast`, and wire `wakeAt` and `usedItemIds` in `supabase/functions/_shared/events/challenges/view.ts` and `supabase/functions/_shared/events/challenges/index.ts` [FR-044, FR-045, FR-054].
- [ ] C020 [P] [US1] Unit-test clocks in `tests/unit/challenges/clock.test.ts` (several running at once, expiry that rules nothing, repeated `@wake`, Done after zero), attempts and undo in `tests/unit/challenges/attempts.test.ts`, lifecycle in `tests/unit/challenges/state.test.ts`, and that every role's projection is equal and holds no undealt challenge in `tests/unit/challenges/view.test.ts`.

---

## Phase 5: User Story 2 - Equipment

**Purpose**: Equipment decides who can play when.

**Independent test**: With one console and two challenges that need it, the second Start is unavailable with the reason until the first result is recorded.

- [ ] C021 [US2] Implement counted units in `supabase/functions/_shared/events/challenges/equipment.ts`: claim every item needed or none on Start, hold from first start to final result, release on result, reset, and undone Start, and the start block naming who holds the unit [FR-016, FR-017, FR-058].
- [ ] C022 [US2] Implement host `setEquipment` (count, zero for unavailable) and `freeEquipment`, and the derived "cannot be played" flag for unstarted challenges, in `supabase/functions/_shared/events/challenges/equipment.ts` and `supabase/functions/_shared/events/challenges/host.ts` [FR-018].
- [ ] C023 [P] [US2] Unit-test equipment in `tests/unit/challenges/equipment.test.ts`: one unit never held twice, two units and a third waiting, freeing by hand leaves the result awaited, unavailable equipment flags unstarted challenges, re-claim at the next start [SC-005].

---

## Phase 6: User Story 9 - Follow along on any screen

**Purpose**: What each role sees and hears; playable with phones alone.

**Independent test**: A whole event is run with the shared screen off and every player can tell what to do, when equipment is free, and when their time ran out.

- [ ] C024 [P] [US9] Build shared parts in `src/events/challenges/parts/`: ChallengeCard (instructions, form, equipment, time limit, attempts), Clock on `serverNow()`, StatusBadge with word and symbol for waiting, running, time ran out, passed, and failed, EquipmentStrip (free or in use and by whom), TeamColumns with shares, Notice [FR-016, FR-044, FR-048].
- [ ] C025 [P] [US9] Implement `src/events/challenges/merge.ts` (apply `live` over the fetched view when its version is newer) and `src/events/challenges/nextStep.ts` (the sentence for what to do next, from the start block and the player's roles), with unit tests in `tests/unit/challenges/nextStep.test.ts` [FR-046].
- [ ] C026 [US9] Build `src/events/challenges/PlayerView.tsx`: next step, own challenge with one-tap Start, Done, pass or fail, and undo that disappears at 15 seconds, the reason when Start is unavailable, then challenges the player is a partner or opponent for, their team, everyone else; "Sit this one out" for a late joiner; the closed opening with three lines of rules; only controls the player may use [FR-015, FR-030, FR-034, FR-046, FR-048, SC-001].
- [ ] C027 [P] [US9] Build `src/events/challenges/DisplayView.tsx` and `src/events/challenges/SpectatorView.tsx`: up to six clocks with holder, challenge, sides, and time left, rotating every eight seconds beyond six with clocks awaiting a result kept in view; otherwise team columns, equipment, and shares; brief notices for results and host changes [FR-047].
- [ ] C028 [P] [US9] Implement the time-up tone, vibration where available, and the "Tap to turn on sound" chip in `src/events/challenges/sounds.ts`, and re-rendering while clocks run plus `refresh()` on wake in `src/events/challenges/useClocks.ts`; sound at the deadline on the phones of those on the clock and on the display [FR-032, SC-003].
- [ ] C029 [US9] Build the first `src/events/challenges/HostView.tsx`: "Open play", every challenge by team with Start, Done, and pass or fail for any player, and the equipment panel with counts and free-by-hand [FR-018, FR-039, SC-007].

---

## Phase 7: User Story 5 - Host overrides

**Purpose**: The host can do anything for anyone, in view of everyone.

**Independent test**: The host runs and records a challenge for a player without a phone, changes another's pass to a fail, and every screen shows a line for each change.

- [ ] C030 [US5] Implement host overrides in `supabase/functions/_shared/events/challenges/host.ts` and `supabase/functions/_shared/events/challenges/clock.ts`: every player action for any holder, `pause`, `resume`, `reset`, `setResult` (without a clock, part-way, or changing a recorded result), `setTimeLimit`, and `replace` [FR-029, FR-039].
- [ ] C031 [US5] Implement the player-first rule for a playing host, the log line for every override, and the `byHost` mark on results in `supabase/functions/_shared/events/challenges/reduce.ts` and `supabase/functions/_shared/events/challenges/host.ts` [FR-039, FR-040].
- [ ] C032 [US5] Add the "Needs you" list with due times (disagreements, players without a phone, stopped clocks with no result after a minute, waits over two minutes, challenges that cannot be played) to the host projection, and `lastCall` with `attention`, in `supabase/functions/_shared/events/challenges/view.ts` [FR-041, FR-047].
- [ ] C033 [P] [US5] Unit-test overrides, the log, the player-first rule, "Needs you" due times, and last-call attention in `tests/unit/challenges/host.test.ts`.
- [ ] C034 [P] [US5] Complete `src/events/challenges/HostView.tsx`: "Needs you" first, pause, resume, reset, change result, time limit, replace, "Last call", and the log lines; show log lines on `src/events/challenges/PlayerView.tsx` and `src/events/challenges/DisplayView.tsx` [FR-040, FR-041].

---

## Phase 8: User Story 3 - Matched challenges

**Purpose**: Sides, opponents who start the clock, results both sides agree.

**Independent test**: A two-against-two challenge names opponents from one other team, a partner is chosen, an opponent starts the clock, matching answers credit only the holder's team, and differing answers go to the host.

- [ ] C035 [US3] Implement `setPartners`, `setOpponents` by the opponents' team, `ready`, host `redrawOpponents` and `setOpponents` from any other team, and replacements when a partner or opponent leaves before the clock starts, in `supabase/functions/_shared/events/challenges/matched.ts` and `removePlayer` in `supabase/functions/_shared/events/challenges/state.ts` [FR-020, FR-021, FR-022, FR-023, FR-024, FR-028].
- [ ] C036 [US3] Extend `start` and `done` for matched challenges in `supabase/functions/_shared/events/challenges/clock.ts`: only an opponent starts, sides full and ready, nobody on either side on another clock, anyone on either side stops [FR-025, FR-030].
- [ ] C037 [US3] Implement `answer`, the matching rule, `disputed`, the host settling with `outcome`, and withdrawal of one's own answer within 15 seconds in `supabase/functions/_shared/events/challenges/attempts.ts` [FR-026, FR-027, FR-034].
- [ ] C038 [P] [US3] Unit-test matched play in `tests/unit/challenges/matched.test.ts`: opponent choice and counts, substitution, exact-size team, ready cleared by side changes, who may start and stop, every pair of answers, draw as a fail, several opponents answering, replacement on leaving, and a challenge no team can oppose.
- [ ] C039 [P] [US3] Build `src/events/challenges/parts/SidePicker.tsx` and add matched controls to `src/events/challenges/PlayerView.tsx` and `src/events/challenges/HostView.tsx`: choose partners, Ready, change opponents for one's own team (hidden when the team is exactly the side size), Start for opponents only, "who won" for holder and opponents, the disagreement notice, and "who is waiting for whom" on `src/events/challenges/DisplayView.tsx` [FR-020, FR-022, FR-024, FR-043, FR-048].

---

## Phase 9: User Story 6 - Finish and score

**Purpose**: Points to the tournament, fair for teams of any size.

**Independent test**: In a team of three where two pass and one fails, the two receive 150 each and the one who failed receives 100.

- [ ] C040 [US6] Implement `results` in `supabase/functions/_shared/events/challenges/results.ts`: points, points possible, no entry when nothing was possible, the team share and ranking with level teams, the recap (every player, team shares, best team, fastest pass), `usedItemIds`, and `EVENT_NOT_READY` naming those outstanding unless the host's `allowFinish` (in `supabase/functions/_shared/events/challenges/host.ts`) is on [FR-042, FR-050, FR-051, FR-052, FR-053, FR-054].
- [ ] C041 [P] [US6] Unit-test results in `tests/unit/challenges/results.test.ts`: the spec's examples, uneven teams all passing, a player alone on a team, late joiner, away player, unplayed challenges left out, rounding, level teams, nothing recorded, and points never above pass points plus bonus [SC-004].
- [ ] C042 [P] [US6] Build `src/events/challenges/ResultsView.tsx` (points per player, each team's "3 of 5", best team, fastest pass, for phones and the display) and the finish check with names and "Finish anyway" in `src/events/challenges/HostView.tsx` [FR-042, FR-052, FR-053].

---

## Phase 10: User Story 10 - Challenges with several attempts

**Purpose**: Any-of-three, all-of-three, best-of-three.

**Independent test**: A three-attempt challenge needing one pass shows "Attempt 2 of 3" after a fail with its equipment still held, and is passed on the second attempt.

- [ ] C043 [US10] Extend `supabase/functions/_shared/events/challenges/attempts.ts` and `supabase/functions/_shared/events/challenges/clock.ts` for several attempts: `between`, the next attempt with the full time limit, decided on passes reached or unreachable, total time with each attempt's time, and undo for every attempt's Start, Done, and outcome [FR-055, FR-056, FR-057, FR-058, FR-060].
- [ ] C044 [US10] Implement `end` and `agreeEnd` in `supabase/functions/_shared/events/challenges/attempts.ts`: at once for solo and for a matched fail, an opponent's agreement for a matched pass, a running clock stopped, equipment released, undo [FR-059, FR-060].
- [ ] C045 [P] [US10] Unit-test several attempts and ending early in `tests/unit/challenges/attempts.test.ts`, and state size for the heavy and extreme cases in `tests/unit/challenges/state.test.ts`.
- [ ] C046 [P] [US10] Show attempts, passes needed, the attempt under way, passes so far, and each attempt's time in `src/events/challenges/parts/ChallengeCard.tsx`; add "Next attempt", "End as pass", "End as fail", and the opponent's agreement to `src/events/challenges/PlayerView.tsx` and `src/events/challenges/HostView.tsx` [FR-055, FR-059].

---

## Phase 11: User Story 4 - Swap challenges within a team

**Purpose**: Teammates trade by asking and accepting.

**Independent test**: Two teammates who have not started swap by request and accept; once one starts, no swap with that player is offered.

- [ ] C047 [US4] Implement `swapRequest`, `swapCancel`, `swapAnswer`, lapse on start, and host `swap` in `supabase/functions/_shared/events/challenges/swap.ts`, keeping opponents and clearing partners for a matched challenge [FR-036, FR-037, FR-038].
- [ ] C048 [P] [US4] Unit-test swaps in `tests/unit/challenges/swap.test.ts`: before and after play opens, decline, lapse, started or finished players refused, a reset challenge swappable again, other requests ended by an accepted one.
- [ ] C049 [P] [US4] Add swap request, the accept-or-decline card showing both challenges, and the list of teammates who can swap to `src/events/challenges/PlayerView.tsx`, and the host's swap to `src/events/challenges/HostView.tsx` [FR-036, FR-043].

---

## Phase 12: Polish

**Purpose**: Proof before the first real night.

- [ ] C050 [P] Run the platform's plugin contract suite against the plugin in `tests/unit/challenges/contract.test.ts`.
- [ ] C051 Add integration tests in `tests/integration/challenges.test.ts`: twenty simultaneous Starts for one unit leave one clock [SC-005]; every player action sent from every other player's device is refused unless that player is entitled [SC-006, FR-043]; a deadline is applied through `tick` within two seconds and records no result [SC-003]; no projection holds an undealt challenge [FR-045]; paste with dry run; the carry-over migration [FR-008]; usage recorded at finish and at cancel [FR-054]; no ledger entry for a player with nothing possible [FR-051].
- [ ] C052 Add an end-to-end event in `tests/e2e/challenges.spec.ts` with a host, four phones in two teams, a player without a phone, and a display, covering the quickstart and counting taps for SC-001 and SC-007.
- [ ] C053 [P] Time a helper pasting twenty challenges and record the result [SC-008].
- [ ] C054 [P] Audit the four screens against the platform's accessibility targets, including states told apart without colour and no control shown to someone who may not use it [FR-048].
- [ ] C055 Run the quickstart with real players and the shared screen off, ask each player whether they always knew what to do next, and time one event with one console and sixteen players and one with three kinds of equipment [SC-002, SC-009].
- [ ] C056 [P] Confirm each row of "Platform contract: assumptions" in `specs/005-challenge-event/research.md` against the platform as built, and record any difference there.
- [ ] C057 Run `npm run build`, `npm run lint`, `npm run test`, `npm run test:integration`, and `npm run test:e2e`.

---

## Dependencies

- Platform tasks T001 to T088 come first.
- Phase 1 blocks everything. Phases 2 and 3 block Phase 4; Phase 4 blocks Phases 5 to 11; Phase 6 blocks the screen tasks in Phases 7 to 11.
- Phase 5 (equipment) comes before Phase 10, which relies on holding equipment across attempts. Phase 8 (matched) comes before the matched parts of Phases 10 and 11.
- C009 needs the platform's library migration and nothing else; it can be written at any time after C002.
- Task ids use a C prefix so they cannot be confused with platform or quiz board task ids.

## Requirement coverage

| Requirement | Tasks                        |
| ----------- | ---------------------------- |
| FR-001      | C004, C007                   |
| FR-002      | C004, C008                   |
| FR-003      | C004, C007                   |
| FR-004      | C004, C007                   |
| FR-005      | C004, C011                   |
| FR-006      | C005                         |
| FR-007      | C014                         |
| FR-008      | C009, C051                   |
| FR-009      | C011, C014                   |
| FR-010      | C011                         |
| FR-011      | C012, C015                   |
| FR-012      | C011, C012                   |
| FR-013      | C012                         |
| FR-014      | C011                         |
| FR-015      | C015, C018, C026             |
| FR-016      | C021, C024                   |
| FR-017      | C021                         |
| FR-018      | C022, C029                   |
| FR-019      | C012                         |
| FR-020      | C035, C039                   |
| FR-021      | C035                         |
| FR-022      | C035, C039                   |
| FR-023      | C035                         |
| FR-024      | C035, C039                   |
| FR-025      | C036                         |
| FR-026      | C037                         |
| FR-027      | C037                         |
| FR-028      | C012, C035                   |
| FR-029      | C016, C030                   |
| FR-030      | C015, C026, C036             |
| FR-031      | C016, C018                   |
| FR-032      | C016, C028                   |
| FR-033      | C017, C018                   |
| FR-034      | C017, C026, C037             |
| FR-035      | C016, C017                   |
| FR-036      | C047, C049                   |
| FR-037      | C047                         |
| FR-038      | C047                         |
| FR-039      | C029, C030, C031             |
| FR-040      | C031, C034                   |
| FR-041      | C032, C034                   |
| FR-042      | C040, C042                   |
| FR-043      | C015, C018, C039, C049, C051 |
| FR-044      | C019, C024                   |
| FR-045      | C019, C051                   |
| FR-046      | C025, C026                   |
| FR-047      | C027, C032                   |
| FR-048      | C024, C026, C039, C054       |
| FR-049      | C010                         |
| FR-050      | C040                         |
| FR-051      | C040, C051                   |
| FR-052      | C040, C042                   |
| FR-053      | C040, C042                   |
| FR-054      | C019, C040, C051             |
| FR-055      | C043, C046                   |
| FR-056      | C043                         |
| FR-057      | C043                         |
| FR-058      | C021, C043                   |
| FR-059      | C044, C046                   |
| FR-060      | C043, C044                   |
| SC-001      | C026, C052                   |
| SC-002      | C055                         |
| SC-003      | C028, C051                   |
| SC-004      | C041                         |
| SC-005      | C023, C051                   |
| SC-006      | C051                         |
| SC-007      | C029, C052                   |
| SC-008      | C053                         |
| SC-009      | C055                         |
