# Implementation Plan: Quiz Board Event

**Branch**: `004-quiz-board-event` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/004-quiz-board-event/spec.md`

## Summary

Quiz Board is the first event type on the modular tournament platform. It is two folders, a server plugin holding the rules and a client plugin holding the screens, plus one line in each registry. It adds no tables, endpoints, or shared code: everything it needs from the platform is listed in the spec under "Platform Capabilities This Event Relies On" and is built in platform increment 12.

## Technical Context

**Language/Version**: TypeScript 5.8; React 19 in the browser, Deno in Supabase Edge Functions.

**Primary Dependencies**: None beyond the platform's. Sounds are generated with the Web Audio API, so there are no audio assets.

**Storage**: The platform's `events.setup`, `events.state`, `events.results`, `library_items`, `library_files`, and `library_usage`. No migration.

**Testing**: Vitest unit tests for every rule (pure functions over state); the platform's plugin contract suite; integration tests on local Supabase for projection secrecy, buzz ordering under load, and library rules; Playwright flows on the real stack with a host, three phones, and a display.

**Target Platform**: As the platform: phones for players, any device for the host, a television browser for the display, all on a home network over plain HTTP.

**Performance Goals**: SC-001 and SC-002: identical buzz order everywhere; 250 ms to the pressing phone and 500 ms to the display for 95% of buzzes.

**Constraints**: Answers, unshown media, wager square positions, and final wagers and answers never leave the server except to the host or owning team. State stays under 64 KB by holding question content in `setup` and only ids and progress in `state`. Nothing outside the two plugin folders and two registry lines may mention this event.

**Scale/Scope**: Up to 8 teams, about 30 phones, up to 150 squares per game, libraries of a few thousand questions.

## Constitution Check

| Principle                          | Plan check                                                                                                                                                                                                                       | Status |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Maintainable, Modular Architecture | Two folders and two registry lines; rules are pure reducers split by phase (board, question, wager, final).                                                                                                                      | Pass   |
| Secure by Design                   | All secrecy is enforced in `view` and `broadcast` on the server and covered by tests that inspect every role's projection at every phase. Files are referenced by id and released by the platform only when the view names them. | Pass   |
| Verifiable Quality                 | Each acceptance scenario maps to a unit or end-to-end test; the plugin contract suite runs against it; buzz ordering and latency are measured.                                                                                   | Pass   |
| Stable Integration Contracts       | [contracts/actions.md](./contracts/actions.md) lists every action and projection. The platform contracts are unchanged by this feature.                                                                                          | Pass   |
| Operational Readiness              | Rejected actions return displayable messages; media load failures and unsent buzzes are surfaced; the display prompts for sound.                                                                                                 | Pass   |

## Project Structure

```text
supabase/functions/_shared/events/quiz-board/
├── index.ts        # plugin object: declarations, wiring
├── types.ts        # Item, Config, Setup, State, View, action payloads
├── library.ts      # validateItem (duplicates, used-item lock, category match), importColumns
├── setup.ts        # initial, validate (draw, swap, fill, redraw at Start), incomplete, estimate
├── state.ts        # init, addPlayer, removePlayer, helpers (scores, floor, ranking)
├── question.ts     # preview, show, buzz, rulings, undo, continue, picking team
├── wager.ts        # wager square sequence
├── final.ts        # final question steps, lock-in, countdown, reveal
├── reduce.ts       # dispatch by action type and role; adjust score; rounds; mute; finish checks
├── view.ts         # host, player, viewer projections; broadcast
└── results.ts      # ranking, unresolved ties, tournament points, usedItemIds

src/events/quiz-board/
├── index.ts        # client plugin object
├── HostView.tsx    # board, question card, wager, final, adjust, tie hand-off
├── PlayerView.tsx  # buzz button, team status, final entry
├── DisplayView.tsx # board, question, buzz order, set pieces, winner and recap
├── SpectatorView.tsx
├── ConfigForm.tsx  # place points
├── SetupView.tsx   # rounds, categories, fill for me, review, wager squares, final
├── LibraryItemForm.tsx
├── parts/          # Board, BuzzOrder, ScoreStrip, MediaPlayer, Countdown
├── sounds.ts       # Web Audio tones, mute
└── useWake.ts      # refresh on wake and once a second while a question is open

tests/unit/quiz-board/        # one file per server module
tests/integration/quiz-board.test.ts
tests/e2e/quiz-board.spec.ts
```

**Structure Decision**: Follow the platform's plugin layout exactly. Server modules are split by game phase so each is small enough to test exhaustively.

## Implementation Decisions

- **Phases as a state machine.** `state.phase` is one of `check`, `board`, `question`, `wager`, `roundChange`, `final`, `done`. Each action is valid in named phases only; everything else is `ACTION_NOT_ALLOWED`.
- **Winner and recap.** `results` returns a public `recap` (winner, fastest buzzer, most steals, biggest stake won); the client plugin's `ResultsView` shows it on every screen after any tie-break, until the host dismisses it.
- **Rulings are a log.** Each ruling on the current question stores the team, the kind, and the exact score delta applied after the zero floor, so undo subtracts the stored delta and never recomputes.
- **Used means sent.** `usedItemIds` grows when `show` moves a question (or a wager square's question, or the final question) into any non-host projection, not when it is ruled on.
- **Private preview.** `preview` sets a host-only field; `view` for other roles is unchanged.
- **Buzzing.** `buzz` is the only hot action. The reducer appends the team if buzzers are open, the team is not already in the order, and it has not been marked wrong; otherwise it returns the state unchanged, and the engine sends no update for an unchanged state. `broadcast` carries phase, question stage, buzz order, answering team, wrong teams, scores, and picking team.
- **Early presses stay on the phone.** The client knows buzzers are closed from `live`; it shows "Too early", disables the button for 500 ms, and sends nothing. A buzz that reaches the server while closed is simply ignored.
- **Phones waking.** `useWake` calls `refresh()` on `visibilitychange` and every second while a question is open.
- **Media.** Views reference files as `{ "$file": id }` only once shown. The display plays sound and video; play, pause, and restart are host actions stored as `{ playing, startedAt, offset }` so every display stays in step using `serverNow()`.
- **Final question secrecy.** Entries are keyed by team; `view` returns a team's own entry to its members, all entries to the host, and only `entered` and `locked` flags to everyone else.
- **Countdown.** "Last 20 seconds" stores a deadline; `wakeAt` returns it and `@wake` closes the step.
- **Ties.** `results` ranks teams by score; groups level on a scoring place with a score above zero are returned as `unresolved` until a `TieBreak` exists for each.
- **Setup holds content.** Drawn questions are copied into `setup` with their ids. At Start, `setup.validate` checks each id against the library, redraws used ones, refreshes edited ones, and reports changes.
- **Estimate.** Minutes = squares × 1 + (rounds − 1) × 3 + (final ? 8 : 0) + 3.

## Delivery Order

Built after platform increment 12. Each step passes build, lint, and tests.

1. Types, library rules, bulk import (US3).
2. Setup: draw, fill, review, redraw at Start (US2).
3. Core play: buzzer check, preview, show, buzz, rulings, continue, rounds (US1).
4. Screens for all four roles, sounds, wake handling (US5).
5. Corrections: undo, adjust, previous round (US9).
6. Media (US4).
7. Wager squares (US6).
8. Final question (US7).
9. Results, ties, winner and recap (US8).
10. Contract suite, secrecy and load tests, real-device trial.

## Complexity Tracking

No constitution violations. The final question's phone-or-in-person switches create four combinations; they are handled as two independent flags, each affecting one step, rather than four modes.
