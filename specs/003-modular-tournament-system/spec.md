# Feature Specification: Modular Tournament System

**Feature Branch**: `003-modular-tournament-system`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "A modular approach so you can add/remove stuff easily down the line. Players have a name, score total, and can be assigned a team or challenges for an event. Events are built as a plugin system: each event has its own rules, screens, objectives and challenges (think Jeopardy, a quiz, bingo), a min and max number of teams and players, takes in a player list and optional number of teams, outputs the score to add to each player, has an admin and a player view screen, and can enable or disable late join. A tournament is a set of events. The admin runs each event and can opt in to being a player before an event starts. Scoring is done per event and can't be changed by players outside of the event; admins can edit scores; players can see everyone's total as well as the breakdown by event or admin action. One QR code brings a person directly to a check-in screen where they self-register, picking a previous profile or creating a new one, and their device remembers who they are. There is a Hall of Fame."

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Check in by scanning one code (Priority: P1)

As a player, I want to scan a single code shown by the admin, pick who I am or register as someone new, and have my device remember me, so I can join the tournament in seconds without the admin typing my name.

**Why this priority**: Every other capability depends on knowing which device belongs to which player. Without it there is no player view and no way to stop players changing each other's scores.

**Independent Test**: Create a tournament, scan its code on a second device, register a new name, and verify the player appears on the admin's roster. Reload the second device and verify it is still recognized as that player.

**Acceptance Scenarios**:

1. **Given** a tournament that has not been completed, **When** the admin opens it, **Then** one scannable code and the matching short join code are shown.
2. **Given** a person scans the code, **When** the page opens, **Then** they land directly on the check-in screen for that tournament without entering anything.
3. **Given** the check-in screen, **When** a person types a name, **Then** matching previous profiles are offered with enough detail to tell them apart, alongside the option to create a new profile.
4. **Given** a person picks a previous profile or creates a new one, **When** check-in completes, **Then** they appear on the tournament roster and their device shows the player view as that player.
5. **Given** a checked-in device, **When** the page is reloaded or the code is scanned again, **Then** the device is still recognized as the same player without checking in again.
6. **Given** a device that checked in at an earlier tournament, **When** it scans the code for a new tournament, **Then** it is greeted by name and can check in with one confirmation.
7. **Given** a profile already checked in to this tournament, **When** another device tries to pick it, **Then** the choice is refused with a clear explanation.
8. **Given** a player picked the wrong profile or lost their device, **When** the admin releases that check-in, **Then** the profile can be claimed again and the previous device is no longer recognized as that player.

---

### User Story 2 - Run a tournament as a set of events (Priority: P1)

As an admin, I want to build a tournament from a list of available events and run them one at a time, so a night is a sequence of different games rather than one fixed activity.

**Why this priority**: This is the core structural change: the tournament becomes a container and each activity is an event with its own rules.

**Independent Test**: Create a tournament, add two events of different types, start the first with the checked-in players, finish it, start the second, finish it, and complete the tournament.

**Acceptance Scenarios**:

1. **Given** a tournament, **When** the admin adds an event, **Then** they choose from the available event types and can set that event's options, including whether late join is allowed.
2. **Given** an event that has not started, **When** the admin chooses its players, **Then** all checked-in players are included by default and the admin can leave individuals out.
3. **Given** an event type with a minimum and maximum number of players or teams, **When** the admin tries to start it outside those limits, **Then** the event does not start and the admin is told which limit was not met.
4. **Given** an event that uses teams, **When** the admin starts it, **Then** the admin chooses the number of teams and the event's players are placed on teams as described in User Story 9.
5. **Given** an event is running, **When** the admin finishes it, **Then** the event's resulting scores are added to each player and the event can no longer be changed.
6. **Given** an event with late join disabled, **When** a player checks in after it has started, **Then** the player is on the tournament roster but not in that event, and is included by default from the next event.
7. **Given** an event with late join enabled, **When** a player checks in after it has started, **Then** the admin can add them to the running event and, for a team event, places them on a team.
8. **Given** the existing timed-challenge activity, **When** the admin adds it as an event, **Then** it behaves as it does today: each player can be drawn a unique challenge and has an independent timer.

---

### User Story 3 - Trustworthy scoring with a visible breakdown (Priority: P1)

As a player, I want scores to come only from events or from the admin, and to see where everyone's points came from, so the standings are trusted.

**Why this priority**: Today anyone with the join code can change anyone's score. Tournament play requires that scores cannot be altered by players outside an event.

**Independent Test**: Finish an event that awards points, apply an admin adjustment, and verify each player's total equals the sum of their recorded entries and that every entry shows its origin. Verify a player device has no way to change a score directly.

**Acceptance Scenarios**:

1. **Given** an event finishes, **When** its results are recorded, **Then** each participating player receives a score entry attributed to that event.
2. **Given** a player device, **When** it attempts to change any score outside an event's own rules, **Then** the change is rejected.
3. **Given** the admin, **When** they add or subtract points for a player with a reason, **Then** the adjustment is recorded as an admin action and the player's total changes accordingly.
4. **Given** any viewer of the tournament, **When** they open the standings, **Then** they see every player's total and can see each player's breakdown by event and by admin action.
5. **Given** a completed tournament, **When** anyone attempts to change a score, **Then** the change is rejected.

---

### User Story 4 - Separate admin and player screens for each event (Priority: P2)

As a player, I want my own screen for the current event that shows only what I should see, while the admin has the controls to run it, so events like quizzes can be played from each person's phone.

**Why this priority**: Per-role screens are what make richer events possible; the first events work with simple screens, so this follows the foundations.

**Independent Test**: Run an event with one admin device and one player device and verify the admin device shows controls the player device does not, and that information marked as admin-only never reaches the player device.

**Acceptance Scenarios**:

1. **Given** a running event, **When** the admin opens the tournament, **Then** they see that event's admin screen.
2. **Given** a running event, **When** a checked-in player in that event opens the tournament, **Then** they see that event's player screen with their own assignments, such as their team or challenge.
3. **Given** an event holds information only the admin should see, **When** a player or spectator views the event, **Then** that information is not delivered to their device.
4. **Given** a checked-in player who is not in the running event, or a spectator who has not checked in, **When** they open the tournament, **Then** they see a read-only view of the event and the standings.
5. **Given** a checked-in player at any point in the tournament, **When** they use their device, **Then** they can move between the currently active event, the tournament's event list, the scoreboard, and the Hall of Fame without losing their place in the event.
6. **Given** the event list, **When** a player opens it, **Then** every event is shown in order with its status, whether it is an individual or team event, and, once finished, its results.
7. **Given** a player who is on a team, **When** they use their device, **Then** their team's name and members are always shown: for the whole tournament once fixed teams are formed, or for the duration of the event with random teams.

---

### User Story 5 - Admin plays in an event (Priority: P2)

As an admin, I want to opt in as a player for an event before it starts, so I can take part in the games I am running.

**Why this priority**: In a friend group the admin is usually also a player, but the tournament works without this.

**Independent Test**: As admin, check in as a player, opt in to an event before starting it, and verify the admin receives a score from that event while still being able to run it.

**Acceptance Scenarios**:

1. **Given** an admin who has checked in as a player, **When** an event has not started, **Then** the admin can opt in or out of playing in it.
2. **Given** an event has started with late join disabled, **When** the admin tries to opt in, **Then** the request is refused.
3. **Given** an event type that does not allow the admin to play, **When** the admin tries to opt in, **Then** the request is refused with an explanation.
4. **Given** an admin who opted in, **When** the event finishes, **Then** the admin's player receives a score entry like any other player.

---

### User Story 6 - Hall of Fame across tournaments (Priority: P2)

As a member of the group, I want a Hall of Fame showing past tournaments and all-time records per person, so results carry over from night to night.

**Why this priority**: The existing Hall of Fame must keep working; the all-time view is the reason for persistent profiles.

**Independent Test**: Complete two tournaments in which the same profile takes part and verify the Hall of Fame lists both tournaments with winners and shows that profile's combined statistics.

**Acceptance Scenarios**:

1. **Given** completed tournaments, **When** the Hall of Fame is opened, **Then** each tournament is listed with its date, final standings, and winners.
2. **Given** a profile that played in several tournaments, **When** the all-time table is shown, **Then** it shows that profile's tournaments won, total points, and tournaments attended.
3. **Given** completed events of the same type across tournaments, **When** records by event type are shown, **Then** the top performers for each event type are listed.
4. **Given** results recorded before this feature, **When** the Hall of Fame is opened, **Then** those results still appear and each historic name exists as a profile that can be picked at check-in.

---

### User Story 7 - Add a new event type without changing existing ones (Priority: P3)

As a maintainer, I want to add a new event type by providing only that event's own rules and screens, so the catalogue of events can grow or shrink without risk to the rest of the system.

**Why this priority**: It is the long-term goal of the design, but it is proven by building the first events rather than delivered on its own.

**Independent Test**: Add a new event type and verify it can be selected, run, and scored in a tournament while no existing event type or shared screen was modified beyond listing the new event as available.

**Acceptance Scenarios**:

1. **Given** a new event type that declares its player and team limits, options, rules, and admin and player screens, **When** it is listed as available, **Then** admins can add it to a tournament like any other event.
2. **Given** an event type is removed from the available list, **When** an admin adds events, **Then** it is no longer offered, and past results from that event type remain in standings and the Hall of Fame.
3. **Given** two different event types ship with this feature, **When** both are run in one tournament, **Then** both contribute scores through the same scoring record.

---

### User Story 8 - Present the tournament on a shared screen (Priority: P2)

As an admin, I want a display mode for the TV everyone is watching, so the room sees the current event's main screen (for example a Jeopardy board), the standings, and the code to join, without any controls or private information.

**Why this priority**: Events like Jeopardy are played around one shared screen while the admin runs them from another device and players answer from their phones. The first two event types are usable without it, so it follows the foundations.

**Independent Test**: Open a tournament in display mode on a second screen, run an event from the admin device, and verify the display follows along with a large-format view, shows no controls, and never shows admin-only information.

**Acceptance Scenarios**:

1. **Given** a tournament, **When** the admin opens the display link on the shared screen, **Then** it shows the tournament in display mode without requiring check-in or admin access.
2. **Given** display mode, **When** anything is shown, **Then** a fixed header stays on screen with a code to scan for joining the tournament and, when the admin has provided Wi-Fi details, a second code to scan for joining the Wi-Fi network, each clearly labelled.
3. **Given** display mode and no running event, **When** the tournament is waiting, **Then** below the header the display shows who has checked in and the current standings.
4. **Given** the admin has not provided Wi-Fi details, **When** display mode is shown, **Then** the header shows only the join code.
5. **Given** display mode, **When** an event starts, progresses, or finishes, **Then** the display switches to that event's display screen and follows it without anyone touching the shared screen.
6. **Given** an event with admin-only or player-private information, **When** it is shown in display mode, **Then** that information does not appear and is not delivered to the display device.
7. **Given** display mode, **When** the tournament is completed, **Then** the display shows the final standings and winners.
8. **Given** display mode, **When** viewed from across a room, **Then** text and scores are sized for distance and no interactive controls are shown.

### User Story 9 - Fixed or random teams that name themselves (Priority: P2)

As an admin, I want to decide when creating a tournament whether teams stay the same all night or are redrawn for each event, and whether teams name themselves or get a generated name, so team events fit the kind of night we are having.

**Why this priority**: Team events can run with generated teams and names, so this refines team play rather than enabling it, but it shapes the feel of the whole night.

**Independent Test**: Create one tournament with fixed teams and manual names and one with random teams and generated names. In each, run two team events and verify team membership, naming, and that fixed teams carry over while random teams are redrawn.

**Acceptance Scenarios**:

1. **Given** the admin is creating a tournament, **When** they set it up, **Then** they choose fixed or random teams and manual or random team names, and these choices cannot be changed after creation.
2. **Given** a team event is being started and teams must be formed, **When** the admin starts it, **Then** they choose the number of teams within the event type's limits and choose either a random balanced draw, which they may adjust, or assigning every player by hand. Players see their teams, and any naming vote begins, only after the admin confirms the teams.
3. **Given** a tournament with random teams, **When** each team event starts, **Then** new teams are formed for that event only.
4. **Given** a tournament with fixed teams, **When** the first team event starts, **Then** the teams formed become the tournament's teams, and every later team event uses the same teams, members, and names without asking again.
5. **Given** fixed teams exist, **When** a player has checked in since they were formed, **Then** the admin places that player on a team before the next team event starts, and no other membership changes are possible.
6. **Given** fixed teams exist, **When** the admin starts a team event whose limits the existing number of teams does not meet, **Then** the event does not start and the admin is told why.
7. **Given** random team names, **When** teams are formed, **Then** each team immediately receives a unique generated name.
8. **Given** manual team names, **When** the teams are confirmed, **Then** each member's device shows a naming screen for their own team where they can submit names, add a generated option, rank the options in order of preference, and see their team's current result update live as teammates rank.
9. **Given** a member is happy with their ranking, **When** they lock in, **Then** their teammates see that they have locked in and their ranking can no longer be changed.
10. **Given** a naming vote, **When** every member with a device has locked in, the time limit ends, or the host closes it, **Then** the winner is decided by ranked-choice counting of all rankings submitted so far, locked in or not, and becomes the team's name.
11. **Given** a naming vote closes with no options or no ballots for a team, **When** names are decided, **Then** that team receives a generated name.
12. **Given** fixed teams with manual names, **When** later team events start, **Then** no further naming vote is held; with random teams and manual names, a vote is held each time teams are formed.
13. **Given** a naming vote is in progress, **When** the shared screen and other teams' devices show the tournament, **Then** they see the teams and members but not another team's submitted names until the winning names are revealed.
14. **Given** a team event finishes, **When** results are shown, **Then** team rankings are shown for that event only and each player's points are added to their individual total.

---

### User Story 10 - Hand an event to another host (Priority: P2)

As the tournament admin, I want to hand the running of a single event to another player, so that someone else can host a game (say Ken calls the bingo) while I play in it.

**Why this priority**: It lets the organiser take part in events that have hidden information, and spreads the work of running the night. Every event can still be run by the admin without it.

**Independent Test**: Offer the host role for one event to a checked-in player, accept it on that player's device, run and finish the event from that device while the admin plays, and verify the host role ends with the event and gave no power outside it.

**Acceptance Scenarios**:

1. **Given** an event that is not finished, **When** the tournament admin offers its host role to a checked-in player, **Then** that player's device asks them to accept or decline, and the admin remains host until they accept.
2. **Given** a player accepts the host role, **When** they open the event, **Then** they have the event's host screen and can start it, form teams, add late players, run it, and finish or cancel it.
3. **Given** a player is hosting an event, **When** they try anything outside that event, such as adjusting scores, changing the roster, or changing other events, **Then** it is refused.
4. **Given** another player is hosting, **When** the tournament admin views that event, **Then** the admin sees only what a player or spectator sees, including no host-only information.
5. **Given** another player is hosting, **When** the tournament admin takes the host role back, **Then** it returns immediately without the other player's agreement, and the admin is asked whether to host the event themselves or offer it to someone else.
6. **Given** an event type that allows its host to play, **When** a player in the event becomes host, **Then** nothing changes about their playing and they score as normal.
7. **Given** an event type that does not allow its host to play, **When** a player in the event becomes host, including the tournament admin taking the role back, **Then** they are told before confirming that they will stop playing, they are taken out of the event as a player, and they receive no points for that event.
8. **Given** a host of an event type that does not allow its host to play gives up or loses the role during the event, **When** the event continues, **Then** they do not rejoin it as a player.
9. **Given** a hosted event finishes or is cancelled, **When** the next event begins, **Then** the former host has no host powers and is an ordinary player again.
10. **Given** any viewer, **When** they look at the event list or the shared screen, **Then** they can see who is hosting each event.

---

### Edge Cases

- Two devices try to claim the same profile at nearly the same time; exactly one succeeds and the other is told the profile is already checked in.
- Two people create new profiles with the same name; both are allowed, and the check-in screen distinguishes them by their history.
- A device's saved identity is cleared or the player switches browsers; the device is treated as new, and the admin can release the earlier check-in so the player can claim their profile again.
- The admin's device is reloaded mid-tournament; it keeps admin control.
- More players are checked in than an event's maximum; the admin must choose who sits out before the event can start.
- The admin removes a player who already has scores; the player's past entries remain in the record and in completed standings.
- A player is added to a running team event by late join; the admin chooses their team, with the smallest team suggested.
- An event is cancelled after starting; no scores from it are recorded and it is shown as cancelled.
- Two event actions arrive at the same moment, such as two players answering together; both are processed in a definite order and neither is lost or applied twice.
- A device loses connection during an event; when it reconnects it shows the current authoritative state for its role.
- Only one event runs at a time; the admin cannot start a second event until the current one is finished or cancelled.
- The shared screen loses connection or is reloaded; display mode resumes on the current state without anyone signing in again.
- Several displays are opened for one tournament; all show the same thing.
- Every member of a team is without a device; the team receives a generated name without waiting.
- A member submits a name already submitted for their team, or a blank or over-long name; it is refused with a reason.
- A member changes their ranking before the vote closes; only their latest ballot counts.
- A team event is cancelled in a fixed-team tournament before its newly formed teams have been confirmed and named; those teams are discarded and formed again at the next team event. Once confirmed and named, they remain for later events.
- A device whose check-in was released, or whose saved identity is no longer valid, is returned to the check-in or spectator view with an explanation rather than an error.
- A check-in request is sent but the reply is lost on a poor connection; trying again completes the same check-in rather than reporting the profile as taken.
- The host's device stops responding during an event; the tournament admin takes the host role back and continues from the current state.
- A player declines a host offer or does not respond; the admin remains host and can offer it to someone else.
- A fixed-team player is left out of one event; their team plays that event without them.
- An assigned placement leaves a team empty; the admin is told every team needs at least one player.
- The Wi-Fi password contains punctuation or the network has no password; the Wi-Fi code still works.
- A player is browsing the scoreboard when an event starts or needs their input; their device draws their attention to it.
- A scanned code refers to a tournament that is completed or does not exist; the person sees a clear message and a way to the Hall of Fame.

## Requirements _(mandatory)_

### Functional Requirements

**Players and check-in**

- **FR-001**: The system MUST keep a persistent profile for each person, with a display name of 1-40 characters after trimming, that exists independently of any single tournament.
- **FR-002**: The admin screen MUST show one scannable code per tournament, together with the short join code it represents.
- **FR-003**: Opening the scanned link MUST take the person directly to that tournament's check-in screen.
- **FR-004**: The check-in screen MUST let a person search previous profiles by name and either pick one or create a new profile; each offered profile MUST show summary history so that same-named profiles can be told apart.
- **FR-005**: A profile MUST NOT be checked in to the same tournament by more than one device at a time.
- **FR-006**: After check-in, the device MUST be recognized as that player for the rest of the tournament, including after reloads and repeat scans.
- **FR-007**: A device that has checked in before MUST be offered its remembered profile when checking in to a later tournament.
- **FR-008**: The admin MUST be able to release a player's check-in so the profile can be claimed again, and MUST be able to remove a player from the tournament; removal MUST NOT delete score entries already recorded. The admin MUST also be able to add a player on behalf of someone without a device.
- **FR-009**: Check-in and profile search MUST be limited in rate to discourage abuse of the shared join code, in a way that does not block a full party of guests joining from one network within a few minutes.
- **FR-010**: Check-in MUST be available while a tournament is in setup or active, and MUST be refused for completed tournaments.

**Tournaments and events**

- **FR-011**: A tournament MUST consist of an ordered list of events and MUST keep the existing setup, active, and completed lifecycle.
- **FR-012**: The admin MUST be able to add, configure, reorder, and remove events that have not started, choosing each from the available event types.
- **FR-013**: Each event type MUST declare whether it is an individual event or a team event, a minimum and maximum number of players, for team events a minimum and maximum number of teams, whether its host may play in it, and its configurable options. Individual events MUST NOT form or use teams.
- **FR-050**: There MUST be no maximum number of players on a team. A random draw MUST balance team sizes to within one player; assigned placement and late arrivals MAY produce teams of any size, provided every team has at least one player.
- **FR-014**: Starting an event MUST take the event's chosen player list and, for a team event, the number of teams chosen by the admin at that moment, and MUST be refused when the declared limits are not met, with a message naming the unmet limit.
- **FR-015**: Each event MUST have a late-join setting. When disabled, the player list MUST be fixed at start. When enabled, the admin MUST be able to add checked-in players while the event is running.
- **FR-016**: A team event's teams MUST come from the tournament's team mode (FR-040 to FR-043). Team rankings MUST exist only within an event; there MUST NOT be a tournament-wide team ranking, and tournament standings and the Hall of Fame remain per player.
- **FR-017**: At most one event in a tournament MAY be running at a time.
- **FR-018**: Finishing an event MUST output a score for each player in that event and MUST make the event unchangeable. Cancelling an event MUST record no scores.
- **FR-019**: Each event type MUST provide an admin screen, a player screen, and a display screen for the shared screen; viewers who are none of these MUST receive a read-only view.
- **FR-020**: Information an event marks as admin-only or private to one player MUST NOT be delivered to any other viewer's device.
- **FR-021**: Actions within an event MUST be accepted only from the admin or from a checked-in player in that event, as that event's rules allow, and MUST be applied in a definite order without loss or duplication.
- **FR-022**: The existing timed-challenge activity MUST be available as an event type that preserves its current behavior: unique challenge draws per player within the event, one unfinished challenge per player, and independent start, pause, resume, reset, and finish timer controls.
- **FR-023**: A second, different event type in which the admin awards points to players or teams MUST be included, so that the event contract is exercised by more than one kind of event.
- **FR-024**: Adding or removing an event type MUST NOT require changing any other event type or the shared tournament, scoring, check-in, or Hall of Fame behavior, other than listing the event type as available.

**Player navigation**

- **FR-052**: A checked-in player MUST be able to view, from their own device at any time during the tournament, the currently active event, the list of the tournament's events, the scoreboard with breakdowns, and the Hall of Fame. Spectators MUST have the same views read-only.
- **FR-053**: The event list MUST show each event's order, title, type, whether it is individual or team, status, and, once finished, its results: each player's points and, for team events, the team ranking for that event.
- **FR-054**: A player's device MUST show the player's current team name and members whenever they are on a team.
- **FR-055**: Moving between these views MUST NOT interrupt or reset the player's participation in the active event, and the device MUST make it obvious when an event is active or needs the player's input.

**Admin**

- **FR-025**: The admin MUST have the admin screen for every event, and admin control MUST survive a reload of the admin's device.
- **FR-026**: An admin who has checked in as a player MUST be able to opt in to or out of an event before it starts; after it starts, opting in MUST follow the event's late-join setting. Whoever is hosting an event MUST be refused as a player when the event type declares its host may not play.

**Event hosts**

- **FR-056**: Every event MUST have exactly one host at a time. The tournament admin is the host unless the role has been handed to a checked-in player.
- **FR-057**: The tournament admin MUST be able to offer an event's host role to any checked-in player before or during the event. The player MUST accept or decline on their own device; the current host MUST remain host until the offer is accepted, and the admin MUST be able to withdraw an offer.
- **FR-058**: A player hosting an event MUST be able to do everything within that event that the admin could: start it, form and confirm teams, add late players, perform host actions, and finish or cancel it. They MUST NOT gain any ability outside that event.
- **FR-059**: The tournament admin MUST be able to take the host role back at any time without the host's agreement, and MUST then be offered the choice of hosting or offering the role to another player.
- **FR-060**: Host-only information MUST be delivered only to the current host's device. While another player hosts, the tournament admin MUST receive only a player's or spectator's view of that event.
- **FR-061**: When the event type allows its host to play, becoming or ceasing to be host MUST NOT change whether that person is playing. When it does not, a person who becomes host MUST be warned, removed from the event as a player, and receive no points for that event, and MUST NOT rejoin that event as a player afterwards.
- **FR-062**: A host role MUST end when its event is finished or cancelled. The current host of each event MUST be visible to all viewers.

**Timing and simultaneous actions**

- **FR-063**: Any time limit in a tournament, including the team-name vote and limits set by an event, MUST take effect when it expires without anyone needing to act, as long as at least one device is viewing the tournament.
- **FR-064**: Countdowns shown on different devices MUST agree to within one second, regardless of each device's own clock.
- **FR-065**: When many players act at nearly the same moment, every accepted action MUST be applied exactly once and in the order the system received them.

**Scoring**

- **FR-027**: Every change to a player's score MUST be recorded as an entry that states its amount, its origin (a specific event or an admin action), and when it was made. A player's total MUST equal the sum of their entries.
- **FR-028**: Players and spectators MUST NOT be able to change any score directly; the existing shared-code score submission MUST be removed.
- **FR-029**: The admin MUST be able to add or subtract points for any player with a short reason while the tournament is active; each adjustment MUST be a non-zero whole number between -10,000 and 10,000.
- **FR-030**: Any viewer of a tournament MUST be able to see every player's total and each player's breakdown by event and by admin action.
- **FR-031**: Completed tournaments MUST reject check-ins, event changes, and score changes.
- **FR-032**: Accepted score changes and event updates MUST appear for all connected viewers within one second, and failures to save MUST be shown to the user and never presented as success.

**Hall of Fame**

- **FR-033**: The Hall of Fame MUST list completed tournaments with date, final standings, and winners.
- **FR-034**: The Hall of Fame MUST show all-time statistics per profile: tournaments won, total points, and tournaments attended.
- **FR-035**: The Hall of Fame MUST show top performers per event type.
- **FR-036**: Results recorded before this feature MUST be preserved; each distinct historic player name MUST become a profile that can be picked at check-in, and historic scores MUST count toward that profile's statistics.

**Teams and team names**

- **FR-040**: When creating a tournament the admin MUST choose a team mode (fixed or random) and a team-name mode (manual or random); both MUST be unchangeable afterwards.
- **FR-041**: Whenever teams are formed, the admin MUST choose the number of teams within the event type's limits and MUST choose between a random balanced draw that they can adjust before confirming and assigning each player by hand. Every player in the event MUST be on exactly one team before play begins.
- **FR-042**: With random teams, teams MUST be formed anew at the start of every team event and MUST NOT carry over.
- **FR-043**: With fixed teams, teams MUST be formed at the start of the first team event and reused, with the same members and names, by every later team event. The only permitted membership change MUST be the admin placing a player who checked in after the teams were formed. An event whose team limits are not met by the existing teams MUST NOT start.
- **FR-044**: With random team names, each team MUST receive a unique generated name when it is formed.
- **FR-045**: With manual team names, each team member with a device MUST be able to submit names of 1-40 characters for their own team, add a generated option, and submit a ranked ballot of that team's options, changeable until they lock in or the vote closes. Duplicate names within a team MUST be refused. Each member MUST see their own team's current ranked-choice result and who has locked in, updating live.
- **FR-046**: A member MUST be able to lock in their ranking, after which it cannot be changed. A naming vote MUST close when every eligible member has locked in, when its time limit ends, or when the host closes it, whichever is first. The winner MUST be decided by ranked-choice counting of every ranking submitted, whether or not it was locked in, with ties decided at random; a team with no options or no rankings MUST receive a generated name. Play MUST NOT begin until every team has a name.
- **FR-047**: A naming vote MUST be held once per set of teams: once per tournament with fixed teams, and at each team event with random teams.
- **FR-048**: A team's submitted names and ballots MUST be visible only to that team's members and the admin until the vote closes.
- **FR-049**: Team names within a tournament MUST be unique at any one time.

**Display mode**

- **FR-037**: The system MUST offer a display mode for a shared screen, reachable from a link the admin can open or copy, that needs neither check-in nor admin access.
- **FR-038**: Display mode MUST keep a fixed header visible at all times containing a scannable code for joining the tournament. Below it, display mode MUST show checked-in players and standings when no event is running; the running event's display screen while one is running; and final standings and winners when the tournament is completed. It MUST follow these changes automatically.
- **FR-051**: The admin MUST be able to provide Wi-Fi details (network name, password, and security type) for the tournament. When provided, the display header MUST also show a scannable code that joins a device to that network, placed before the join code because guests need the network first; when not provided, only the join code is shown.
- **FR-039**: Display mode MUST show no controls, MUST be legible from a distance, and MUST receive only information that every person in the room may see.

### Key Entities

- **Profile**: A person known to the group across tournaments; has a display name and accumulated history.
- **Tournament**: One night of play; owns a roster of checked-in players and an ordered list of events. Replaces today's "game night".
- **Tournament player**: A profile's participation in one tournament, bound to the device that checked in; has a score total derived from score entries.
- **Event type**: A kind of game that can be added to a tournament; declares its limits, options, rules, and admin and player screens.
- **Event**: One use of an event type within a tournament; has a host, options, a late-join setting, a player list, optional teams, a status, and results.
- **Team**: A named group of players. With random teams it exists for one event; with fixed teams it is formed at the first team event and reused by every later team event in the tournament.
- **Team name vote**: The name options a team's members submitted or generated, and each member's ranked ballot, for one team.
- **Score entry**: One recorded change to a player's score, attributed to an event or to an admin action.
- **Hall of Fame record**: The completed tournaments and the per-profile and per-event-type statistics derived from score entries.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: A new player can go from scanning the code to appearing on the roster in under 30 seconds.
- **SC-002**: A returning player on a remembered device can check in to a new tournament in under 10 seconds with a single confirmation.
- **SC-003**: A checked-in device is still recognized as the same player after a reload in 100% of tested cases.
- **SC-004**: An admin can add an event, start it with the checked-in players, and reach its admin screen in under 60 seconds.
- **SC-005**: Every player's displayed total equals the sum of their score entries in 100% of tested cases, and every entry shows its origin.
- **SC-006**: Attempts by a player or spectator device to change a score directly are rejected in 100% of tested cases.
- **SC-007**: Admin-only event information is absent from what player and spectator devices receive in 100% of tested cases.
- **SC-008**: 95% of accepted event actions and score changes appear on connected devices within one second.
- **SC-009**: The second event type delivered with this feature is added without modifying the first event type or the shared scoring, check-in, and Hall of Fame behavior.
- **SC-011**: With display mode open, the shared screen reflects each event change within one second for 95% of changes, with no interaction on that screen for the whole tournament.
- **SC-012**: In a fixed-team tournament, team membership and names are identical across all team events in 100% of tested cases, apart from admin-placed late arrivals.
- **SC-013**: A team of four can submit, rank, and settle on a name in under 60 seconds, and a naming vote never delays an event by more than its time limit.
- **SC-014**: Thirty guests on one network can all check in within five minutes without any being refused for making too many requests.
- **SC-015**: When thirty players act within the same two seconds, every action is recorded exactly once in 100% of tested cases.
- **SC-016**: A host role can be offered, accepted, and in use on the other player's device in under 20 seconds, and taken back by the admin in under 5 seconds.
- **SC-010**: All results recorded before this feature remain visible in the Hall of Fame after the change.

## Assumptions

- The site runs on the organiser's home network and is reached only from devices on that network; it is not exposed to the internet. Guests therefore join the Wi-Fi first and then scan the join code.
- One friend group uses a deployment. Profiles and the Hall of Fame are shared by everyone who has a valid join code; there is no separate group or league concept.
- Picking a previous profile is not identity verification. Anyone with the join code can claim any profile that is not already checked in; this is an accepted casual-play tradeoff, mitigated by one check-in per profile per tournament and the admin's release control.
- A device is remembered through information saved in that browser. Clearing it, using private browsing, or switching browsers makes the device new again.
- Spectators who do not check in can still open a tournament with the join code and watch standings and events read-only.
- The offer of a host role is made only by the tournament admin; a host cannot pass the role on themselves.
- When late join is enabled for an event, an admin who has checked in may also opt in after the event has started, on the same terms as any other late player.
- How a team result becomes per-player scores is decided by each event type. For the score-round event in this feature, each team member receives the team's points.
- Events hold their own provisional scores while running; points reach the tournament standings when the event finishes.
- Team scores are shown only within the event they belong to, including when fixed teams are used; there is no night-long team leaderboard and no team entry in the Hall of Fame.
- The team mode and team-name mode are chosen when the tournament is created and cannot be changed afterwards.
- Ranked-choice counting uses instant runoff: the option with the fewest first choices is eliminated and its ballots move to their next choice until one option has a majority. Members may rank any number of options, including their own. Unbreakable ties are decided at random.
- Players added by the admin without a device do not vote.
- Wi-Fi details are saved with the tournament so that any shared screen opened with the join code can show them. This is acceptable because only devices already on the network can reach the site.
- Team sizes are not capped. Fairness with uneven teams is left to the admin and to each event type's scoring.
- An event type is either individual or team. A game wanted in both forms is offered as two event types.
- Display mode is a way of viewing a tournament, not a separate sign-in: anyone with the join code can open it. Sound effects and animations for specific events are left to each event type.
- Richer event types such as a quiz, Jeopardy, or bingo are follow-on features built on this contract and are out of scope here.
- Merging duplicate profiles is out of scope for this feature.
- The existing six-digit join code, admin capability, rate limits, and live-update behavior are reused.
