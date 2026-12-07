# Feature Specification: Challenges Event

**Feature Branch**: `005-challenge-event`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "The existing game challenge event. Challenges are pass or fail and score for the player and their team. Players start their own clock, or their opponents do in matched games, which can be one against one, two against two, and so on. Opponents are drawn at random from other teams and can play several times. Teammates can swap challenges. Challenges show the equipment they need; the admin selects what is available, and a player takes their challenge when its equipment is free. Players handle their own clock and ruling; the host keeps overrides. Repeats are allowed, with a switch to use new challenges first."

## Scope

This turns the app's existing challenge game into an event type for the [modular tournament platform](../003-modular-tournament-system/spec.md), following its [event plugin contract](../003-modular-tournament-system/contracts/event-plugin.md). In the app it is called **Challenges**.

Every player is dealt one challenge. When the equipment it needs is free they play it against the clock, alone or as a side against opponents from another team, record whether they passed, and score for themselves and their team.

### Words used here

- **Holder**: the player a challenge was dealt to. It is their challenge and their pass or fail.
- **Partners**: teammates the holder brings in for a matched challenge with sides of two or more.
- **Opponents**: players from one other team who play against the holder's side.

### What changes from today

1. It is one event inside a tournament, with a Start and a Finish, not something drawn all night.
2. Everyone is dealt a challenge at the start; today the host draws one for a player on demand.
3. Challenges score. Today nothing scores and points are tapped in by hand.
4. It is a team event, using the tournament's teams; today teams play no part.
5. Players run their own clock and record their own result on their phones; today only the host has controls. The host keeps every control as an override.
6. **New**: matched challenges, played against opponents from another team, with sides of one or more.
7. **New**: teammates can swap challenges.
8. **New**: challenges name the equipment they need, the host says what is available, and equipment in use limits what can run at once.
9. The challenge list becomes an editable library with bulk paste and a record of when each was last played; today it is eight fixed challenges. The eight carry over.
10. Time running out is recorded by the server, so it does not depend on the holder's phone.
11. **New**: shared-screen and spectator views, though the event is fully playable without the shared screen.

12. **New**: challenges can allow several attempts.

Not included in this version: per-challenge point values, pictures or video on challenges, points for opponents, and a second challenge per player within one event.

## Declarations

| Declaration                            | Value                                                                                                                                                |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name and key                           | Challenges, `challenges`                                                                                                                             |
| Kind                                   | Team                                                                                                                                                 |
| Teams                                  | 2 to 8                                                                                                                                               |
| Players                                | 2 or more; no upper limit beyond the platform's                                                                                                      |
| Host may play                          | Yes. Whether the host plays follows the platform's sit-out switch. Nothing in this event is hidden.                                                  |
| Phones needed by every player          | No. The host can run the clock and record the result for anyone.                                                                                     |
| Late join                              | On by default                                                                                                                                        |
| Ties                                   | Settles its own. There are no places; teams level on share passed are shown level.                                                                   |
| Options (admin, when adding the event) | Points for your own pass (default 100); team bonus (default 100); default time limit (default 60 seconds)                                            |
| Setup (host, before Start; optional)   | Equipment available and how many of each; challenges to leave out; "Use new ones first" (default off)                                                |
| Library                                | Equipment list; challenges with name, instructions, solo or matched and side size, equipment needed, attempts and passes needed, optional time limit |
| Timers                                 | One countdown per challenge. Reaching zero is a signal only and rules nothing. A fifteen-second undo after a player's tap.                           |

## User Scenarios & Testing

### User Story 1 - Deal, play, and record a challenge (Priority: P1)

When the event starts every player is dealt a challenge and has a moment to read it. Once play opens, a player whose equipment is free starts their own clock, attempts the challenge, stops the clock, and records whether they passed.

**Why this priority**: This is the event.

**Independent Test**: Start the event with four players in two teams; open play; on one phone start the clock, tap Done, record a pass, and verify that player shows as passed with their time and that their team shows one more passed.

**Acceptance Scenarios**:

1. **Given** the event starts, **When** teams are formed and named, **Then** every player on the roster holds one challenge, everyone can see who holds which, and the screens show three lines of rules and say play has not opened.
2. **Given** play has not opened, **When** a player looks at their phone, **Then** they can read their challenge and arrange swaps but cannot start.
3. **Given** the host taps "Open play", **When** a holder's equipment is free and they are not on another clock, **Then** their phone offers Start.
4. **Given** a holder taps Start on a solo challenge, **When** the clock begins, **Then** a countdown for its time limit runs on every screen and its equipment shows as in use.
5. **Given** a clock is running, **When** the holder or any of their teammates taps Done, **Then** the clock stops and shows the time taken, and the holder is asked whether they passed or failed.
6. **Given** a clock reaches zero, **When** nobody has tapped Done, **Then** the screens show that time ran out, the phones of those playing sound and vibrate, nothing is ruled, and the holder is still asked whether they passed or failed.
7. **Given** the holder records pass or fail, **When** it is saved, **Then** every screen shows the result, with "Time ran out" beside it if it did, and the equipment is free again.
8. **Given** a player has just tapped Start, Done, or a result, **When** fifteen seconds have not passed, **Then** they can undo it, and an undone Start frees the equipment.
9. **Given** fifteen seconds have passed, **When** the player looks for undo, **Then** it is gone and only the host can change it.
10. **Given** challenges that need different equipment or none, **When** their holders start, **Then** their clocks run at the same time.

---

### User Story 10 - Challenges with several attempts (Priority: P2)

A challenge can allow more than one attempt: pass on any one of three tries, pass all three, or win a best-of-three against opponents.

**Independent Test**: Deal a challenge with three attempts needing one pass; fail the first attempt, verify "Attempt 2 of 3" and that the equipment is still held, pass the second, and verify the challenge is recorded as passed.

**Acceptance Scenarios**:

1. **Given** a challenge with several attempts, **When** it is shown, **Then** every screen says how many attempts it has and how many passes are needed, and during play which attempt is under way and how many have been passed.
2. **Given** an attempt's clock has stopped or run out, **When** the holder records that attempt as passed or failed, **Then** it is counted and, unless the challenge is decided, "Next attempt" is offered.
3. **Given** the holder starts the next attempt, **When** the clock begins, **Then** it has the full time limit again.
4. **Given** attempts remain, **When** the holder is between attempts, **Then** the equipment stays theirs and nobody else can take it.
5. **Given** the passes needed have been reached, **When** the last one is recorded, **Then** the challenge is a pass and ends, with remaining attempts unused.
6. **Given** the passes needed can no longer be reached, **When** that attempt is recorded, **Then** the challenge is a fail and ends.
7. **Given** a challenge has been started, **When** the holder chooses to end it as a pass or as a fail at any moment, **Then** any running clock stops, the challenge is recorded that way, and the equipment is freed.
8. **Given** a matched challenge with several games, **When** each game ends, **Then** the holder and an opponent agree who won that game as for any matched result, an opponent starts each game's clock, and the holder's side passes on reaching the wins needed.
9. **Given** a matched challenge with several games, **When** the holder ends it early, **Then** ending it as a fail takes effect at once, and ending it as a pass needs an opponent to agree.

---

### User Story 2 - Equipment (Priority: P1)

Each challenge says what equipment it needs. The host says what is on hand tonight, only playable challenges are dealt, and a piece of equipment in use cannot be taken by someone else.

**Why this priority**: With one console, who can play when is decided by the console; the app must reflect that or the room will be confused.

**Independent Test**: Mark one console available and deal two challenges that need it; start the first and verify the second holder's Start is unavailable with the reason; record the first result and verify the second can start.

**Acceptance Scenarios**:

1. **Given** the library, **When** a challenge is edited, **Then** equipment can be chosen for it from the equipment list, or none.
2. **Given** the host opens setup, **When** they look at equipment, **Then** every item in the equipment list is shown, ticked as available with a count of one, and they can untick items or raise a count.
3. **Given** equipment is unticked, **When** challenges are dealt, **Then** no challenge that needs it is dealt.
4. **Given** play is open, **When** anyone looks at any screen, **Then** each piece of equipment shows as free or in use and by whom.
5. **Given** a holder's challenge needs equipment that is in use, **When** they look at their phone, **Then** Start is unavailable and says who is using it.
6. **Given** equipment becomes free, **When** several holders are waiting for it, **Then** the first to tap Start gets it and the others see it is taken.
7. **Given** two of an item are available, **When** two challenges that need it are started, **Then** both run and a third must wait.
8. **Given** a clock was stopped but no result recorded, **When** the host frees the equipment, **Then** others can start and the unrecorded challenge still awaits its result.
9. **Given** equipment breaks or is put away during the event, **When** the host marks it unavailable, **Then** unstarted challenges that need it are flagged for the host to replace.

---

### User Story 3 - Matched challenges (Priority: P1)

Some challenges are played against another team: one against one, two against two, or larger. The holder brings partners from their own team; opponents are drawn from another team and start the clock.

**Why this priority**: The owner's group plays matched games, and they change who controls the clock and how a result is decided.

**Independent Test**: Deal a two-against-two challenge; verify opponents from one other team are named; choose a partner; start the clock from an opponent's phone; have the holder and an opponent each record that the holder's side won; verify only the holder's team is credited.

**Acceptance Scenarios**:

1. **Given** a matched challenge with a side size is dealt, **When** it is shown, **Then** one other team is drawn at random and that many of its members are named as opponents.
2. **Given** a side size of two or more, **When** the holder looks at their challenge, **Then** they choose partners from their own team to fill their side.
3. **Given** a player has been an opponent or partner, **When** they are needed again, **Then** they can serve any number of times, and they still hold and play their own challenge.
4. **Given** opponents are named, **When** they or any member of their team picks different members of that team before the clock starts, **Then** those members become the opponents.
5. **Given** sides are filled, **When** the holder taps "Ready", **Then** the opponents' phones and the other screens show who is waiting for whom.
6. **Given** a matched challenge is ready, its equipment is free, and nobody involved is on another clock, **When** any opponent taps Start, **Then** the clock runs; the holder's side has no Start control.
7. **Given** a matched clock is running, **When** anyone on either side taps Done, **Then** the clock stops, and the holder and the opponents are each asked who won.
8. **Given** the holder and any one opponent give the same answer, **When** the second is saved, **Then** the result is recorded: "holder's side won" is a pass; "opponents won" or "draw" is a fail.
9. **Given** the holder and an opponent give different answers, **When** the second is saved, **Then** nothing is recorded, both sides are told there is a disagreement, and it is put to the host to settle.
10. **Given** any outcome, **When** points are worked out, **Then** opponents receive nothing for it.
11. **Given** an opponent or partner becomes unavailable before the clock starts, **When** the challenge is shown, **Then** a replacement opponent is drawn, or the holder is asked to choose another partner.
12. **Given** no other team can field enough players for the side size, **When** the challenge would be dealt or is waiting, **Then** it is not dealt, or is flagged for the host to replace.

---

### User Story 4 - Swap challenges within a team (Priority: P2)

Teammates can trade challenges so each plays the one that suits them, by asking and accepting. Nobody escapes playing one.

**Independent Test**: With two teammates who have not started, request a swap from one phone, accept on the other, and verify each now holds the other's challenge; start one, then verify no swap with that player is offered.

**Acceptance Scenarios**:

1. **Given** two teammates who have each not started, **When** one requests a swap with the other, **Then** the other's phone shows both challenges and asks them to accept or decline.
2. **Given** a swap request, **When** it is accepted, **Then** the two exchange challenges and everyone sees the change.
3. **Given** a swap request, **When** either player starts their challenge or the request is declined, **Then** the request ends and nothing changes.
4. **Given** a teammate has started or has a result, **When** a player looks for someone to swap with, **Then** that teammate is not offered.
5. **Given** a matched challenge is swapped, **When** the swap completes, **Then** the new holder faces the same opponents and chooses their own partners.
6. **Given** swapping is possible before play opens, **When** the host opens play, **Then** swapping remains possible for those who have not started.

---

### User Story 5 - Host overrides (Priority: P1)

The host can do anything a player can do for them, settles disagreements, and can correct anything recorded, in view of everyone.

**Why this priority**: Phones die, people step away, and self-recorded results will sometimes be wrong or disputed.

**Independent Test**: From the host device, start and stop the clock for a player without a phone, record a pass, settle a disagreement, change another player's pass to a fail, and verify every screen shows a line for each change.

**Acceptance Scenarios**:

1. **Given** any challenge, **When** the host uses its controls, **Then** the host can start, pause, resume, reset, and stop its clock and record or change its result.
2. **Given** the host changes anything a player recorded, **When** it is saved, **Then** every screen shows a line saying what the host changed.
3. **Given** a challenge not yet started, **When** the host changes its time limit, redraws or picks its opponents from another team, changes its partners, swaps it between teammates, or replaces it with a newly dealt one, **Then** the change is shown to everyone.
4. **Given** the host is playing, **When** they pick opponents for their own challenge, **Then** only members of other teams can be picked.
5. **Given** things need the host, **When** the host opens the event, **Then** a "Needs you" list comes first: disagreements, players without a phone, clocks at zero or stopped with no result for over a minute, waits of over two minutes, and challenges that cannot be played.
6. **Given** the host taps "Last call", **When** the screens update, **Then** they name everyone still to play.
7. **Given** the host is sitting out, **When** challenges are dealt, **Then** the host holds none and scores nothing.

---

### User Story 6 - Finish and score (Priority: P1)

When everyone has played, or the host decides to stop, each player scores for their own pass and shares a bonus according to how their teammates did.

**Why this priority**: The event must report points to the tournament, fairly for teams of any size.

**Independent Test**: With a team of three where two pass and one fails, finish and verify the two who passed receive 150 each (100 plus half the bonus) and the one who failed receives 100 (the full bonus).

**Acceptance Scenarios**:

1. **Given** every challenge has a result, **When** the host finishes, **Then** each player receives the pass points if they passed, plus the team bonus multiplied by the share of their teammates' recorded challenges that were passed.
2. **Given** a team of four where all pass and a team of three where all pass, **When** points are recorded, **Then** every player on both teams receives 200.
3. **Given** some players have not played, **When** the host taps Finish, **Then** they are warned with those players' names and can finish anyway.
4. **Given** a challenge has no result at finish, **When** points are recorded, **Then** it earns nothing and is left out of every calculation, including points possible.
5. **Given** results are recorded, **When** points possible are worked out for a player, **Then** it is the pass points if their own challenge has a result, plus the team bonus if any teammate's challenge has a result.
6. **Given** the event finishes, **When** the finish screen is shown, **Then** it lists points for every player, each team's share passed, the best team, and the fastest pass.
7. **Given** a player joined late, was marked away, or is alone on a team, **When** points are recorded, **Then** the same rules apply; a player alone on a team has no bonus to earn.
8. **Given** the event is cancelled, **When** it closes, **Then** no points are awarded, and challenges whose clocks were started are still recorded as played.

---

### User Story 7 - A library of challenges and equipment (Priority: P2)

Someone with library access keeps the equipment list and adds, edits, and retires challenges, one at a time or by pasting many, and can see when each was last played.

**Independent Test**: Add an equipment item; add a two-against-two challenge that needs it with a ninety-second limit; paste five more; retire one; verify the next event deals only from what remains.

**Acceptance Scenarios**:

1. **Given** the library area, **When** a challenge is added with a name, instructions, solo or matched with a side size, equipment, and optionally a time limit, **Then** it is saved.
2. **Given** a challenge exists, **When** another is added with the same name ignoring case and spacing, **Then** it is refused, even if the existing one is retired.
3. **Given** many challenges written elsewhere, **When** they are pasted one per line, **Then** each line is shown as new, duplicate, or invalid before anything is saved, and equipment names not yet in the list are added to it on confirmation.
4. **Given** a challenge, **When** it is edited, **Then** the change applies to future events; events already started keep what they were dealt.
5. **Given** a challenge is retired, **When** later events deal, **Then** it is never dealt, its history remains, and it can be restored.
6. **Given** an equipment item is renamed, **When** challenges are viewed, **Then** every challenge that needs it shows the new name.
7. **Given** the library or an event's setup, **When** it is viewed, **Then** each challenge shows when it was last played or that it never has been.
8. **Given** the platform is installed over the existing app, **When** the library is first opened, **Then** the eight existing challenges are there.

---

### User Story 8 - Choose what gets dealt (Priority: P3)

The host can start with no setup at all. If they wish, they can say what equipment is on hand, leave challenges out, and ask for new ones first.

**Independent Test**: With a library where half the challenges have been played, switch on "Use new ones first", start with fewer players than unplayed challenges, and verify only unplayed challenges are dealt.

**Acceptance Scenarios**:

1. **Given** the host opens the event without touching setup, **When** they start it, **Then** all equipment counts as available and challenges are dealt at random from the whole library, played before or not.
2. **Given** setup is open, **When** the host looks at it, **Then** it shows how many players are checked in and how many challenges are available, solo and matched.
3. **Given** "Use new ones first" is on, **When** challenges are dealt, **Then** never-played challenges are dealt before any that have been played, and among played ones the longest unplayed come first.
4. **Given** the host leaves some challenges out, **When** challenges are dealt, **Then** those are never dealt in this event.
5. **Given** there are more players than challenges available, **When** challenges are dealt, **Then** each is dealt once before any is dealt a second time, and where possible two teammates are not given the same one.
6. **Given** no challenges are available, **When** the host tries to start, **Then** the start is refused with the reason.

---

### User Story 9 - Follow along on any screen (Priority: P2)

Each phone shows its owner what to do next. The shared screen, when it is showing the app, shows who is on the clock and how the teams are doing. Nothing depends on the shared screen.

**Independent Test**: Run a whole event with the shared screen switched off and verify every player could tell what to do, when equipment was free, and when their time ran out.

**Acceptance Scenarios**:

1. **Given** a player's phone, **When** they open the event, **Then** it says in words what to do next (for example "Wait for the console: Sam is on it", or "Find Alex. Alex starts the clock"), then shows their own challenge with its instructions, equipment, time limit, and controls.
2. **Given** a player is a partner or opponent for a challenge, **When** they open the event, **Then** that challenge comes next on their phone, with its controls, followed by their team, then everyone else.
3. **Given** clocks are running, **When** the shared screen is showing the app, **Then** up to six are shown with holder, challenge, sides, and time left, rotating every eight seconds beyond six; clocks at zero awaiting a result stay shown.
4. **Given** no clock is running, **When** the shared screen is showing the app, **Then** it shows team columns with each player's name and status, equipment free or in use, and each team's share passed.
5. **Given** a result is recorded or the host changes something, **When** screens update, **Then** it is shown briefly on every screen.
6. **Given** a spectator or someone sitting out, **When** they open the event, **Then** they see what the shared screen shows, sized for a phone.
7. **Given** any screen, **When** states are shown, **Then** waiting, running, time ran out, passed, and failed are distinguished by word or symbol as well as colour.

### Edge Cases

- A player joins late: they are placed on a team by the platform's prompt and dealt a challenge at once, or can choose to sit this one out so the event is not held up.
- A player is marked away before playing: their challenge is frozen and they drop off the "still to play" list; if they return, the host records their result.
- A player is marked away while a clock they are on is running: the clock keeps running; the host can stop, record, or reset it. Their roles as opponent or partner in unstarted challenges are refilled.
- A player is removed: their unplayed challenge is withdrawn; a recorded result stands and still counts for their teammates.
- A clock is paused by the host: Done is unavailable until it resumes.
- The host resets a clock: the challenge is unstarted again and can be swapped.
- Two holders tap Start for the same equipment at once: the first to reach the server gets it.
- Every available challenge is matched: they are dealt as usual.
- The opposing team has exactly the side size: no substitution is offered.
- The host hands the event to someone else: the new host has the overrides; nothing changes about whether the old host is playing.
- The same challenge is dealt to two players because the deck ran out: each plays it separately.
- Every phone is asleep when a clock reaches zero: it is recorded as soon as any device looks at the event.

## Requirements

### Functional Requirements

**Library**

- **FR-001**: A challenge MUST have a name (up to 100 characters), instructions (up to 300), a form (solo, or matched with a side size from 1 to 8), equipment needed (none, one, or several items from the equipment list), a number of attempts from 1 to 9 (default 1), the number of passes needed from 1 to the number of attempts (default 1; for a matched challenge the default is more than half), and optionally a time limit from 5 seconds to 60 minutes.
- **FR-002**: The library MUST keep an equipment list of named items (up to 40 characters each); items MUST be able to be added, renamed, and removed when no challenge needs them.
- **FR-003**: The library MUST refuse a challenge whose name matches an existing one ignoring case and spacing, including a retired one.
- **FR-004**: Challenges MUST be editable at any time, including after being played; edits MUST NOT alter an event already started.
- **FR-005**: A retired challenge MUST never be dealt, MUST keep its history, and MUST be restorable.
- **FR-006**: The library MUST accept many challenges pasted one per line with fields separated by a vertical bar (name, form such as "solo" or "2v2", time limit in seconds or minutes:seconds, attempts such as "3" or "2 of 3", equipment separated by commas, instructions), with a blank form meaning solo and a blank time meaning the event default, and a preview before saving.
- **FR-007**: The library and setup MUST show when each challenge was last played.
- **FR-008**: The eight challenges supplied with the existing app MUST be present in the library after the upgrade with their names kept, "Mirror Match" marked as matched one against one and the rest solo, and no equipment set.

**Setup and dealing**

- **FR-009**: The event MUST be startable with no setup. Setup MUST let the host mark equipment available with a count each (default: all available, one of each), leave challenges out, and switch "Use new ones first" on (default off), and MUST show the number of players and of available challenges.
- **FR-010**: Only challenges whose every equipment item is available MUST be dealt.
- **FR-011**: When play is reached every player on the roster MUST be dealt exactly one challenge, and a player who joins later MUST be dealt one on joining unless they choose to sit out. A host who sits out is dealt none.
- **FR-012**: Challenges MUST be dealt at random from those available; with "Use new ones first" on, never-played challenges MUST be dealt first and then those unplayed longest.
- **FR-013**: No challenge MUST be dealt twice in one event until every available challenge has been dealt once; when repeats are needed, giving the same challenge to two teammates MUST be avoided where possible.
- **FR-014**: The event MUST refuse to start when no challenge is available.
- **FR-015**: Play MUST begin closed, with every challenge visible and swaps allowed, until the host opens it.

**Equipment in play**

- **FR-016**: Each available equipment item MUST be shown as free or in use, with who is using it, on every screen.
- **FR-017**: A clock MUST NOT start unless every equipment item its challenge needs has a free unit; starting MUST take one unit of each and recording the result MUST free them.
- **FR-018**: The host MUST be able to free equipment by hand, change counts, and mark equipment unavailable during the event; unstarted challenges that can no longer be played MUST be flagged to the host.

**Matched challenges**

- **FR-019**: A matched challenge MUST be given opponents from one other team, chosen at random among teams able to field the side size, taking first the members who have been opponents least often.
- **FR-020**: For a side size above one, the holder MUST choose partners from their own team to fill their side.
- **FR-021**: A player MUST be able to be an opponent or partner any number of times; neither MUST count as their own challenge.
- **FR-022**: Before the clock starts, any member of the opponents' team MUST be able to change which of its members are the opponents.
- **FR-023**: An opponent or partner who becomes unavailable before the clock starts MUST be replaced: opponents by a new draw, partners by the holder's choice.
- **FR-024**: The holder MUST be able to mark a matched challenge ready, which MUST be shown to the opponents and on every screen.
- **FR-025**: Only an opponent MUST be able to start a matched challenge's clock. Anyone on either side MUST be able to stop it.
- **FR-026**: A matched result MUST be recorded only when the holder and at least one opponent give the same answer among "holder's side won", "opponents won", and "draw". Differing answers MUST record nothing and MUST be put to the host.
- **FR-027**: Only "holder's side won" is a pass. Opponents MUST receive nothing for any outcome.
- **FR-028**: A matched challenge that no other team can oppose MUST NOT be dealt, and one already dealt MUST be flagged to the host.

**Clocks and results**

- **FR-029**: A challenge's time limit MUST be its own if it has one, otherwise the event's default; the host MUST be able to change it for a dealt challenge before its clock starts.
- **FR-030**: A person MUST be on at most one running clock at a time, as holder, partner, or opponent; a Start control that is unavailable MUST say why.
- **FR-031**: The holder MUST be able to start their own solo challenge's clock. The holder or any teammate MUST be able to stop it.
- **FR-032**: A clock reaching zero MUST be recorded by the server, shown on every screen, and signalled by sound and vibration on the phones of those playing it and by sound on the shared screen; it MUST NOT record a result.
- **FR-033**: After a solo clock stops or runs out, only the holder MUST be able to record pass or fail, by their own judgement. A result MUST NOT be recordable before the clock has been started, except by the host.
- **FR-034**: A player MUST be able to undo their own Start, Done, or recorded answer for fifteen seconds; after that a player MUST NOT be able to change a result or restart or reset a clock.
- **FR-035**: The time taken, and whether time ran out, MUST be kept with the result and shown.

**Swapping**

- **FR-036**: A player who has not started MUST be able to ask a teammate who has not started to exchange challenges; the exchange MUST happen only when the teammate accepts.
- **FR-037**: A swap request MUST end when declined or when either player starts. A player who has started or has a result MUST NOT take part in a swap. A challenge reset by the host counts as not started.
- **FR-038**: A swapped matched challenge MUST keep its opponents; partners MUST be chosen again by the new holder.

**Host**

- **FR-039**: The host MUST be able to do for any player everything that player, their partners, or their opponents can do, and additionally: open play; pause, resume, and reset a clock; record a result without a clock; settle a disagreement; change a recorded result until the event finishes; change a time limit; redraw or choose opponents from other teams; change partners; swap two teammates' unstarted challenges; replace an unstarted challenge with a newly dealt one; manage equipment; and call "Last call".
- **FR-040**: Every change the host makes to something a player did or recorded MUST be shown as a line on every screen.
- **FR-041**: The host's screen MUST begin with a "Needs you" list of disagreements, players without a phone, clocks stopped or at zero with no result for over a minute, holders waiting over two minutes, and challenges that cannot be played.
- **FR-042**: The host MUST be warned with names when finishing while challenges have no result, and MUST be able to finish regardless.

**Player actions**

- **FR-043**: Player actions MUST be: request, accept, or decline a swap; choose partners; mark ready; start (solo holder, or opponent); stop (holder's side and opponents); record pass or fail (solo holder); answer who won (holder and opponents); change the opponents for one's own team; undo; and sit out on joining late.

**What each role sees**

- **FR-044**: Nothing in this event is private. Every role MUST be able to see every player's challenge, instructions, form, equipment, sides, time limit, clock, time taken, and result, and each team's share passed.
- **FR-045**: Which challenges remain undealt MUST NOT be shown to anyone during play.
- **FR-046**: A player's phone MUST state the next thing for them to do, then show their own challenge and controls, then challenges they are a partner or opponent for, then their team.
- **FR-047**: The event MUST be fully playable using only phones and the host's device. When the shared screen shows the app it MUST show up to six clocks and rotate beyond that, keep clocks awaiting a result in view, and otherwise show team columns of names and statuses with equipment and team shares; it MUST show the platform's "check your phones" banner only during "Last call".
- **FR-048**: Controls a person may not use MUST NOT be shown to them, and states MUST be distinguishable without relying on colour.

**Several attempts**

- **FR-055**: A challenge with more than one attempt MUST show, on every screen, its attempts and passes needed, the attempt under way, and the passes so far.
- **FR-056**: Each attempt MUST have its own clock with the full time limit, started and stopped by the same people as for a single attempt, and its own recorded outcome.
- **FR-057**: The challenge MUST be recorded as a pass when the passes needed are reached and as a fail when they can no longer be reached; otherwise the next attempt MUST be offered.
- **FR-058**: Equipment MUST stay with the challenge from its first start until its final result.
- **FR-059**: Once a challenge has been started, the holder MUST be able to end it as a pass or as a fail at any time, by their own judgement, whatever attempts remain. In a matched challenge ending as a pass MUST need an opponent's agreement.
- **FR-060**: The undo in FR-034 MUST apply to each attempt's Start, Done, and outcome, and to ending early. The time kept with the result MUST be the total across attempts, with each attempt's time shown.

**Results**

- **FR-049**: The admin MUST be able to set the pass points (default 100), the team bonus (default 100), and the default time limit (default 60 seconds) when adding the event.
- **FR-050**: At finish each player MUST receive the pass points if their own challenge was passed, plus the team bonus multiplied by the number of their teammates' challenges passed and divided by the number of their teammates' challenges with a result, rounded to a whole number. Nothing is deducted for a fail.
- **FR-051**: Points possible for a player MUST be the pass points if their own challenge has a result, plus the team bonus if at least one teammate's challenge has a result. A player for whom this is zero MUST receive no entry.
- **FR-052**: The event's own team result MUST be the share of its recorded challenges that were passed, shown as "3 of 5", and teams MUST be ranked by that share with level teams shown level.
- **FR-053**: The finish screen MUST list every player's points, each team's share, the best team, and the fastest pass.
- **FR-054**: The event MUST report as played every challenge whose clock was started or whose result was recorded, at finish and at cancel.

## Platform Capabilities This Event Relies On

All exist in the platform specification; none is new.

- Teams formed and named by the platform; late arrivals placed by the host's prompt; the admin's sit-out switch (platform FR-045).
- Per-role screens and the shared screen (platform FR-066 to FR-075), display sound (FR-075a), and a results screen supplied by the event.
- Server-side deadlines (platform FR-029) and public information on the live update (FR-029a), used for clocks, equipment, and results.
- A library per event type with usage history, bulk import, and event-defined refusal rules (platform FR-034 to FR-037b). The equipment list is kept as library items of this event type.
- A host who may also play, and hand-over of the host role (platform FR-039 to FR-044).

## Success Criteria

- **SC-001**: A player whose equipment is free can go from opening the event to a running clock in two taps.
- **SC-002**: In a trial with real players and the shared screen switched off, every player reports knowing what to do next at each point without asking the host.
- **SC-003**: A clock reaching zero is shown and sounded on the phones of those playing it within two seconds while any device has the event open.
- **SC-004**: In every finished event, each player's points equal the pass points for their own pass plus the team bonus times their teammates' share passed, and no player's points exceed the pass points plus the team bonus.
- **SC-005**: No two running clocks ever hold the same unit of equipment, in a test of simultaneous starts.
- **SC-006**: No player can record or change a result for a challenge they are neither holder nor opponent for, in a test of every player action from every other player's device.
- **SC-007**: A host can run and record a challenge for a player without a phone in four taps or fewer.
- **SC-008**: A helper can add twenty challenges by pasting in under three minutes.
- **SC-009**: With one console and sixteen players, a trial event is completed or deliberately ended within an hour, and with challenges spread over three kinds of equipment within thirty-five minutes.

## Assumptions

- Whether a challenge was passed is the holder's own judgement, made in front of the room; "Time ran out" is shown beside the result as a fact. The host's override settles disputes.
- A draw in a matched challenge is a fail for the holder.
- One event gives each player one challenge, which may have several attempts; a second challenge is a second event.
- "Pass on any one of three" is three attempts needing one pass; "pass all three" is three needing three; "best of three" in a matched challenge is three games needing two.
- With one console, challenges that need it happen one after another; ending the event before everyone has played is a normal outcome and marks nobody down.
- Equipment is claimed by whoever taps Start first; the room sorts out turn-taking.
- The opponents' team may send whoever it likes.
- The time-up sound is original to this app.
