# Implementation Plan: Challenges Event

**Branch**: `005-challenge-event` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/005-challenge-event/spec.md`

## Summary

Challenges is the second event type on the modular tournament platform and replaces the app's old challenge draw and timer. Every player is dealt one challenge, plays it against a clock when its equipment is free, alone or as a side against opponents from another team, and records the result on their own phone; the host keeps every control as an override. It is two folders, a server plugin holding the rules and a client plugin holding the screens, plus one line in each registry. It adds no tables, endpoints, or shared code. The one thing outside the two folders is a one-off data migration that copies the eight existing challenges into the library (see Complexity Tracking).

## Technical Context

**Language/Version**: TypeScript 5.8; React 19 in the browser, Deno in Supabase Edge Functions.

**Primary Dependencies**: None beyond the platform's. Sounds are generated with the Web Audio API, so there are no audio assets.

**Storage**: The platform's `events.config`, `events.setup`, `events.state`, `events.results`, `library_items`, and `library_usage`. No new tables. One data-only migration reads the retired `challenges` table and inserts library items.

**Testing**: Vitest unit tests for every rule (pure functions over state, with `ctx.now` and `ctx.random()` injected); the platform's plugin contract suite; integration tests on local Supabase for simultaneous starts, clock expiry through `tick`, who may do what, library rules, the carry-over, and ledger entries; a Playwright flow on the real stack with a host, four phones in two teams, and a display.

**Target Platform**: As the platform: phones for players, any device for the host, a television browser for the display, all on a home network over plain HTTP. The event must be fully playable with the display switched off.

**Performance Goals**: SC-003: a clock reaching zero is shown and sounded on the phones of those playing it within two seconds. SC-005: no two running clocks ever hold the same unit of equipment. SC-001 and SC-007: two taps to a running clock for a player, four taps for the host to run and record a challenge for someone without a phone.

**Constraints**: Nothing is private, so every role receives the same projection; the only thing that never leaves the server is which challenges remain undealt (FR-045). Who may do what is decided in `reduce` from the actor and the roster, never by what a screen shows. State stays under 64 KB by holding names and instructions in `setup` and only rule fields and progress in `state`. Time running out never rules. Nothing outside the two plugin folders and two registry lines may mention this event.

**Scale/Scope**: 2 to 8 teams, up to about 40 phones, many clocks at once, up to 150 challenges copied into one event, libraries of a few hundred challenges and a few dozen equipment names.

## Constitution Check

| Principle                          | Plan check                                                                                                                                                                                                                                                                                      | Status                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Maintainable, Modular Architecture | Two folders and two registry lines; rules are pure reducers split by concern (library, setup, deal, equipment, clock, attempts, matched, swap, host, view, results), each small enough to test exhaustively.                                                                                    | Pass                      |
| Secure by Design                   | Every permission (holder, teammate, partner, opponent, opponents' team, host) is checked in `reduce` on the server from the actor and the roster; screens only hide controls. All input is validated. The undealt deck never appears in `view` or `broadcast`. No secrets or new personal data. | Pass                      |
| Verifiable Quality                 | Each acceptance scenario maps to a unit, integration, or end-to-end test; the plugin contract suite runs against the plugin; simultaneous starts and every player action from every other device are tested on the real stack.                                                                  | Pass                      |
| Stable Integration Contracts       | [contracts/actions.md](./contracts/actions.md) lists every action, error, and projection. The platform contracts are unchanged; where they cannot express something the event wants, the plan designs within them and the difference is listed under Complexity Tracking.                       | Pass with documented gaps |
| Operational Readiness              | Rejected actions return messages fit to show (who is on the equipment, who is on another clock, undo expired); challenges that cannot be played and stale clocks are surfaced to the host; the display and phones prompt for sound; states are distinguished by word and symbol.                | Pass                      |

## Project Structure

```text
supabase/functions/_shared/events/challenges/
├── index.ts        # plugin object: declarations, wiring, wakeAt, attention, usedItemIds
├── types.ts        # Item, Config, Setup, State, View, Live, action payloads
├── library.ts      # validateItem (equipment and challenge), paste parsing, importColumns, describeItem, equipment list
├── setup.ts        # initial, validate (save: prune; start: build equipment and pool), incomplete
├── deal.ts         # deal order, one per player, repeats, teammate avoidance, opponent draw
├── state.ts        # init, addPlayer, removePlayer, helpers (sides, busy, start blocks, team shares)
├── equipment.ts    # claim, release, free by hand, counts
├── clock.ts        # start, done, pause, resume, reset, expire, earliest deadline
├── attempts.ts     # attempt outcome, matched answers and disagreement, decided, end early, undo
├── matched.ts      # partners, opponents, ready, replacements
├── swap.ts         # request, answer, cancel, lapse, host swap
├── host.ts         # overrides: result, time limit, replace, equipment, log lines, finish switch
├── reduce.ts       # dispatch by action type and actor; player-first rule for a playing host
├── view.ts         # projection, broadcast, "Needs you", last-call attention
└── results.ts      # points, points possible, team share, recap, usedItemIds

src/events/challenges/
├── index.ts          # client plugin object
├── HostView.tsx      # "Needs you", open play, last call, every challenge with overrides, equipment, finish check
├── PlayerView.tsx    # next step, own challenge and controls, challenges I am on, my team, everyone
├── DisplayView.tsx   # up to six clocks rotating, team columns, equipment, brief notices
├── SpectatorView.tsx # the display's content sized for a phone
├── ConfigForm.tsx    # pass points, team bonus, default time limit
├── SetupView.tsx     # equipment on hand, leave out, "Use new ones first", counts, last played
├── LibraryItemForm.tsx # challenge or equipment
├── LibraryView.tsx   # equipment list: rename, merge, needed-by counts
├── ResultsView.tsx   # points, team shares, best team, fastest pass
├── parts/            # ChallengeCard, Clock, StatusBadge, EquipmentStrip, TeamColumns, SidePicker, Notice
├── merge.ts          # apply `live` over the fetched view
├── nextStep.ts       # the sentence telling a player what to do next
├── sounds.ts         # Web Audio time-up tone, vibration, sound prompt state
└── useClocks.ts      # re-render while clocks run; refresh on wake

tests/unit/challenges/        # one file per server module, plus nextStep and the contract suite
tests/integration/challenges.test.ts
tests/e2e/challenges.spec.ts

supabase/migrations/016_challenges_library.sql   # one-off carry-over of the eight existing challenges
```

**Structure Decision**: Follow the platform's plugin layout exactly. Server modules are split by concern rather than by phase, because the event has no global phases: every challenge runs its own small lifecycle and many run at once.

## Implementation Decisions

- **Equipment list.** Library items of this type carry a `type: 'equipment' | 'challenge'` discriminator. A challenge names its equipment by name, matched ignoring case and spacing. The equipment list is derived: the names of equipment items plus every name a challenge (retired or not) refers to. `validateItem` returns one item and the library hooks cannot create a second one, so a pasted challenge that names new equipment adds that name to the list simply by referring to it. A standalone equipment item exists for a name no challenge uses yet. A name therefore cannot leave the list while a challenge needs it, whatever is archived. Rename and merge are list tools in `LibraryView`: one `updateMany` rewrites the equipment item and every challenge that names it, all or none.
- **Bulk paste.** `importColumns` is `name`, `form`, `time`, `attempts`, `equipment`, `instructions`. `validateItem` accepts either the form's object or a pasted line's object of strings and produces a challenge. The platform contract does not name the separator; this plan needs the vertical bar with the last column taking the rest of the line. If the platform splits differently the plugin declares one column, `line`, and splits it itself; the parser is written to take either.
- **Carry-over.** The eight existing challenges are copied from the retired `challenges` table into `library_items` by one data-only migration. The plugin cannot do it: it has no I/O outside the contexts and library access is read-only.
- **Setup holds content; dealing happens in `init`.** Saved setup is only the host's choices. At Start, `setup.validate` (phase `'start'`) reads the library, resolves the equipment on hand, and copies every playable challenge into `setup.pool` in deal order: shuffled with its `random()`, or, with "Use new ones first", never-played entries first and then by the latest `usage[].usedAt`, oldest first. `init` walks the pool with the roster and `ctx.random()` and deals one challenge per player; `addPlayer` deals the next one to a late joiner. `state.deck` holds the pool positions not yet dealt in the current pass, so the remaining deck survives for late joiners and replacements.
- **State holds rules, not words.** `broadcast`, `attention`, and `usedItemIds` receive no context, so each dealt challenge carries its item id, equipment keys, side size, attempts, and passes needed in `state`. Names and instructions stay in `setup.pool` and are joined in `view`.
- **Equipment as counted units.** `state.equipment[key]` holds a count and the list of holders with a unit. Starting a clock claims one unit of every item needed, all or nothing, inside the reducer, so the first Start to reach the server wins. Units are held across attempts and released on the final result, reset, or by the host. A count of zero means unavailable.
- **Clocks.** A running clock is a stored deadline. `wakeAt` returns the earliest deadline among running clocks. `@wake`, and every other action before it does anything else, turns each clock whose deadline has passed into a stopped attempt marked as timed out, with the time taken equal to the limit. It records no outcome. Paused clocks keep their remaining time and have no deadline.
- **Undo is checked, not scheduled.** Each challenge keeps its last undoable tap with who made it and when. `undo` is accepted only from that person within 15 seconds of server time; the screen hides the control at the same moment using `serverNow()`. No wake-up is scheduled for an undo window, so the engine is woken only for clocks. Matched answers carry their own timestamp so each person can withdraw their own answer for 15 seconds regardless of what others tapped.
- **One attempts model.** A challenge is a list of finished attempts plus at most one current clock. A single-attempt solo challenge is the one-attempt case; a best-of-three is three attempts needing two. After each outcome the challenge is decided (passes reached, or no longer reachable) or sits `between` attempts holding its equipment.
- **Matched results.** The holder and the opponents each answer who won. Once the holder and at least one opponent have answered, the attempt is recorded if any opponent's answer equals the holder's; otherwise the challenge is `disputed` and only the host settles it.
- **Who may do what.** `reduce` works out the actor's relation to the challenge from the roster: holder, teammate, partner, opponent, member of the opponents' team, host. A host who is also playing is treated as a player when the action is one they could take as a player, with undo; otherwise it is an override and is logged.
- **Host changes are lines.** Every override appends a structured line to `state.log` (last 20), and a result set by the host is marked on the challenge itself so the mark outlives the log.
- **Finish.** The platform's finish has no "anyway", so `results` throws `EVENT_NOT_READY` naming those still to play until the host taps "Finish anyway" in `HostView`, which sets a switch the next Finish honours.
- **Scoring.** Points are the pass points for your own pass plus the team bonus times the share of your teammates' recorded challenges that were passed, rounded half up. A player with zero points possible is left out of `results.players`. The team result is the share as a whole percentage, with "3 of 5" in the recap.
- **Projection and live data.** `view` is the same for every role; the host additionally receives the "Needs you" list and the finish check. `broadcast` returns the changing part: play open, last call, every challenge's phase, clock, attempt count, passes, result and start block, equipment counts and holders, team shares, and the newest log line.
- **Sound.** The time-up tone is generated with Web Audio. Phones play it and vibrate, where the browser can, when `serverNow()` passes a deadline for a clock the player is on; they do not wait for the server.
- **Last call.** `lastCall` sets a flag; `attention` returns the players still to play only while it is on, so the display's "check your phones" banner appears only then.

## Delivery Order

Built after the platform, including increment 12. Each step passes build, lint, and tests.

1. Types, library rules, bulk paste, equipment list tools, carry-over (US7).
2. Setup, the pool at Start, dealing (US8).
3. Core play: closed opening, open play, solo clock, outcome, undo, expiry (US1).
4. Equipment in play (US2).
5. Screens for all four roles, next step, sounds (US9).
6. Host overrides, log, "Needs you", last call (US5).
7. Matched challenges (US3).
8. Finish, scoring, recap (US6).
9. Several attempts and ending early (US10).
10. Swaps (US4).
11. Contract suite, integration and end-to-end tests, real-device trial.

## Complexity Tracking

| Item                                                         | Why needed                                                                                                                                                        | Simpler alternative rejected because                                                                                                                                                         |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One data migration outside the two folders                   | FR-008: the eight existing challenges must be in the library after the upgrade. Plugins cannot write to a library.                                                | A seed step run by hand can be forgotten and leaves a first night with an empty library. The migration adds no table, column, function, or shared code, and leaves the old tables untouched. |
| Equipment list derived from two kinds of library item        | One pasted line can produce only one item, and the plugin has no hook on archive, yet pasting must add equipment and a needed name must not be removable.         | Referring to equipment by item id makes rename free but makes pasting impossible without a second item being created.                                                                        |
| Rule fields copied into state as well as setup               | `broadcast`, `attention`, and `usedItemIds` receive no context.                                                                                                   | Reading everything from `setup` would leave the live update unable to say why Start is unavailable.                                                                                          |
| "Finish anyway" as an action                                 | The platform's finish endpoint takes no confirmation flag, and the warning must name players.                                                                     | Always allowing Finish would drop the warning the spec requires.                                                                                                                             |
| A playing host's actions resolved player-first, then as host | The host has every override yet must get the same undo and the same rules as anyone for their own challenge, and overrides must be logged while own taps are not. | Two sets of action names doubles the action table and lets the screens pick the wrong one.                                                                                                   |

Things the platform contract does not say, and what this plan assumes, are listed in [research.md](./research.md) under "Platform contract: assumptions".
