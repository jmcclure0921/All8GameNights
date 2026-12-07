# Contract: Quiz Board Actions and Projections

Sent through the platform's `POST …/events/{eventId}/actions` as `{ type, payload, idempotencyKey }`.

## Host actions

| Type                          | Payload                                       | Valid when                                                                                                                                                                    |
| ----------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startRound`                  | none                                          | `check`, `roundChange`                                                                                                                                                        |
| `preview`                     | `{ category, level }`                         | `board`, square not done                                                                                                                                                      |
| `closePreview`                | none                                          | preview open                                                                                                                                                                  |
| `show`                        | none                                          | preview open; marks the item used unless it is a wager square (`wagerShow` does), which enters `wager` at `category`                                                          |
| `media`                       | `{ op: 'play' \| 'pause' \| 'restart' }`      | question shown with audio or video                                                                                                                                            |
| `openBuzzers`                 | none                                          | question `shown`                                                                                                                                                              |
| `addTeam`                     | `{ teamId }`                                  | question `open`, team not in order and not wrong                                                                                                                              |
| `rule`                        | `{ kind: 'right' \| 'wrong', teamId? }`       | question `open` or `rerule`, team in order; defaults to the answering team                                                                                                    |
| `nobody`                      | none                                          | question `shown`, `open`, or `rerule`                                                                                                                                         |
| `undo`                        | none                                          | the current or last question (until the next `show`) or wager square has a ruling; final reveal before the next team. Undoing a closing ruling moves the question to `rerule` |
| `continue`                    | none                                          | question `closed`; wager `result`; advances to board or `roundChange`                                                                                                         |
| `setPicking`                  | `{ teamId }`                                  | `board`                                                                                                                                                                       |
| `adjust`                      | `{ teamId, delta }`                           | any phase but `done`; `delta` a non-zero multiple of 100                                                                                                                      |
| `wagerTeam`                   | `{ teamId }`                                  | wager `category` or `team`                                                                                                                                                    |
| `wagerStake`                  | `{ stake }`                                   | wager `team`; within limits                                                                                                                                                   |
| `wagerShow`                   | none                                          | wager `stake` set; marks the item used                                                                                                                                        |
| `wagerRule`                   | `{ kind }`                                    | wager `question`                                                                                                                                                              |
| `nextRound` / `previousRound` | `{ confirm: true }`                           | `board` or `roundChange`                                                                                                                                                      |
| `finalStart`                  | none                                          | `board` of last round, or `roundChange` after it; when the final question is off, the last round ends in `done`                                                               |
| `finalSettings`               | `{ guaranteedStake?, wagersOn?, answersOn? }` | final `settings`                                                                                                                                                              |
| `finalAdvance`                | none                                          | moves `settings → wagers → answers → reveal`; marks the item used entering `answers`                                                                                          |
| `finalCountdown`              | none                                          | final `wagers` or `answers` on phones                                                                                                                                         |
| `finalHostEntry`              | `{ teamId, wager?, answer? }`                 | final `wagers`, `answers`, or `reveal` (in-person wagers)                                                                                                                     |
| `finalNext`                   | `{ kind? }`                                   | final `reveal`; `kind` required on the ruling step                                                                                                                            |
| `mute`                        | `{ muted }`                                   | any                                                                                                                                                                           |

Finish and cancel are the platform's own endpoints.

## Player actions

| Type          | Payload                                 | Valid when                                 |
| ------------- | --------------------------------------- | ------------------------------------------ |
| `buzz`        | none                                    | `check`; or question `open`                |
| `finalWager`  | `{ wager }`                             | final `wagers` on phones, team not locked  |
| `finalAnswer` | `{ answer }`                            | final `answers` on phones, team not locked |
| `finalLock`   | `{ what: 'wager' \| 'answer', locked }` | the matching step                          |

Errors: `ACTION_NOT_ALLOWED` (wrong role or phase), `INVALID_ACTION` (bad payload or out of limits), each with a message fit to show.

## Projections

| Field                                                                | Host      | Team member   | Viewer and display       |
| -------------------------------------------------------------------- | --------- | ------------- | ------------------------ |
| Board: categories, values, done squares, round, scores, picking team | yes       | yes           | yes                      |
| Every question and answer on the board; wager square positions       | yes       | no            | no                       |
| Preview                                                              | yes       | no            | no                       |
| Open question text and image; media reference once shown             | yes       | yes           | yes                      |
| Buzz order, answering team, wrong teams, who buzzed                  | yes       | yes           | yes                      |
| Answer and answer image                                              | always    | after close   | after close              |
| Wager square: team, range, stake                                     | yes       | yes           | yes                      |
| Final: category, question once shown, who has entered and locked     | yes       | yes           | yes                      |
| Final: wager and typed answer                                        | all teams | own team only | after that team's reveal |
| Stats and recap                                                      | at `done` | at `done`     | at `done`                |

`broadcast` returns: `phase`, `round`, `scores`, `picking`, question `ref`, `stage`, `buzzes`, answering team, wrong teams, media playback state, final `stage` with per-team `entered` and `locked`, and `deadline`. It never includes text, answers, wagers, or file references.
