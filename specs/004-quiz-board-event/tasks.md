# Tasks: Quiz Board Event

**Input**: Design documents from `specs/004-quiz-board-event/`

**Prerequisites**: plan.md, spec.md, data-model.md, contracts/actions.md; platform spec 003 through increment 12.

**Organization**: Tasks follow the delivery order in plan.md and are grouped by user story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1-US9)

## Phase 1: Setup

**Purpose**: Scaffolding. Requires platform increment 12.

- [ ] Q001 Create the two plugin folders with `supabase/functions/_shared/events/quiz-board/index.ts` and `src/events/quiz-board/index.ts` exporting the declarations from the spec, and add one line to each registry.
- [x] Q002 [P] Define `Item`, `Config`, `Setup`, `State`, `View`, and action payload types in `supabase/functions/_shared/events/quiz-board/types.ts` per data-model.md and contracts/actions.md.
- [x] Q003 [P] Add test builders (rosters, libraries, states at each phase) in `tests/unit/quiz-board/builders.ts`.

---

## Phase 2: User Story 3 - Question library

**Purpose**: Questions in, no repeats.

**Independent test**: Duplicates are refused, bulk paste previews correctly, and used questions lock.

- [x] Q004 [US3] Implement `validateItem` (length limits, text-key duplicates, file duplicates, used-item lock allowing category only, category matching) and `importColumns` in `supabase/functions/_shared/events/quiz-board/library.ts`.
- [x] Q005 [P] [US3] Unit-test every library rule in `tests/unit/quiz-board/library.test.ts`.
- [ ] Q006 [P] [US3] Build `src/events/quiz-board/LibraryItemForm.tsx`: category suggestions, level or final, media and answer-image upload, same-answer warning, keep category and advance level after save.
- [ ] Q007 [P] [US3] Add category rename and merge, per-level unused counts, and near-playable hints to the library form's list header in `src/events/quiz-board/LibraryItemForm.tsx`.

---

## Phase 3: User Story 2 - Build the game

**Purpose**: Setup before Start.

**Independent test**: Fill for me produces complete boards with an estimate; Start redraws anything used since.

- [x] Q008 [US2] Implement `setup.initial`, `validate`, and `incomplete` in `supabase/functions/_shared/events/quiz-board/setup.ts`: category eligibility, no repeats across rounds, random draw, swap, wager square placement, final question pick or draw, fill for me, estimate.
- [x] Q009 [US2] Implement the Start-time pass in `supabase/functions/_shared/events/quiz-board/setup.ts`: redraw used squares, refresh edited ones, place missing wager squares, report changes, refuse when impossible.
- [x] Q010 [P] [US2] Unit-test setup in `tests/unit/quiz-board/setup.test.ts`, including a short library and stale boards.
- [ ] Q011 [P] [US2] Build `src/events/quiz-board/ConfigForm.tsx` (place points) and `src/events/quiz-board/SetupView.tsx` (rounds, categories with counts, fill for me, estimate, optional review and swap, wager squares, final question and settings, pens-and-paper reminder).

---

## Phase 4: User Story 1 - Play a board

**Purpose**: The core loop.

**Independent test**: A question runs from preview to back on the board with correct order and scores.

- [x] Q012 [US1] Implement `init`, `addPlayer`, `removePlayer`, score helpers with the zero floor, and ranking in `supabase/functions/_shared/events/quiz-board/state.ts`.
- [x] Q013 [US1] Implement the buzzer check, `preview`, `closePreview`, `show`, `openBuzzers`, `buzz`, `addTeam`, `rule`, `nobody`, `continue`, answering team, auto-close, and picking team in `supabase/functions/_shared/events/quiz-board/question.ts`.
- [x] Q014 [US1] Implement action dispatch by role and phase, rounds (`startRound`, `nextRound`, `previousRound`), and `mute` in `supabase/functions/_shared/events/quiz-board/reduce.ts`.
- [x] Q015 [US1] Implement host, player, and viewer projections and `broadcast` in `supabase/functions/_shared/events/quiz-board/view.ts` per the projection table.
- [x] Q016 [P] [US1] Unit-test the question flow, including unchanged state for no-op buzzes, in `tests/unit/quiz-board/question.test.ts`, and projections at every stage in `tests/unit/quiz-board/view.test.ts`.

---

## Phase 5: User Story 5 - Screens and sound

**Purpose**: What each role sees and hears.

**Independent test**: Board, question, buzz order, tones, and scores appear at the right moments on each device.

- [ ] Q017 [P] [US5] Build shared parts in `src/events/quiz-board/parts/`: Board, BuzzOrder with answering team, ScoreStrip with picking team, Countdown.
- [ ] Q018 [US5] Build `src/events/quiz-board/HostView.tsx`: board with answers and wager marks, single-screen question card with one primary control, no-phone warning.
- [ ] Q019 [P] [US5] Build `src/events/quiz-board/PlayerView.tsx`: full-screen buzz button with three worded states, touch-down handling, early-press lockout, sent and not-sent feedback, vibration, team place.
- [ ] Q020 [P] [US5] Build `src/events/quiz-board/DisplayView.tsx` and `src/events/quiz-board/SpectatorView.tsx`: buzzer check, board, question, buzz order, reveal, round change.
- [ ] Q021 [P] [US5] Implement tones and mute in `src/events/quiz-board/sounds.ts` and wake handling in `src/events/quiz-board/useWake.ts`.
- [ ] Q022 [US5] Apply `live` broadcast data ahead of the fetched view in all four screens.

---

## Phase 6: User Story 9 - Correct mistakes

**Purpose**: Undo and adjust.

**Independent test**: Undo restores exact scores; an adjustment shows on the display.

- [x] Q023 [US9] Implement `undo` over the ruling log (no reopening once the answer was shown), `adjust`, and returning to an earlier round in `supabase/functions/_shared/events/quiz-board/question.ts` and `supabase/functions/_shared/events/quiz-board/reduce.ts`.
- [ ] Q024 [P] [US9] Unit-test corrections in `tests/unit/quiz-board/corrections.test.ts`; add undo and adjust controls to `src/events/quiz-board/HostView.tsx`.

---

## Phase 7: User Story 4 - Media

**Purpose**: Pictures, sound, video.

**Independent test**: A clip plays on the display only, under host control, and never reaches a device early.

- [x] Q025 [US4] Implement the `media` action and playback state, and file references in views only once shown, in `supabase/functions/_shared/events/quiz-board/question.ts` and `supabase/functions/_shared/events/quiz-board/view.ts`.
- [ ] Q026 [P] [US4] Build `src/events/quiz-board/parts/MediaPlayer.tsx`: tap-to-preview on the host, synced playback on the display, host-device fallback, load-failure message; show images on phones.
- [x] Q027 [P] [US4] Unit-test media secrecy in `tests/unit/quiz-board/media.test.ts`.

---

## Phase 8: User Story 6 - Wager squares

**Purpose**: Stake instead of buzz.

**Independent test**: A wager square runs its sequence and only the wagering team's score changes.

- [x] Q028 [US6] Implement the wager sequence, limits, and rulings in `supabase/functions/_shared/events/quiz-board/wager.ts`, with positions hidden from non-host views.
- [x] Q029 [P] [US6] Unit-test wager squares in `tests/unit/quiz-board/wager.test.ts`.
- [ ] Q030 [P] [US6] Add the wager sequence to `src/events/quiz-board/HostView.tsx` (team confirm, quick stakes, keypad), `src/events/quiz-board/DisplayView.tsx`, and `src/events/quiz-board/PlayerView.tsx`.

---

## Phase 9: User Story 7 - Final question

**Purpose**: The climax.

**Independent test**: Wagers and answers stay secret until revealed, in both phone and in-person modes.

- [x] Q031 [US7] Implement final steps, settings, entries, lock-in, countdown with `wakeAt`, host entry, reveal, and undo in `supabase/functions/_shared/events/quiz-board/final.ts`.
- [x] Q032 [US7] Add final-question projections (own team, host, flags for others) and the `attention` banner for phone steps in `supabase/functions/_shared/events/quiz-board/view.ts`.
- [x] Q033 [P] [US7] Unit-test the final question in `tests/unit/quiz-board/final.test.ts` across the four mode combinations.
- [ ] Q034 [P] [US7] Build final-question screens: host settings and reveal stepper in `src/events/quiz-board/HostView.tsx`, team entry with lock-in in `src/events/quiz-board/PlayerView.tsx`, status tiles and instructions in `src/events/quiz-board/DisplayView.tsx`.

---

## Phase 10: User Story 8 - Finish, ties, scoring

**Purpose**: Tournament points by place.

**Independent test**: A tie for second goes to the tie-breaker and members receive the right points.

- [x] Q035 [US8] Implement ranking, unresolved ties among scoring places, place points, zero-score rule, `usedItemIds`, and stats in `supabase/functions/_shared/events/quiz-board/results.ts`.
- [x] Q036 [P] [US8] Unit-test results in `tests/unit/quiz-board/results.test.ts`, including ties that stand and skipped places.
- [ ] Q037 [P] [US8] Build the winner and recap screens in `src/events/quiz-board/DisplayView.tsx` and the finish confirmation in `src/events/quiz-board/HostView.tsx`.

---

## Phase 11: Polish

**Purpose**: Proof before the first real night.

- [x] Q038 [P] Run the platform's plugin contract suite against the plugin.
- [ ] Q039 Add integration tests in `tests/integration/quiz-board.test.ts`: every role's projection at every phase contains nothing it should not; 200 buzzes from 30 clients give one order; used and unused marking through finish and cancel.
- [ ] Q040 Add an end-to-end game in `tests/e2e/quiz-board.spec.ts` with a host, three phones, and a display, covering the quickstart.
- [ ] Q041 [P] Measure SC-002 and SC-007 on the intended hosting machine with real phones and record results.
- [ ] Q042 [P] Audit the four screens against the platform's accessibility targets, including colour-independent states.
- [ ] Q043 Run the quickstart with real players and adjust the length estimate constants.
- [ ] Q044 Run `npm run build`, `npm run lint`, `npm run test`, `npm run test:integration`, and `npm run test:e2e`.

---

## Dependencies

- Platform tasks T001 to T088 come first.
- Phases 2 and 3 block Phase 4; Phase 4 blocks Phases 5 to 10; Phase 5 blocks the screen tasks in Phases 6 to 10.
- Task ids use a Q prefix so they cannot be confused with platform task ids.
