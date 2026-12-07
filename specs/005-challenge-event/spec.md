# Feature Specification: Timed Challenge Event

**Feature Branch**: `005-challenge-event`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "Turn the existing challenge game into an event type for the tournament platform. Today the host draws a surprise video game challenge for a player from a prepared list, runs that player's countdown timer, and finishes the challenge; a challenge is never drawn twice in one night; several players can each have their own challenge and timer going at once. Keep it playing the way it does now, with the smallest changes the platform requires."

## Scope

This is an event type for the [modular tournament platform](../003-modular-tournament-system/spec.md) and follows its [event plugin contract](../003-modular-tournament-system/contracts/event-plugin.md). It brings back the challenge-and-timer game that the platform removes from the old game night screen (platform FR-032).

The game is unchanged at heart. The host picks a player and draws a surprise challenge for them from a deck of prepared video game challenges. The challenge's name and instructions appear for everyone. The host sets a time, runs that player's countdown, and decides when the challenge is over. Each player has at most one challenge on the go, several players can be on the clock at once, and no challenge comes up twice in a night. In the app it is called **Timed Challenge**.

Things marked **New** below do not exist in today's game. Each is small and comes almost free with the platform.

### What changes from today

1. **It is one event inside a tournament.** Today challenges can be drawn for the whole length of a game night. Now they are drawn between the host starting the Timed Challenge event and finishing it.
2. **The host rules on each challenge, and that is what scores.** Today finishing a challenge awards nothing; somebody taps the +100 or −100 button on the scoreboard, and anyone with the join code can do that. Those buttons are gone from the platform. Instead the single "Finish challenge" button becomes two: **Completed** (the player earns the challenge points, 100 unless the admin changed it) and **Not completed** (no points).
3. **Points reach the tournament when the event finishes.** During the event the screens show a running tally for this event only. The tournament scoreboard changes once, when the host finishes the event.
4. **The challenge list becomes this event's library.** Today the list is supplied with the app and cannot be edited from any screen. Now challenges are added, edited, pasted in bulk, and retired in the platform's library area. The eight supplied challenges are carried over as the starting library. Retiring a challenge replaces today's hidden "enabled" switch.
5. **An empty deck stops the event from starting.** Today the game runs with an empty challenge list and shows a message. Now the host is told to add challenges before the event can start.
6. **Time running out is recorded by the server.** Today the timer already counts down to a deadline kept by the server, but "Time is up!" is worked out by each screen. Now the server itself marks the time as up, so it happens even if the host's phone is asleep, and every screen agrees.
7. **Only the event's host has the controls.** Today they belong to whoever holds the host link. Now they belong to the event's current host, who may be the admin or a player the admin handed the event to.
8. **Teams are not part of it.** Today the team standings sit beside the challenges without affecting them. This is an individual event and shows no teams.

Not included in this version: a team form of the game, challenges worth different amounts, sounds, pictures or video on challenges, players controlling their own clock, and automatic rulings when time runs out.

## Declarations

| Declaration                            | Value                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Name and key                           | Timed Challenge, `timed-challenge`                                                                                 |
| Kind                                   | Individual                                                                                                         |
| Teams                                  | Not applicable                                                                                                     |
| Players                                | 1 or more; no upper limit beyond the platform's                                                                    |
| Host may play                          | Yes. Nothing is hidden from the room during play, and the challenge drawn is random.                               |
| Phones needed by every player          | No. The host runs everything; a player's phone only shows what is happening.                                       |
| Late join                              | On by default                                                                                                      |
| Ties                                   | Settles ties itself. There are no places to win, so players level on points simply stay level.                     |
| Options (admin, when adding the event) | Points for a completed challenge (default 100); starting timer length (default 60 seconds)                         |
| Setup (host, before Start)             | Optional. Which challenges are in the deck (default: every available challenge)                                    |
| Library                                | Challenges: a name, instructions, and an optional suggested time                                                   |
| Timers                                 | One countdown per player's challenge, set and controlled by the host. When it ends, the screens say "Time is up!". |

## User Scenarios & Testing

### User Story 1 - Draw a challenge for a player and rule on it (Priority: P1)

The host picks a player and draws. A challenge the room has not seen tonight appears with its name and instructions under that player's name. When the player has had their go, the host marks it Completed or Not completed, and can then draw that player another.

**Why this priority**: This is the event. Everything else supports it.

**Independent Test**: Start the event with two players, draw for each, confirm each gets a different challenge shown with its instructions, mark one Completed and one Not completed, and see only the first player's event tally rise by 100.

**Acceptance Scenarios**:

1. **Given** the event is running and challenges remain in the deck, **When** the host draws for a player, **Then** one challenge is picked at random from those left, and its name and instructions are shown under that player's name on every screen.
2. **Given** a challenge has been drawn in this event, **When** the host draws again for any player, **Then** that challenge is never picked again.
3. **Given** a player has a challenge that has not been ruled on, **When** the host looks at that player, **Then** no draw control is offered, and a draw attempted anyway is refused with the reason.
4. **Given** two players each have a challenge under way, **When** the host rules on one, **Then** the other player's challenge and timer are unchanged.
5. **Given** a player's challenge is under way, **When** the host marks it Completed, **Then** the round is closed, its timer stops, the player's event tally rises by the challenge points, and every screen shows the challenge as completed.
6. **Given** a player's challenge is under way, **When** the host marks it Not completed, **Then** the round is closed, its timer stops, the tally does not change, and every screen shows the challenge as not completed.
7. **Given** a player's challenge has been ruled on, **When** the host looks at that player, **Then** "Draw next challenge" is offered.
8. **Given** every challenge in the deck has been drawn, **When** anyone looks at the event, **Then** it says the full deck has been played, and the host cannot draw.
9. **Given** two draws are made at almost the same moment with one challenge left, **When** both are handled, **Then** one player gets the challenge and the other draw is refused because none remain.
10. **Given** a device that is not the host's, **When** it tries to draw or rule, **Then** nothing changes.

---

### User Story 2 - Run each player's timer (Priority: P1)

For each drawn challenge the host sets a time and starts a countdown that everyone can see. The host can pause, resume, and reset it. When it reaches zero the screens say time is up; the host still decides how the challenge went.

**Why this priority**: The clock is what makes the challenges a game, and it is half of what the existing screen does.

**Independent Test**: Draw for two players, start a 5-second timer for one and an 8-second timer for the other, pause and resume the first, and verify each countdown is shown correctly on a second device, that pausing one does not affect the other, and that each says "Time is up!" at zero.

**Acceptance Scenarios**:

1. **Given** a challenge has just been drawn, **When** the host looks at its timer, **Then** the time is already filled in with the challenge's suggested time, or the event's starting timer length if it has none, and the host can change it.
2. **Given** a time of at least one second, **When** the host taps Start, **Then** the countdown begins and every screen shows the time remaining for that player.
3. **Given** the host enters zero, a negative number, or nothing, **When** they try to start, **Then** the timer does not start and they are told a positive time is needed.
4. **Given** a running timer, **When** the host taps Pause, **Then** the countdown stops at the time remaining on every screen, and Resume continues from exactly there.
5. **Given** a running, paused, or expired timer, **When** the host taps Reset, **Then** the timer returns to ready, the challenge stays with the player, and the round is not finished.
6. **Given** a running timer, **When** it reaches zero, **Then** every screen shows "Time is up!" for that player without anyone acting, no ruling is made, and no points change.
7. **Given** time is up, **When** the host sets a time and taps Start, **Then** a fresh countdown begins for the same challenge.
8. **Given** two players have timers, **When** the host starts, pauses, resumes, or resets one, or one runs out, **Then** the other is unchanged.
9. **Given** a challenge whose timer was never started, **When** the host rules on it, **Then** the ruling is accepted; the timer is optional.
10. **Given** a running timer, **When** the same moment is viewed on two devices, **Then** the times remaining differ by no more than one second.

---

### User Story 3 - Finish the event and award points (Priority: P1)

When the host finishes the event, each player receives the challenge points for every challenge they completed. The points possible for a player is what they would have earned by completing every challenge they were ruled on.

**Why this priority**: Without it the event contributes nothing to the tournament.

**Independent Test**: Run an event in which one player completes two of three challenges and another completes one of one; finish, and verify the first is recorded with 200 points out of 300 and the second with 100 out of 100.

**Acceptance Scenarios**:

1. **Given** rulings have been made, **When** the host finishes the event and confirms, **Then** each player receives the challenge points multiplied by the number of challenges they completed.
2. **Given** the same event, **When** results are recorded, **Then** each player's points possible is the challenge points multiplied by the number of their challenges that were ruled Completed or Not completed.
3. **Given** a player in the event was never drawn a challenge, **When** results are recorded, **Then** they receive zero points out of zero possible.
4. **Given** challenges are still under way, **When** the host asks to finish, **Then** they are told how many are still open; if they confirm, those are closed without a ruling and count for nothing.
5. **Given** two players finish with the same points, **When** results are recorded, **Then** both keep those points and no tie-breaker is offered.
6. **Given** the admin set the challenge points to 250 when adding the event, **When** a challenge is completed, **Then** it is worth 250.
7. **Given** the event is cancelled, **When** it closes, **Then** no tournament points are awarded and the challenges that were drawn are still recorded as played.
8. **Given** the event has finished, **When** anyone opens it from the event list, **Then** they see each player's challenges and how each was ruled.

---

### User Story 4 - Follow along on the shared screen and phones (Priority: P2)

**New.** The shared screen shows every challenge under way with its player, instructions, and countdown, large enough to read across the room. A player's own phone puts their challenge first. People just watching get the same information on a phone-sized screen.

**Why this priority**: Today everyone crowds round one board. With the platform's shared screen and check-in, the same information reaches the room and each player's hand at no extra effort for the host.

**Independent Test**: With the display open and a player and a spectator device connected, draw and time one challenge and verify all three show the player, challenge, instructions, countdown, "Time is up!", and the ruling at the right moments, with no controls on any of them.

**Acceptance Scenarios**:

1. **Given** challenges are under way, **When** anyone looks at the shared screen, **Then** each shows the player's name, the challenge name, its instructions, and the time remaining or its timer state.
2. **Given** a timer runs out, **When** anyone looks at the shared screen, **Then** that player's card clearly signals that time is up, in words as well as colour.
3. **Given** no challenge is under way, **When** anyone looks at the shared screen, **Then** it shows the event's tally for each player, the most recent rulings, and how many challenges are left in the deck.
4. **Given** a player is drawn a challenge, **When** they look at their phone, **Then** their own challenge, instructions, and countdown are at the top, above everyone else's.
5. **Given** a player has no challenge at the moment, **When** they look at their phone, **Then** it says a surprise challenge will appear there, and shows their tally and the other players' challenges.
6. **Given** a player, spectator, or shared screen, **When** it shows the event, **Then** it offers no control that changes anything.
7. **Given** a phone was asleep, **When** it wakes, **Then** it shows the current challenges and correct times remaining.

---

### User Story 5 - Keep a library of challenges (Priority: P2)

**New.** Before the night, someone with library access adds challenges, fixes their wording, pastes in a batch, or retires ones the group is tired of. The library shows when each challenge was last played.

**Why this priority**: The supplied list has eight challenges and no way to change it, so a regular group sees the same ones every night. The platform's library gives this for almost nothing.

**Independent Test**: Add a challenge, try to add another with the same name and see it refused, paste five lines and see each marked new, refused, or invalid, retire one, then run an event and confirm the retired one is never drawn and the played ones show the date.

**Acceptance Scenarios**:

1. **Given** the library area, **When** a challenge is added with a name and instructions, **Then** it is saved and can be drawn in later events.
2. **Given** a challenge exists, **When** another is added whose name matches after ignoring capitals and spacing, **Then** it is refused and the existing challenge is shown.
3. **Given** a challenge, **When** a suggested time is added to it, **Then** that time is filled in on the timer whenever the challenge is drawn.
4. **Given** many challenges written elsewhere, **When** they are pasted in as one line each, **Then** a preview marks each line as new, refused, or invalid, and only the confirmed lines are saved.
5. **Given** a challenge has been played, **When** someone views it in the library, **Then** it shows when and in which tournaments it was played, and it can still be edited.
6. **Given** a challenge is retired, **When** any later event draws, **Then** it is never picked, and it can be brought back.
7. **Given** the platform is first installed, **When** the library is opened, **Then** the eight challenges supplied with today's game are there.

---

### User Story 6 - Choose the deck before starting (Priority: P2)

**New.** By default the deck is every available challenge, exactly as today, and the host need not open setup at all. A host who wants to can leave particular challenges out, or leave out everything the group has played on earlier nights.

**Why this priority**: The default keeps today's behaviour. The choice is there for the night when half the list needs a game nobody brought.

**Independent Test**: Add the event and start it without opening setup, and verify the deck holds every available challenge. Add another, open setup, untick two challenges, start, and verify those two are never drawn.

**Acceptance Scenarios**:

1. **Given** the host never opens setup, **When** they start the event, **Then** the deck is every challenge that is not retired and has not already been drawn in an earlier Timed Challenge event of this tournament.
2. **Given** the host opens setup, **When** they look at the list, **Then** each challenge shows its name, instructions, suggested time, and when it was last played, and can be ticked in or out.
3. **Given** the host turns on "Leave out challenges played on earlier nights", **When** the deck is made, **Then** only challenges that have never been played in any tournament are in it.
4. **Given** the choices made, **When** setup is viewed, **Then** it shows how many challenges are in the deck and warns, without blocking, when there are fewer than the number of checked-in players.
5. **Given** the deck would be empty, **When** the host tries to start, **Then** the start is refused with a reason that says to add challenges or loosen the choices.
6. **Given** setup was saved earlier and challenges have since been retired, played tonight, or edited, **When** the host taps Start, **Then** the deck is brought up to date and the host is shown what changed.

---

### User Story 7 - Fix mistakes during play (Priority: P2)

**New.** The host can skip a challenge that cannot be played and can change a ruling made by mistake.

**Why this priority**: Rulings now carry points, so a slip of the thumb needs a way back; and a random draw will sometimes produce a challenge nobody can play tonight.

**Independent Test**: Draw a challenge, skip it, draw again and see a different one; mark it Not completed, change the ruling to Completed, and verify the tally rises by 100 once.

**Acceptance Scenarios**:

1. **Given** a challenge is under way, **When** the host taps Skip and confirms, **Then** the round is closed with no ruling, its timer stops, it counts for nothing in points or points possible, and the host can draw again for that player.
2. **Given** a challenge was skipped, **When** the host draws again in this event, **Then** the skipped challenge is not picked.
3. **Given** a challenge was ruled on, **When** the host changes the ruling before the event finishes, **Then** the tally and every screen reflect the new ruling.
4. **Given** the event has finished, **When** a ruling turns out to be wrong, **Then** the admin corrects the points with the platform's event correction.

### Edge Cases

- A player joins after the event started: they appear in the player list with no challenge, and the host can draw for them.
- A player is marked away or removed while their challenge is under way: the challenge is closed without a ruling and its timer stops; they keep the points for challenges already completed.
- An away player comes back during the event: the host can draw for them again.
- A player has no phone: the host draws, times, and rules for them exactly as for anyone else.
- The host is also playing: their challenges are drawn and ruled like any player's, by themselves.
- The host changes mid-event: the new host gets the controls with every challenge and timer as it was; a paused timer stays paused.
- A timer runs out while every phone is asleep: it is marked as up as long as any device, such as the shared screen, has the tournament open, and otherwise the moment one does.
- A paused timer is left paused: it stays paused until the host resumes, resets, or rules.
- The host starts a timer, then taps Start again by accident: the second tap does nothing, because a running timer cannot be started.
- More challenges are under way than fit on the shared screen (more than six): the shared screen moves through them in turn, always showing any whose time has just run out.
- There are more players than challenges: the host is warned in setup, the event runs, and some players get none.
- Every challenge has been drawn while some are still under way: those can still be timed and ruled on; only drawing stops.
- The same event type is added twice in one tournament: the second event's deck leaves out what the first drew.
- A challenge is edited in the library while an event that drew it is running: the running event keeps the wording it started with.
- Instructions are very long: screens show them in full on phones and shorten them on the shared screen when several challenges are showing.

## Requirements

### Functional Requirements

**Library**

- **FR-001**: A challenge MUST have a name of 1 to 100 characters and instructions of 1 to 1,000 characters, as today. **New:** it MAY have a suggested time in whole seconds.
- **FR-002**: The library MUST refuse a challenge whose name matches an existing challenge's name after ignoring capitals and spacing, including a retired one, and MUST show the existing challenge.
- **FR-003**: **New.** Challenges MUST be able to be added, edited, retired, and brought back in the platform's library area. A challenge that has been played MUST remain editable. A retired challenge MUST never be drawn.
- **FR-004**: **New.** The library MUST accept many challenges pasted as one line each (name, instructions, and optionally a suggested time), show each line as new, refused, or invalid before saving, and save only what is confirmed.
- **FR-005**: **New.** Wherever challenges are listed in the library or in setup, each MUST show when and in which tournaments it was played.
- **FR-006**: The eight challenges supplied with the existing game MUST be present in the library when the event type is first available. No other challenges are supplied.
- **FR-007**: A challenge MUST be recorded as played in a tournament once it has been drawn in an event of that tournament, whether it was then completed, not completed, skipped, or left open, and whether the event finished or was cancelled.

**Options and setup**

- **FR-008**: The admin MUST be able to set, when adding the event, the points for a completed challenge (a whole number from 0 to 10,000, default 100) and the starting timer length (a whole number of seconds from 1 to 86,400, default 60).
- **FR-009**: Setup MUST be optional. An event started without setup being opened MUST use every available challenge as its deck.
- **FR-010**: The deck MUST never contain a retired challenge or a challenge already drawn in an earlier Timed Challenge event of the same tournament.
- **FR-011**: **New.** In setup the host MUST be able to leave individual challenges out of the deck and to turn on "Leave out challenges played on earlier nights" (off by default).
- **FR-012**: **New.** Setup MUST show the number of challenges in the deck and MUST warn, without blocking, when it is smaller than the number of checked-in players.
- **FR-013**: The event MUST NOT start with an empty deck, and the reason given MUST say to add challenges or loosen the choices.
- **FR-014**: At Start the deck MUST be brought up to date with the library: challenges retired or played in this tournament since setup was saved are removed, wording and suggested times are refreshed, and the host is shown what changed. The names, instructions, and suggested times in the deck MUST then stay fixed for the life of the event.

**Drawing and ruling**

- **FR-015**: Host actions MUST be: draw a challenge for a player; start, pause, resume, and reset a player's timer; mark a challenge Completed or Not completed; skip a challenge; change a ruling; and finish the event. Players, spectators, and the shared screen have no actions.
- **FR-016**: Drawing MUST pick one challenge at random, with every challenge left in the deck equally likely, assign it to the chosen player, and remove it from the deck for the rest of the event.
- **FR-017**: A player MUST have at most one challenge under way at a time. A draw for a player who has one MUST be refused with the reason. Different players MAY have challenges under way at the same time.
- **FR-018**: A draw MUST be refused, with a message that the full deck has been played, when no challenge is left; and MUST be refused for a player who is away, removed, or not in the event.
- **FR-019**: When draws arrive together, each challenge MUST be assigned at most once.
- **FR-020**: Marking a challenge Completed MUST close the round, stop its timer, and add the challenge points to the player's event tally. Marking it Not completed MUST close the round and stop its timer with no points. Either MUST be possible at any time after the draw, whether or not the timer was ever started.
- **FR-021**: **New.** Skipping MUST close the round with no ruling and stop its timer after a confirmation. A skipped challenge MUST NOT return to the deck and MUST NOT count toward points or points possible.
- **FR-022**: **New.** The host MUST be able to change any ruling in this event between Completed and Not completed until the event finishes, and the tally MUST follow.
- **FR-023**: After a player's round is closed, the host MUST be able to draw that player another challenge.
- **FR-024**: The host MUST be able to finish the event at any time. If challenges are under way, the host MUST be told how many and, on confirming, they MUST be closed without a ruling.

**Timers**

- **FR-025**: Each drawn challenge MUST have its own timer, which starts in the ready state with a time already filled in: the challenge's suggested time if it has one, otherwise the event's starting timer length. The host MUST be able to change the time before starting.
- **FR-026**: Start MUST require a whole number of seconds from 1 to 86,400 and MUST be available only when the timer is ready or time is up. A rejected time MUST leave the timer unchanged and say that a positive time is needed.
- **FR-027**: Pause MUST be available only while running and MUST keep the time remaining. Resume MUST be available only while paused and MUST continue from the time remaining. Reset MUST be available while running, paused, or when time is up, MUST return the timer to ready, and MUST NOT close the round.
- **FR-028**: When a running timer reaches zero, it MUST be marked as time up without anyone acting, as long as any device is viewing the tournament. Time running out MUST NOT make a ruling, close the round, or change any points.
- **FR-029**: An action on one player's timer, or one timer running out, MUST NOT change any other player's challenge or timer.
- **FR-030**: Closing a round by a ruling or a skip, a player leaving, and the event finishing or being cancelled MUST each stop the timers concerned for good.
- **FR-031**: Every countdown MUST be shown from the server's clock, so that devices agree to within one second.

**Players coming and going**

- **FR-032**: A player who joins late MUST be added with no challenge and an event tally of zero, and the host MUST be able to draw for them.
- **FR-033**: When a player is marked away or removed, any challenge they have under way MUST be closed without a ruling; challenges already ruled on MUST stand. If they return during the event, the host MUST be able to draw for them again.
- **FR-034**: The event MUST NOT wait on, or need anything from, a player's phone.

**What each role sees**

- **FR-035**: Nothing about a drawn challenge is private. Every role MUST see, for every player in the event: the challenge under way with its name and instructions, its timer state (ready, running, paused, time is up) and time remaining; past challenges with how each ended (completed, not completed, skipped); the event tally; and how many challenges are left in the deck.
- **FR-036**: Which challenges are still in the deck MUST NOT be shown to anyone during play, including the host. Only the host's setup screen and the library area show them.
- **FR-037**: The host's screen MUST list every player with their challenge, timer, and controls, or a draw control when they have none, together with how many challenges each player has had, so that the host can share them out evenly.
- **FR-038**: **New.** A player's phone MUST show that player's own challenge, instructions, and countdown first, then their tally, then the other players. With no challenge it MUST say that a surprise challenge will appear there.
- **FR-039**: **New.** The shared screen MUST show every challenge under way with player, challenge name, instructions, and countdown, readable from across the room, and MUST signal time up in words as well as colour. With more than six under way it MUST move through them in turn. With none under way it MUST show the tallies, the most recent rulings, and the number of challenges left.
- **FR-040**: **New.** The spectator screen MUST show the same information as the shared screen, sized for a phone, with no controls.
- **FR-041**: Timer states and outcomes MUST be distinguishable without relying on colour alone.
- **FR-042**: The platform's "check your phones" banner MUST NOT be used; no step of this event needs players to act on their phones.

**Results**

- **FR-043**: At finish each player MUST receive the challenge points multiplied by the number of their challenges ruled Completed. This applies equally to late joiners and to players who left.
- **FR-044**: Points possible for a player MUST be the challenge points multiplied by the number of their challenges ruled Completed or Not completed. Skipped and unruled challenges MUST NOT count. A player with no ruled challenges MUST be recorded with zero points out of zero possible.
- **FR-045**: The event MUST settle ties itself: players level on points keep the same points, and no tie-breaker is requested.
- **FR-046**: A host who is also playing MUST be scored like any other player. A host who is not playing receives nothing.
- **FR-047**: A finished event MUST show each player's challenges and rulings to everyone.
- **FR-048**: A cancelled event MUST award nothing and MUST still record the challenges it drew as played.

## Platform Capabilities This Event Relies On

All are specified in the platform's documents; listed here so the dependency is explicit.

- Event type declarations and start limits (platform FR-018, FR-019); late join for individual events (FR-021); away and removed players keeping their points (FR-012, FR-025).
- A host screen, player screen, shared-screen view, and spectator view per event type (platform FR-026), with actions accepted only from the host and applied once, in order (FR-028).
- Time limits that take effect by themselves and countdowns that agree across devices (platform FR-029).
- Public event information carried on the live update, used for timer changes and rulings (platform FR-029a).
- An event type that settles its own ties (platform FR-029b).
- Optional setup (platform FR-033), re-checked against the library at Start (FR-037d).
- A library per event type (platform FR-034) with usage recorded at finish and cancel and shown wherever the library is viewed (FR-035), access by PIN or by the event's host (FR-036, FR-037), an event type's own rules for refusing and editing items (FR-037a), and bulk import (FR-037b).
- Hosts: handing over and taking back (platform FR-039 to FR-043), and a host who may also play (FR-044).
- Points and points possible recorded per player at finish (platform FR-024, FR-047), admin corrections to a finished event (FR-050), and confirmation before finishing or cancelling (FR-081).
- Display mode following the running event (platform FR-073, FR-075) and the accessibility targets (FR-085).

File attachments (platform FR-037c), tie-breakers (FR-029c, FR-029d), teams and team naming (FR-054 to FR-066), and the "check your phones" banner (FR-074) are not used.

### New platform capability

**None is required.** One refinement would make FR-010 exact:

- When an event's setup looks at its library, the platform tells it when and in which tournament each item was used, but not which tournament the event itself belongs to. Until the platform marks "used in this tournament", this event treats a challenge played within the last twelve hours as played tonight. For a normal evening the result is the same.

## Success Criteria

- **SC-001**: A host can draw a challenge for a player and have its timer running in under 15 seconds and three taps.
- **SC-002**: Across 200 draws in tests, including draws made at the same moment, no challenge is assigned twice in one event, and none already played in the same tournament is assigned.
- **SC-003**: With two or more timers going, an action on one or the expiry of one leaves the others unchanged in 100% of tested cases.
- **SC-004**: The time remaining shown for the same challenge on any two devices differs by no more than one second, and "Time is up!" appears on every viewing device within two seconds of zero.
- **SC-005**: Every player's recorded points equal the challenge points multiplied by their completed challenges, and their points possible equal the challenge points multiplied by their ruled challenges, in 100% of tested cases.
- **SC-006**: Attempts by a player, spectator, or shared-screen device to draw, control a timer, or rule are rejected in 100% of tested cases.
- **SC-007**: An event added with no setup and started on a library of at least one challenge is playable with no further preparation.
- **SC-008**: A helper can add 10 challenges one at a time in under 10 minutes, or 30 by pasting in under 3, without instruction.
- **SC-009**: A challenge's name and countdown on the shared screen can be read from three metres with up to six challenges under way.
- **SC-010**: A first-time host who has used the existing challenge screen can run a round for four players, from Start to Finish, without help.

## Assumptions

- Whether a challenge was completed is the host's call, made by watching the player. The app does not check it.
- The timer is a guide for the room. A challenge can be completed after time is up, or not completed with time to spare, if the host says so.
- Challenges are video game challenges written to work with whatever games the group has; the instructions say what is needed.
- The host shares challenges out among players as they see fit. The app shows how many each has had and does not enforce turns.
- A host who also plays rules on their own challenges, as in any friendly game.
- Bonus points or penalties outside a ruling are given by the admin with the platform's score adjustment.
- Challenges played on game nights before this feature have no recorded history; "last played" starts empty.
- The length limit on a timer (24 hours) exists only to catch typing mistakes.
- A team form of this game, if wanted, would be a separate event type, as the platform requires.
