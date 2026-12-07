# Feature Specification: Challenges Event

**Feature Branch**: `005-challenge-event`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "The existing game challenge event. Challenges are pass or fail, worth 100 tournament points to the player who passes and 50 to each of their teammates. Players start their own clock, or their opponent does in matched games. Opponents are drawn at random from other teams and can be played several times. Teammates can swap challenges until one is completed; each player completes one challenge of their own. Several challenges run at once. Players handle their own clock and ruling; the host keeps overrides. Repeats are allowed, with a switch to use new challenges first."

## Scope

This turns the app's existing challenge game into an event type for the [modular tournament platform](../003-modular-tournament-system/spec.md), following its [event plugin contract](../003-modular-tournament-system/contracts/event-plugin.md). In the app it is called **Challenges**.

Every player is dealt one challenge. They play it against the clock, alone or against an opponent from another team, record whether they passed, and score for themselves and their team.

### What changes from today

1. It is one event inside a tournament, with a Start and a Finish, not something drawn all night.
2. Everyone is dealt a challenge at the start; today the host draws one for a player on demand.
3. Challenges score. A pass is worth tournament points to the player and a smaller amount to each teammate; today nothing scores and points are tapped in by hand.
4. It is a team event, using the tournament's teams; today teams play no part.
5. Players run their own clock and record their own result on their phones; today only the host has controls. The host keeps every control as an override.
6. **New**: matched challenges, played against an opponent from another team.
7. **New**: teammates can swap challenges.
8. The challenge list becomes an editable library with bulk paste and a record of when each was last played; today it is eight fixed challenges. The eight carry over.
9. Time running out is recorded by the server, so it happens even if every phone is asleep.
10. **New**: shared-screen and spectator views.

Not included in this version: per-challenge point values, sounds, pictures or video on challenges, points for opponents, and a second challenge per player within one event.

## Declarations

| Declaration                            | Value                                                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Name and key                           | Challenges, `challenges`                                                                                        |
| Kind                                   | Team                                                                                                            |
| Teams                                  | 2 to 8                                                                                                          |
| Players                                | 2 or more; no upper limit beyond the platform's                                                                 |
| Host may play                          | Yes. The host chooses whether to play or sit out. Nothing in this event is hidden.                              |
| Phones needed by every player          | No. The host can run the clock and record the result for anyone.                                                |
| Late join                              | On by default                                                                                                   |
| Ties                                   | Settles its own. There are no places; every player scores what they and their teammates earned.                 |
| Options (admin, when adding the event) | Points for passing (default 100); points to each teammate (default 50); default time limit (default 60 seconds) |
| Setup (host, before Start; optional)   | Which challenges to leave out; "Use new ones first" (default off)                                               |
| Library                                | Challenges: name, instructions, solo or matched, optional time limit                                            |
| Timers                                 | One countdown per challenge. Reaching zero is a signal only and rules nothing.                                  |

## User Scenarios & Testing

### User Story 1 - Deal, play, and record a challenge (Priority: P1)

When the event starts every player is dealt a challenge. A player reads theirs, starts their own clock, attempts it, stops the clock, and records whether they passed.

**Why this priority**: This is the event.

**Independent Test**: Start the event with four players in two teams; on one phone start the clock, tap Done, record a pass, and verify that player shows as passed with their time and that their team's tally rose.

**Acceptance Scenarios**:

1. **Given** the event starts, **When** play begins, **Then** every player on the roster holds one challenge, and everyone can see who holds which.
2. **Given** a player holds a solo challenge, **When** they tap Start on their phone, **Then** a countdown for that challenge's time limit runs on every screen.
3. **Given** a clock is running, **When** the player taps Done, **Then** the clock stops and shows the time taken, and the player is asked whether they passed or failed.
4. **Given** a clock reaches zero, **When** nobody has tapped Done, **Then** every screen shows that time ran out, nothing is ruled, and the player is still asked whether they passed or failed.
5. **Given** the player records a pass, **When** it is saved, **Then** they are shown as passed, and the event's running tally credits them and each of their teammates.
6. **Given** the player records a fail, **When** it is saved, **Then** they are shown as failed and nobody is credited.
7. **Given** a player has recorded a result, **When** they look at their phone, **Then** they cannot change it; only the host can.
8. **Given** several players have started their clocks, **When** anyone looks at any screen, **Then** all the running clocks are shown at once.

---

### User Story 2 - Matched challenges (Priority: P1)

Some challenges are played head to head. The player who holds one faces an opponent drawn from another team, and the opponent starts the clock.

**Why this priority**: The owner's group plays matched games, and they change who controls the clock and how a result is decided.

**Independent Test**: Deal a matched challenge, verify an opponent from another team is named, start the clock from the opponent's phone, record that the challenger won, and verify only the challenger's team is credited.

**Acceptance Scenarios**:

1. **Given** a matched challenge is dealt to a player, **When** it is shown, **Then** an opponent chosen at random from the other teams is named with it.
2. **Given** a player has been named as an opponent, **When** they are needed again, **Then** they can be named as an opponent for other challenges any number of times, and they still hold and play their own challenge.
3. **Given** a player is named as an opponent, **When** they or any teammate chooses another member of their team on a phone, **Then** that member becomes the opponent, provided the clock has not started.
4. **Given** a matched challenge is ready, **When** the opponent taps Start, **Then** the clock runs; the player who holds the challenge has no Start control.
5. **Given** a matched clock is running, **When** either of the two players taps Done, **Then** the clock stops and both are asked who won.
6. **Given** the clock is stopped, **When** either player records that the challenger won, **Then** it is a pass for the challenger: they and their teammates are credited.
7. **Given** either player records that the opponent won, or that it was a draw, **When** it is saved, **Then** it is a fail for the challenger, and the opponent and their team receive nothing.
8. **Given** an opponent is marked away or removed before the clock starts, **When** the challenge is shown, **Then** a new opponent is drawn.

---

### User Story 3 - Swap challenges within a team (Priority: P2)

Teammates can trade challenges so each plays the one that suits them, but nobody escapes playing one.

**Independent Test**: With two teammates who have not played, swap from one phone and verify each now holds the other's challenge; complete one, then verify no swap with that player is offered.

**Acceptance Scenarios**:

1. **Given** two teammates who have each not started their challenge, **When** either chooses to swap with the other, **Then** they exchange challenges at once and everyone sees the change.
2. **Given** a teammate has started or completed their challenge, **When** a player looks for someone to swap with, **Then** that teammate is not offered.
3. **Given** a matched challenge is swapped, **When** the swap completes, **Then** the new holder faces the same opponent.
4. **Given** a swap has happened, **When** either teammate dislikes it, **Then** they can swap back while neither has started.
5. **Given** a player is on a team alone, **When** they look for a swap, **Then** none is offered.

---

### User Story 4 - Host overrides (Priority: P1)

The host can do anything a player can do for them, and can correct anything recorded.

**Why this priority**: Phones die, people step away, and self-recorded results will sometimes be wrong or disputed.

**Independent Test**: From the host device, start and stop the clock for a player without a phone, record a pass, change another player's recorded pass to a fail, and verify tallies follow.

**Acceptance Scenarios**:

1. **Given** any player's challenge, **When** the host uses its controls, **Then** the host can start, pause, resume, reset, and stop the clock and record or change the result.
2. **Given** a recorded result, **When** the host changes it before the event finishes, **Then** the tally follows and every screen shows the new result.
3. **Given** a challenge not yet started, **When** the host changes its time limit, redraws its opponent, picks a specific opponent, swaps it between teammates, or replaces it with a fresh challenge, **Then** the change is shown to everyone.
4. **Given** a player without a phone, **When** the host looks at their screen, **Then** that player is marked so the host knows to run their challenge.
5. **Given** the host is playing, **When** they look at their own challenge, **Then** they play it like any player.
6. **Given** the host chose to sit out, **When** challenges are dealt, **Then** the host holds none and scores nothing.

---

### User Story 5 - Finish and score (Priority: P1)

When everyone has played, or the host decides to stop, each player receives tournament points for their own pass and for each teammate's pass.

**Why this priority**: The event must report points to the tournament.

**Independent Test**: With a team of three where two pass and one fails, finish and verify the two who passed each receive 150 and the one who failed receives 100.

**Acceptance Scenarios**:

1. **Given** every challenge has a result, **When** the host finishes, **Then** each player receives the pass points if they passed, plus the teammate points for each teammate who passed.
2. **Given** some players have not played, **When** the host taps Finish, **Then** they are warned with those players' names and can finish anyway.
3. **Given** a player's challenge has no result at finish, **When** points are recorded, **Then** it earns nothing and is left out of every player's points possible.
4. **Given** results are recorded, **When** points possible are worked out for a player, **Then** it is the pass points if their own challenge has a result, plus the teammate points for each teammate whose challenge has a result.
5. **Given** the event finishes, **When** the event's own team results are shown, **Then** each team shows how many of its challenges were passed out of how many were played.
6. **Given** a player joined late or was marked away, **When** points are recorded, **Then** they receive teammate points like any member of their team.
7. **Given** the event is cancelled, **When** it closes, **Then** no points are awarded, and challenges whose clocks were started are still recorded as played.

---

### User Story 6 - A library of challenges (Priority: P2)

Someone with library access adds, edits, and retires challenges, one at a time or by pasting many, and can see when each was last played.

**Independent Test**: Add a matched challenge with a ninety-second limit, paste five more, retire one, and verify the next event deals only from what remains.

**Acceptance Scenarios**:

1. **Given** the library area, **When** a challenge is added with a name, instructions, solo or matched, and optionally a time limit, **Then** it is saved.
2. **Given** a challenge exists, **When** another is added with the same name ignoring case and spacing, **Then** it is refused.
3. **Given** many challenges written elsewhere, **When** they are pasted as one line each, **Then** each line is shown as new, duplicate, or invalid before anything is saved.
4. **Given** a challenge, **When** it is edited, **Then** the change applies to future events; events already started keep what they were dealt.
5. **Given** a challenge is retired, **When** later events deal, **Then** it is never dealt, and its history remains.
6. **Given** the library or an event's setup, **When** it is viewed, **Then** each challenge shows when it was last played or that it never has been.
7. **Given** the platform is installed over the existing app, **When** the library is first opened, **Then** the eight existing challenges are there.

---

### User Story 7 - Choose what gets dealt (Priority: P3)

The host can start with no setup at all. If they wish, they can leave challenges out and ask for new ones first.

**Independent Test**: With a library where half the challenges have been played, switch on "Use new ones first", start with fewer players than unplayed challenges, and verify only unplayed challenges are dealt.

**Acceptance Scenarios**:

1. **Given** the host opens the event without touching setup, **When** they start it, **Then** challenges are dealt at random from the whole library, played before or not.
2. **Given** "Use new ones first" is on, **When** challenges are dealt, **Then** never-played challenges are dealt before any that have been played, and among played ones the longest unplayed come first.
3. **Given** the host leaves some challenges out, **When** challenges are dealt, **Then** those are never dealt in this event.
4. **Given** there are more players than challenges available, **When** challenges are dealt, **Then** each is dealt once before any is dealt a second time.
5. **Given** no challenges are available, **When** the host tries to start, **Then** the start is refused with the reason.
6. **Given** teams must be able to face each other, **When** only one team has players present, **Then** matched challenges are not dealt.

---

### User Story 8 - Follow along on the shared screen and phones (Priority: P2)

The shared screen shows who is on the clock and how the teams are doing; each phone shows its owner's challenge first.

**Independent Test**: With the display open and three clocks running, verify all three show with names and challenges, and that a result appears on the display when recorded.

**Acceptance Scenarios**:

1. **Given** clocks are running, **When** anyone looks at the shared screen, **Then** up to six are shown at once with player, challenge, opponent if any, and time left; beyond six the screen rotates through them.
2. **Given** no clock is running, **When** anyone looks at the shared screen, **Then** it shows each team's players with their challenges and results, and each team's passes.
3. **Given** a result is recorded, **When** the screens update, **Then** the shared screen shows it briefly and the tallies change.
4. **Given** a player's phone, **When** they open the event, **Then** their own challenge, instructions, time limit, and controls come first, followed by any challenge they are the opponent for, then their team, then everyone else.
5. **Given** a spectator or a player who is sitting out, **When** they open the event, **Then** they see what the shared screen shows, sized for a phone.
6. **Given** a player has not yet started and no clocks are running, **When** the shared screen is viewed, **Then** it names who is still to play.

### Edge Cases

- A player joins late: they are placed on a team by the platform's prompt and dealt a challenge at once.
- A player is marked away before playing: they keep their challenge and can play on return; the host can finish without them after the warning.
- A player is marked away while their clock runs: the clock keeps running; the host can stop it and record or reset it.
- A player is removed: their unplayed challenge is withdrawn; a recorded result stands.
- The player and the opponent record different results at the same moment: the first to reach the server stands, and the other sees it; the host can change it.
- A player records the wrong result: they ask the host to change it.
- The clock is started by mistake: the host can reset it; the player cannot.
- Two teammates try to swap with the same third teammate at once: the first to reach the server happens; the other is told the challenge has moved.
- The opposing team has one member: no hand-off is offered.
- The host hands the event to someone else: the new host has the overrides; the old host becomes an ordinary player or spectator.
- The same challenge is dealt to two players because the deck ran out: each plays it separately.
- Every phone is asleep when a clock reaches zero: it is recorded as soon as any device looks.

## Requirements

### Functional Requirements

**Library**

- **FR-001**: A challenge MUST have a name (up to 100 characters), instructions (up to 1,000), a form (solo or matched), and optionally a time limit from 5 seconds to 60 minutes.
- **FR-002**: The library MUST refuse a challenge whose name matches an existing one ignoring case and spacing.
- **FR-003**: Challenges MUST be editable at any time, including after being played; edits MUST NOT alter an event already started.
- **FR-004**: A retired challenge MUST never be dealt and MUST keep its history.
- **FR-005**: The library MUST accept many challenges pasted as one line each (name, form, time limit, instructions) with a preview before saving.
- **FR-006**: The library and setup MUST show when each challenge was last played.
- **FR-007**: The eight challenges supplied with the existing app MUST be present in the library after the upgrade, with "Mirror Match" marked as matched and the rest solo.

**Setup and dealing**

- **FR-008**: The event MUST be startable with no setup. Setup MUST let the host leave challenges out and switch "Use new ones first" on; it is off by default.
- **FR-009**: At the start of play every player on the roster MUST be dealt exactly one challenge, and a player who joins later MUST be dealt one on joining. A host who sits out is dealt none.
- **FR-010**: Challenges MUST be dealt at random from those available; with "Use new ones first" on, never-played challenges MUST be dealt first and then those unplayed longest.
- **FR-011**: No challenge MUST be dealt twice in one event until every available challenge has been dealt once.
- **FR-012**: The event MUST refuse to start when no challenge is available.
- **FR-013**: A matched challenge MUST be dealt only when at least two teams have players present, and MUST be given an opponent chosen at random from the players present on other teams.

**Matched challenges**

- **FR-014**: A player MUST be able to be an opponent any number of times; being an opponent MUST NOT count as their own challenge.
- **FR-015**: Before the clock starts, the named opponent or any member of the opponent's team MUST be able to replace the opponent with another present member of that team.
- **FR-016**: An opponent who becomes unavailable before the clock starts MUST be replaced by a new draw.
- **FR-017**: The opponent, not the holder, MUST start a matched challenge's clock. Either of the two MUST be able to stop it and record the outcome: challenger won, opponent won, or draw.
- **FR-018**: Only "challenger won" is a pass. An opponent MUST receive nothing for any outcome.

**Clocks and results**

- **FR-019**: A challenge's time limit MUST be its own if it has one, otherwise the event's default; the host MUST be able to change it for a dealt challenge before its clock starts.
- **FR-020**: The holder MUST be able to start their own solo challenge's clock and stop it with Done. Any number of clocks MUST be able to run at once.
- **FR-021**: A clock reaching zero MUST be recorded by the server and shown on every screen, and MUST NOT record a result.
- **FR-022**: After a clock stops or runs out, the holder MUST be able to record pass or fail for a solo challenge. A result MUST NOT be recordable before the clock has been started, except by the host.
- **FR-023**: A player MUST NOT be able to change a recorded result, restart a stopped clock, or reset a clock.
- **FR-024**: The time taken MUST be kept with the result and shown.

**Swapping**

- **FR-025**: Two teammates whose clocks have never started MUST be able to exchange challenges, started by either of them and taking effect at once. A matched challenge keeps its opponent.
- **FR-026**: A player whose clock has started or who has a result MUST NOT take part in a swap.

**Host**

- **FR-027**: The host MUST be able to do for any player everything that player or their opponent can do, and additionally: pause, resume, and reset a clock; record a result without a clock; change a recorded result until the event finishes; change a time limit; redraw or choose an opponent; swap two teammates' unstarted challenges; and replace an unstarted challenge with a newly dealt one.
- **FR-028**: The host MUST choose, before starting, whether to play or sit out; a playing host has both a player's controls for their own challenge and the host's overrides.
- **FR-029**: The host MUST be warned with names when finishing while challenges have no result, and MUST be able to finish regardless.

**What each role sees**

- **FR-030**: Nothing in this event is private. Every role MUST see every player's challenge, instructions, form, opponent, time limit, clock, time taken, and result, and each team's tally.
- **FR-031**: Which challenges remain undealt MUST NOT be shown to anyone during play.
- **FR-032**: A player's phone MUST put their own challenge and its controls first, then challenges they are the opponent for, then their team.
- **FR-033**: The shared screen MUST show up to six running clocks at once and rotate beyond that; with none running it MUST show every team's players, challenges, and results and who is still to play. It MUST NOT show the platform's "check your phones" banner, since play is not waiting on phones.
- **FR-034**: Controls a person may not use MUST NOT be shown to them.

**Results**

- **FR-035**: The admin MUST be able to set the pass points (default 100), the teammate points (default 50), and the default time limit (default 60 seconds) when adding the event.
- **FR-036**: At finish each player MUST receive the pass points if their own challenge was passed, plus the teammate points for each teammate whose challenge was passed. Nothing is deducted for a fail.
- **FR-037**: Points possible for a player MUST be the pass points if their own challenge has a result, plus the teammate points for each teammate whose challenge has a result.
- **FR-038**: The event's own team result MUST be the number of its challenges passed.
- **FR-039**: The event MUST report as played every challenge whose clock was started or whose result was recorded, at finish and at cancel.

## Platform Capabilities This Event Relies On

All exist in the platform specification; none is new.

- Teams formed and named by the platform; late arrivals placed by the host's prompt.
- Per-role screens and the shared screen (platform FR-066 to FR-075).
- Server-side deadlines (platform FR-029) and public information on the live update (FR-029a), used for clocks and results.
- A library per event type with usage history, bulk import, and event-defined refusal rules (platform FR-034 to FR-037b).
- A host who may also play, and hand-over of the host role (platform FR-039 to FR-044).

## Success Criteria

- **SC-001**: A player can go from opening the event to a running clock in two taps.
- **SC-002**: With sixteen players, every player has a recorded result within thirty minutes of the event starting in a trial with real players.
- **SC-003**: A clock reaching zero is shown on every screen within two seconds, including when the holder's phone is asleep.
- **SC-004**: In every finished event, each player's tournament points equal the pass points for their own pass plus the teammate points for each teammate's pass.
- **SC-005**: No player can record or change a result for a challenge that is not theirs and that they are not the opponent for, in a test of every player action from every other player's device.
- **SC-006**: A host can run and record a challenge for a player without a phone in four taps or fewer.
- **SC-007**: A helper can add twenty challenges by pasting in under three minutes.
- **SC-008**: Existing challenge names and instructions are all present after the upgrade.

## Assumptions

- Results are recorded on trust by the players themselves, in front of the room; the host's override settles disputes.
- A draw in a matched challenge is a fail for the holder.
- One event gives each player one challenge; a second go is a second event.
- Uneven team sizes are accepted: a larger team has more chances to earn teammate points and a correspondingly larger points possible.
- The opponent's team may send whoever it likes; no limit is placed on how often one person is the opponent.
- Challenges need whatever equipment the group is using (for example a console); the app does not manage it.
