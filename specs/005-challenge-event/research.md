# Research: Challenges Event

**Equipment as names, list derived.** A challenge stores equipment names; the equipment list is the equipment items plus every name a challenge uses. The library hooks turn one input into one item and have no say when an item is archived, so this is the only shape in which pasting a challenge can add equipment (FR-006) and a needed name cannot be removed (FR-002) without new platform hooks. Rename costs one `updateMany` over the challenges that use the name, which the platform saves all or none. Rejected: equipment referred to by item id (rename is free, but a pasted line cannot create the equipment item it needs); one hidden "equipment list" item holding every name (every edit would rewrite one shared item, and two people editing would overwrite each other).

**Carry-over by data migration.** A plugin has no I/O outside its contexts and can only read its library, so it cannot seed it. One migration copies the rows of the retired `challenges` table into `library_items`, skipping names already there so it can be re-run safely. It adds no table, column, or function. The old `challenges` and `challenge_rounds` tables are left in place; dropping them touches database functions the platform owns and is left to a platform clean-up. Rejected: a manual seed script (forgettable); hard-coding the eight in the plugin (they would not be editable or retirable).

**Deal in `init`, from content frozen at Start.** `setup.validate` has the library but not the roster; `init` has the roster but not the library. So Start freezes every playable challenge into `setup.pool` in deal order, and `init` deals. Freezing also gives FR-004 for free: edits to the library after Start cannot reach a running event. The order is fixed at Start, so "Use new ones first" needs nothing at deal time. Rejected: dealing a fixed number in setup (the number of players and teams is not known there, and late joiners need more).

**Pool cap of 150.** `setup` travels to the host device and is loaded for every action. 150 challenges is about 70 KB, more than twice the largest roster, and matches the first event's board size. With a larger library the first 150 in deal order are used and the host is told.

**Deadlines and one wake-up.** Many clocks run at once, each a stored deadline. `wakeAt` returns the earliest; one `@wake` handles every clock that is due, and every other action runs the same expiry step first, so the order in which a late Done and the wake-up arrive does not matter. If every device is asleep the expiry is applied when the next request of any kind arrives, with the deadline, not the arrival time, as the moment the clock stopped.

**Time-up does not wait for the server.** A phone knows the deadline and the server-aligned clock, so it sounds and shows "Time ran out" itself at zero. The server's record follows through `tick` and is what makes the state independent of the holder's phone. This is what meets the two-second target.

**Undo by timestamp.** The server stores who tapped and when, and accepts `undo` for 15 seconds of its own clock. Screens hide the control at the same moment using `serverNow()`. Rejected: expiring undo windows through `wakeAt`. It would wake the engine after every tap in the room, write state only to delete a record nobody can use any more, and add nothing the timestamp check does not give.

**Undo restores a snapshot.** The few play fields of one challenge are copied before each undoable tap. Restoring a snapshot is one rule for Start, Done, outcome, and ending early, and cannot drift from the forward rules. Answers in a matched challenge are the exception: two people answer within seconds of each other, so each answer carries its own time and can be withdrawn by its author alone.

**Equipment is claimed in the reducer.** The engine applies actions one at a time per event, so "is a unit free" and "take it" happen together and the first Start to arrive wins. No locking beyond the platform's is needed.

**One clock per person.** A person counts as on a clock while it is running or paused, not while it is stopped awaiting a result; otherwise one forgotten result would freeze several people.

**Sound on phones.** Web Audio works over plain HTTP. Browsers keep an audio context suspended until the page has been tapped; a player's own Start, Ready, or any earlier tap unlocks it, and a partner or opponent who has not yet touched the page is shown a "Tap to turn on sound" chip while they are on a side. A phone in silent mode stays silent on some systems, and a sleeping phone plays nothing; the words on screen and the other phones on the same clock cover both.

**Vibration.** `navigator.vibrate` exists on Android browsers and not on iOS Safari. It is used when present and never relied on.

**Sound on the display.** The platform's one-tap prompt allows sound. The display plays the time-up tone for any clock, since it shows them all.

**Live update size.** `broadcast` returns a full picture of the changing fields, about 200 bytes per player, so applying it is a replacement and a missed message cannot leave a screen wrong. If the realtime payload limit measured in the platform's spike is below about 16 KB, the fallback is to send only clocks and equipment and let the view fetch bring the rest.

**Scoring fairness.** The bonus is a share of teammates' recorded results, not a count, so teams of different sizes are worth the same and a team short of time on one console is not marked down. Rounding is to the nearest whole number, halves up.

**Alternatives rejected.** A queue for equipment (the owner decided the room sorts out turn-taking); the server ruling a fail at zero (the owner decided time-up is only a signal); points for opponents (out of scope); letting any second matching answer overturn a recorded disagreement (after 15 seconds only the host changes results, as for every other result).

## Platform contract: assumptions

The event is designed within `contracts/event-plugin.md` as written. Where the contract is silent, this is what the plan assumes; each should be confirmed when the platform task named is built.

| Topic                                   | The contract says                                                                 | This plan assumes or does                                                                                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paste separator                         | "each pasted line becomes an object passed to `validateItem`"; no separator named | Vertical bar, last column takes the rest. Otherwise the plugin declares one column and splits the line itself.                                                             |
| One line, one item                      | `validateItem` returns one `Item`                                                 | New equipment joins the list by being named (derived list).                                                                                                                |
| Archive and delete                      | No plugin hook                                                                    | A needed equipment name stays in the list whatever happens to its item.                                                                                                    |
| Refused or invalid                      | "Throw to refuse"                                                                 | Duplicates throw a message beginning "Duplicate of"; the platform maps errors to `refused` or `invalid`.                                                                   |
| Players checked in, shown in setup      | `SetupViewProps` carries no roster                                                | The platform's own pre-start roster on the same screen shows the count; `SetupView` shows challenge counts.                                                                |
| Setup never saved                       | `validate` runs at Start "with the saved setup as input"                          | With `initial(config)` when nothing was saved.                                                                                                                             |
| Finish with a warning                   | `results` may throw `EVENT_NOT_READY`; finish takes no flag                       | `allowFinish` action.                                                                                                                                                      |
| A player missing from `results.players` | Finish "writes one score entry per event player"                                  | No entry is written for a player left out. If the engine requires an entry, the fallback is `{ points: 0, possible: 0 }`, which adds nothing to either Hall of Fame total. |
| Team result                             | `teams?: Record<string, number>`                                                  | A whole percentage; "3 of 5" travels in `recap`.                                                                                                                           |
| Away or removed                         | `removePlayer` is called for both; the roster has only `left`                     | Both freeze the player's unplayed challenge; the host can withdraw it with `sitOut`.                                                                                       |
| A player back from away mid-event       | Not stated                                                                        | If `addPlayer` is called for someone who already holds a challenge, nothing new is dealt.                                                                                  |
| Sitting out on joining late             | Late arrivals are placed by the host; no sit-out                                  | A `sitOut` player action after being dealt.                                                                                                                                |
| Player limit                            | `maxPlayers: number` is required                                                  | 64, the platform's ceiling.                                                                                                                                                |
| Names on the results screen             | `ResultsView` receives `event`, `recap`, `display`                                | Names are copied into `recap`.                                                                                                                                             |

## Platform contract update

After this plan was written the platform contract gained `finishWarning`, `returnPlayer`, `leftReason` on roster players, `teamLabels` in results, `participants` on `ResultsView`, `checkedIn` on `SetupViewProps`, a defined paste format, and the rule that a player missing from results gets no entry. Where this plan works around their absence (the `allowFinish` action, treating away and removed alike, names copied into `recap`, "3 of 5" carried only in `recap`), the build should use the platform feature instead; task C056 covers the check.

## As built: differences from this plan

- Equipment is a platform name list beside the challenge library, not a second item type.
- The platform's finish warning replaces the planned `allowFinish` action; "Finish anyway" is the platform's confirmation.
- A player who is away has their challenge frozen; a player removed has a waiting challenge withdrawn. A returning player is dealt nothing new.
- The data migration is `020`, not `016`.
- There is no client merge step: live messages carry the public view.
- The paste format is the platform's `|` columns. Up to 200 players are allowed.
- Known limit: when many results land within a few seconds, updates queue behind the live-message budget (a median of about 3 seconds in a 30-phone rush test); at an ordinary pace every phone updates in well under a second.
