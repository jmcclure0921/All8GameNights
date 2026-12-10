# Contract: Challenges Actions and Projections

Sent through the platform's `POST …/events/{eventId}/actions` as `{ type, payload, idempotencyKey }`.

A challenge is addressed by its holder's participant id. For a player, `holder` defaults to the player themselves. Before any action is applied, every running clock whose deadline has passed is marked as run out.

## Player actions

Each is valid only for the people named, and is checked on the server from the actor's participant id and the roster. A player who has left the event can do none of them.

| Type           | Payload                                                 | Who                                                                                              | Valid when                                                                                                                                           |
| -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `swapRequest`  | `{ to }`                                                | a holder                                                                                         | both challenges `waiting`; `to` is a teammate still in the event; replaces the requester's earlier request                                           |
| `swapCancel`   | none                                                    | the requester                                                                                    | a request from them is pending                                                                                                                       |
| `swapAnswer`   | `{ from, accept }`                                      | the teammate asked                                                                               | that request is pending; accepting exchanges the two challenges and ends every other request involving either player                                 |
| `setPartners`  | `{ partners }`                                          | the holder                                                                                       | matched, side above one, `waiting`; exactly `side - 1` teammates still in the event                                                                  |
| `setOpponents` | `{ holder, opponents }`                                 | any member of the opponents' team                                                                | matched, `waiting`; exactly `side` members of that same team still in the event                                                                      |
| `ready`        | `{ ready }`                                             | the holder                                                                                       | matched, `waiting`, both sides full                                                                                                                  |
| `start`        | `{ holder }`                                            | solo: the holder. Matched: any opponent                                                          | play open; `waiting` or `between`; matched: ready; nobody on either side on another running or paused clock; a unit free of every equipment not held |
| `done`         | `{ holder }`                                            | solo: the holder or any teammate. Matched: anyone on either side                                 | `running`. A clock that has just run out is left as run out and the action changes nothing more                                                      |
| `outcome`      | `{ passed }`                                            | the holder                                                                                       | solo, `stopped`                                                                                                                                      |
| `answer`       | `{ holder, winner: 'holder' \| 'opponents' \| 'draw' }` | the holder; any opponent                                                                         | matched, `stopped`; one answer each, replaced by answering again                                                                                     |
| `end`          | `{ passed }`                                            | the holder                                                                                       | started and not `done`. Solo, or matched with `passed: false`: at once. Matched with `passed: true`: asks the opponents                              |
| `agreeEnd`     | `{ holder, agree }`                                     | any opponent                                                                                     | the holder has asked to end as a pass                                                                                                                |
| `undo`         | `{ holder }`                                            | whoever made the last Start, Done, outcome, or end on that challenge; or the author of an answer | within 15 seconds, by the server's clock, of that tap, and nothing later has been tapped on the challenge (answers: within 15 seconds of the answer) |
| `sitOut`       | none                                                    | a holder who joined late                                                                         | own challenge `waiting`                                                                                                                              |

## Host actions

The host may send every player action for any challenge by naming `holder` (and `from` for `swapAnswer`); the "who" column is then waived, the rest of "valid when" still applies, and `start` on a matched challenge with full sides marks it ready. `outcome` from the host takes `{ holder, passed }` and is also valid on a matched challenge that is `stopped` or `disputed`, which is how a disagreement over one game is settled. `end` from the host takes effect at once, matched or not. The host cannot `undo`; overrides serve instead.

When the host is also playing and the action is one they could take as a player (their own challenge, their team's, or one they oppose), it is applied as a player action, with undo and without a log line.

| Type              | Payload                 | Valid when                                                                                                                                   |
| ----------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `openPlay`        | none                    | play not yet open                                                                                                                            |
| `lastCall`        | `{ on }`                | play open                                                                                                                                    |
| `pause`           | `{ holder }`            | `running`                                                                                                                                    |
| `resume`          | `{ holder }`            | `paused`; the clock continues with the time it had left                                                                                      |
| `reset`           | `{ holder }`            | any phase but `waiting` and `withdrawn`; the challenge is `waiting` again with no attempts, its equipment released                           |
| `setResult`       | `{ holder, passed }`    | any phase but `withdrawn`: records a result without a clock, settles a disagreement, ends a challenge part-way, or changes a recorded result |
| `setTimeLimit`    | `{ holder, seconds }`   | `waiting`; 5 to 3600                                                                                                                         |
| `redrawOpponents` | `{ holder }`            | matched, `waiting`                                                                                                                           |
| `setOpponents`    | `{ holder, opponents }` | matched, `waiting`; `side` members of any one team other than the holder's                                                                   |
| `swap`            | `{ a, b }`              | two teammates, both `waiting`                                                                                                                |
| `replace`         | `{ holder }`            | `waiting`, `withdrawn`, or a player the deal found nothing for; deals the next playable challenge; the old one is not returned               |
| `setEquipment`    | `{ key, count }`        | `key` is in the event's equipment; `count` 0 to 9; 0 marks it unavailable. Clocks already holding a unit keep it                             |
| `freeEquipment`   | `{ key, holder }`       | that holder has a unit of `key`; the challenge keeps its phase and claims again at its next start                                            |
| `allowFinish`     | `{ on }`                | any                                                                                                                                          |

Every host action that is not applied as a player action adds a line to the log, except `openPlay`, `lastCall`, and `allowFinish`.

Start, form and name teams, late arrivals, finish, and cancel are the platform's own endpoints. `results` refuses finish with `EVENT_NOT_READY` and the names of those outstanding until `allowFinish` is on. Outstanding means a holder still in the event whose challenge is not `done` or `withdrawn`, or any started challenge that is not `done`.

## System

| Type    | Payload | Effect                                                                                              |
| ------- | ------- | --------------------------------------------------------------------------------------------------- |
| `@wake` | none    | Marks every running clock whose deadline has passed as run out. Records no outcome. Safe to repeat. |

## Errors

| Code                 | When                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ACTION_NOT_ALLOWED` | Not this actor's to do; wrong phase; play not open; equipment in use; someone on another clock; sides not full or not ready; undo window passed or superseded; a viewer or a player who has left |
| `INVALID_ACTION`     | Bad payload; unknown holder, player, or equipment; wrong team; wrong number of partners or opponents; value out of range                                                                         |
| `EVENT_NOT_READY`    | From `results` only: challenges outstanding and the host has not confirmed                                                                                                                       |

Each carries a message fit to show, naming the cause: "The console is in use by Sam.", "Alex is on another clock.", "Play has not opened yet.", "Too late to undo. Ask the host."

When two Starts need the last unit of an item, the first to reach the server gets it and the second receives `ACTION_NOT_ALLOWED` naming the new holder.

## Projections

Nothing in this event is private, so `view` returns the same data to every role. Screens decide which controls to show from the viewer's role and participant id; the server decides whether an action is allowed.

| Field                                                                                                                  | Host | Team member | Viewer and display |
| ---------------------------------------------------------------------------------------------------------------------- | ---- | ----------- | ------------------ |
| Play open or closed; last call                                                                                         | yes  | yes         | yes                |
| Pass points, team bonus                                                                                                | yes  | yes         | yes                |
| Every dealt challenge: holder, name, instructions, form, side size, equipment, attempts, passes needed, time limit     | yes  | yes         | yes                |
| Sides: opponents' team, opponents, partners, ready                                                                     | yes  | yes         | yes                |
| Clock: deadline, time left when paused, time taken, whether time ran out                                               | yes  | yes         | yes                |
| Attempts played with each one's outcome and time; passes so far; who has answered and what; a request to end as a pass | yes  | yes         | yes                |
| Result: pass or fail, total time, time ran out, ended early, set by host                                               | yes  | yes         | yes                |
| Why Start is unavailable for each unstarted challenge, with who or what is in the way                                  | yes  | yes         | yes                |
| Equipment: name, count, who holds each unit                                                                            | yes  | yes         | yes                |
| Pending swap requests                                                                                                  | yes  | yes         | yes                |
| Each team's passed and recorded counts                                                                                 | yes  | yes         | yes                |
| Log: results and host changes, newest 20                                                                               | yes  | yes         | yes                |
| Last undoable tap on each challenge: who, when, what                                                                   | yes  | yes         | yes                |
| "Needs you" list with the time each entry becomes due; outstanding names for finish                                    | yes  | no          | no                 |
| Challenges not yet dealt; the order of the deck                                                                        | no   | no          | no                 |

"Needs you" holds: disagreements (at once); unfinished challenges of holders with `hasDevice: false` (at once); challenges `stopped` with no outcome (due one minute after `since`); matched challenges marked ready and not started, and challenges `between` attempts (due two minutes after `readyAt` or `since`); and challenges that cannot be played or players with none (at once). The host screen shows an entry once its due time has passed on `serverNow()`.

A challenge cannot be played when a piece of its equipment has a count of zero, when no other team can field its side, or when the holder's own team cannot.

`broadcast` returns: `open`, `lastCall`; for every holder `itemId`, `phase`, `deadline`, `pausedLeftMs`, `elapsedMs`, `timedOut`, attempts played, passes so far, `result`, `ready`, and the start block (`closed`, `equipment` with key and holder, `busy` with participant, `sides`, `notReady`, `unplayable`, or none); for every equipment key `count` and `holds`; each team's passed and recorded counts; and the newest log line. It never includes names, instructions, the deck, or anything else `view` does not. At 40 players it is about 8 KB. Sides, answers, swap requests, and undo arrive with the view each client fetches after the update.

`attention` returns `{ message: 'Last call: play your challenge now', participantIds }` for holders still in the event whose challenge is not `done` or `withdrawn`, only while last call is on; otherwise null.
