# Feature Specification: Modular Tournament Platform

**Feature Branch**: `003-modular-tournament-system`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "A modular approach so you can add/remove stuff easily down the line. Players have a name, score total, and can be assigned a team or challenges for an event. Events are built as a plugin system: each event has its own rules, screens, objectives and challenges (think a quiz board, a quiz, bingo), a min and max number of teams and players, takes in a player list and optional number of teams, outputs the score to add to each player, has an admin and a player view screen, and can enable or disable late join. A tournament is a set of events. The admin runs each event and can opt in to being a player. Scoring is done per event and can't be changed by players outside of the event; admins can edit scores; players can see everyone's total as well as the breakdown. One QR code brings a person to a check-in screen where they self-register, picking a previous profile or creating a new one, and their device remembers who they are. There is a Hall of Fame. A display mode for the presenting TV with a fixed header holding join and Wi-Fi codes. Fixed or random teams and manual or random team names chosen at tournament creation, with a ranked-choice name vote. Events define themselves as individual or team. Players can see the event list, history, scoreboard, the active event, and their team. The tournament admin can assign another player to host a single event. Events may define their own setup and store data across tournaments."

## Scope

This specification covers the **platform**: tournaments, check-in, scoring, teams, the event framework, display mode, the Hall of Fame, and the tools around them. It delivers **no playable event types**. Every event type (for example a timed challenge, a score round, a quiz board, a quiz, bingo) is specified and built separately, one at a time, on the event framework defined here.

The platform and the first event type are released together. The platform is not put into use for a real night on its own. The current challenge-and-timer screen, the tournament-wide teams, and the score buttons that anyone with the join code can use are removed by this feature and are not kept as a stopgap.

A practice event used only for testing is part of this feature so the event framework can be verified before any real event exists. It is never offered to admins.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Check in by scanning one code (Priority: P1)

As a guest, I want to scan a single code, pick who I am or register as someone new, and have my phone remember me, so I can join in seconds without the admin typing my name.

**Why this priority**: Every other capability depends on knowing which device belongs to which player.

**Independent Test**: Create a tournament, scan its code on a second device, register a new name, and verify the player appears on the admin's roster. Reload the second device and verify it is still that player.

**Acceptance Scenarios**:

1. **Given** a tournament that is not completed, **When** the admin opens it, **Then** a scannable join code and the matching six-digit code are shown.
2. **Given** a person scans the code, **When** the page opens, **Then** they land directly on the check-in screen for that tournament.
3. **Given** the check-in screen, **When** a person types a name, **Then** matching previous profiles are offered with enough history to tell them apart, alongside the option to create a new profile.
4. **Given** a person picks or creates a profile, **When** check-in completes, **Then** they appear on the roster and their device shows the player view as that player.
5. **Given** a checked-in device, **When** the page is reloaded or the code is scanned again, **Then** the device is still recognized as the same player.
6. **Given** a device that checked in at an earlier tournament, **When** it scans the code for a new tournament, **Then** it is greeted by name and can check in with one confirmation.
7. **Given** a profile already checked in to this tournament, **When** another device picks it, **Then** it is told the profile is already checked in and offered "This is me, move me to this phone".
8. **Given** a move-to-this-phone request, **When** the admin approves it with one tap, **Then** the new device becomes that player with their points, team, and event place intact, and the old device is no longer that player.
9. **Given** a person on the check-in screen, **When** they choose "Just watching", **Then** they get the read-only view, the device remembers that choice, and a way to join as a player stays visible.
10. **Given** a checked-in player who has not yet played in any event, **When** they choose "Not me", **Then** their check-in is undone and they can pick again.
11. **Given** a check-in request whose reply is lost on a poor connection, **When** the device tries again, **Then** the same check-in completes rather than reporting the profile as taken.
12. **Given** thirty guests on the same network, **When** they all check in within a few minutes, **Then** none is refused for making too many requests.

---

### User Story 2 - Run a tournament as a set of events (Priority: P1)

As an admin, I want to build a tournament from the available event types and run them one at a time, so a night is a sequence of different games.

**Why this priority**: This is the core structural change: the tournament is a container and each activity is an event with its own rules.

**Independent Test**: Using the practice event, create a tournament, add two events, start the first with the checked-in players, finish it, start the second, finish it, and complete the tournament.

**Acceptance Scenarios**:

1. **Given** a tournament, **When** the admin adds an event, **Then** they choose from the available event types and can set that event's options, including whether late join is allowed.
2. **Given** an event that has not started, **When** its host reviews the players, **Then** every checked-in player is included by default, the host can leave individuals out, and players who are away, removed, or without a phone (for an event that needs phones) are clearly marked as not playing and why.
3. **Given** an event type with a minimum and maximum number of players or teams, **When** the host tries to start outside those limits, **Then** it does not start and the host is told which limit was not met.
4. **Given** an event is running, **When** the host finishes it, **Then** the event's scores are added to each player and the event can no longer be played.
5. **Given** an individual event with late join enabled, **When** a player checks in after it has started, **Then** they join it automatically.
6. **Given** a team event with late join enabled, **When** a player checks in after it has started, **Then** the host sees a prompt naming the player with the smallest team suggested, places them with one tap, and meanwhile the player's device says they are waiting to be added.
7. **Given** an event with late join disabled, **When** a player checks in after it has started, **Then** their device says they will join from the next event and they can watch.
8. **Given** a player who is going home, **When** they or the admin mark them away, **Then** they keep their points and standing, are skipped when later events choose players, and can be marked back at any time.
9. **Given** a player in a running event, **When** they are marked away or removed, **Then** they leave the event, it carries on without waiting for them, and they keep the points they had earned in it.
10. **Given** an event is forming teams, running, or showing its reveal, **When** the admin tries to start another, **Then** it is refused until the current one is finished or cancelled.

---

### User Story 3 - Trustworthy scoring with a visible breakdown (Priority: P1)

As a player, I want scores to come only from events or from the admin, and to see where everyone's points came from, so the standings are trusted.

**Why this priority**: Today anyone with the join code can change anyone's score.

**Independent Test**: Finish a practice event that awards points, apply an admin adjustment, and verify each total equals the sum of its recorded entries with every entry showing its origin. Verify a player device cannot change a score.

**Acceptance Scenarios**:

1. **Given** an event finishes, **When** its results are recorded, **Then** each participating player receives a score entry attributed to that event.
2. **Given** a player or spectator device, **When** it attempts to change any score outside an event's own rules, **Then** the change is rejected.
3. **Given** the admin, **When** they add or subtract points for a player with a reason, **Then** the adjustment is recorded as an admin action and the total changes accordingly.
4. **Given** a finished event with a mistake in it, **When** the admin corrects a player's or a team's points for that event, **Then** the correction is recorded against that event and the event's results, standings, and breakdown all reflect it.
5. **Given** any viewer, **When** they open the scoreboard, **Then** they see every player's total and each player's breakdown by event and by admin action.
6. **Given** a completed tournament, **When** anyone attempts to change a score, **Then** the change is rejected.

---

### User Story 4 - A screen for each role, and a home for players (Priority: P2)

As a player, I want my own screen for the current event that shows only what I should see, and to be able to look at the event list, scoreboard, and Hall of Fame without losing my place.

**Why this priority**: Per-role screens are what make richer events possible, and the player home is where a guest spends the night.

**Independent Test**: Run a practice event with a host device, a player device, and a spectator device; verify each shows its own screen, that host-only and other players' private information never reaches the wrong device, and that a player can switch tabs and return to the event unchanged.

**Acceptance Scenarios**:

1. **Given** a running event, **When** its host opens the tournament, **Then** they see that event's host screen.
2. **Given** a running event, **When** a player in it opens the tournament, **Then** they see that event's player screen with their own assignments.
3. **Given** an event holds information for the host only or for one player only, **When** anyone else views it, **Then** that information is not delivered to their device.
4. **Given** a spectator, or a player who is not in the running event, **When** they open the tournament on a phone, **Then** they see a phone-sized read-only view of the event.
5. **Given** a checked-in player at any time, **When** they use their device, **Then** they can move between the active event, the event list, the scoreboard, and the Hall of Fame, and returning to the active event resumes where it was.
6. **Given** the event list, **When** anyone opens it, **Then** every event is shown in order with its title, type, individual or team, host, status, and, once finished, its results.
7. **Given** a player who is on a team, **When** they use their device, **Then** their team's name and members are always shown.
8. **Given** a player is looking at another tab, **When** an event starts or needs their input, **Then** their device draws their attention to it.
9. **Given** an event type the installed app has no screens for, **When** it is shown, **Then** a plain fallback with its name, players, teams, and status is shown instead of an error.

---

### User Story 5 - Admin control on any device, and the admin plays (Priority: P2)

As the admin, I want to regain control from another device with a PIN, and to play in events myself by default.

**Why this priority**: A dead phone must not end the night, and in a friend group the admin is usually a player too.

**Independent Test**: Create a tournament with an admin PIN on one device, enter the PIN on a second device, and run an event from it. Check in as a player on the admin device and verify the admin scores in an event.

**Acceptance Scenarios**:

1. **Given** the admin is creating a tournament, **When** they set it up, **Then** they choose an admin PIN.
2. **Given** any device viewing the tournament, **When** the correct admin PIN is entered, **Then** that device gains admin control, in addition to any device that already has it.
3. **Given** repeated wrong PINs, **When** the limit is reached, **Then** further attempts are refused for a period.
4. **Given** the admin's device is reloaded, **When** it reopens the tournament, **Then** it still has admin control.
5. **Given** the admin's device, **When** they use it, **Then** they have the player tabs plus a Players tab (roster, away, phone-move requests, release, remove, restore) and a Settings tab (join code, Wi-Fi details, display link, admin PIN).
6. **Given** an admin who has checked in as a player, **When** events choose their players, **Then** the admin is included by default with a visible switch to sit out.
7. **Given** an event whose host may not play, **When** the admin is its host, **Then** the admin is not a player in it; if the host role is with someone else before it starts, the admin plays.
8. **Given** something needs the admin, such as a late arrival waiting for a team or a phone-move request, **When** the admin is on any tab, **Then** a prompt appears.

---

### User Story 6 - Hall of Fame across tournaments (Priority: P2)

As a member of the group, I want a Hall of Fame showing past tournaments and all-time records per person.

**Why this priority**: The existing Hall of Fame must keep working; the all-time view is the reason for persistent profiles.

**Independent Test**: Complete two tournaments in which the same profile takes part and verify both appear with winners and that profile's combined statistics are correct.

**Acceptance Scenarios**:

1. **Given** completed tournaments, **When** the Hall of Fame is opened, **Then** each is listed with its date, final standings, and winners.
2. **Given** the all-time table, **When** it is shown, **Then** profiles are ranked by tournaments won, with ties broken by the share of possible points earned, and each row shows tournaments won, tournaments attended, and points earned out of points possible.
3. **Given** a player missed an event or arrived after it, **When** their points possible are worked out, **Then** only events they took part in count.
4. **Given** a completed tournament in which nobody scored, **When** it is listed, **Then** it has no winner.
5. **Given** completed events of the same type across tournaments, **When** records by event type are shown, **Then** the top performers for each type are listed.
6. **Given** results recorded before this feature, **When** the Hall of Fame is opened, **Then** they still appear, count toward tournaments won, are left out of the points-possible share, and each historic name exists as a profile that can be picked at check-in.

---

### User Story 7 - Present the tournament on a shared screen (Priority: P2)

As an admin, I want a display mode for the TV everyone is watching, with the codes to get on the Wi-Fi and join always visible.

**Why this priority**: Many events are played around one shared screen while the host runs them from another device and players use their phones.

**Independent Test**: Open a tournament in display mode on a second screen, run a practice event from the host device, and verify the display follows along with no controls and no host-only information.

**Acceptance Scenarios**:

1. **Given** any device on the network, **When** someone opens the site, enters the six-digit code, and chooses TV display, **Then** it shows the tournament in display mode without check-in or admin access. The admin can also open it from a link.
2. **Given** display mode, **When** anything is shown, **Then** a header stays on screen with a labelled Wi-Fi code first (when the admin has provided Wi-Fi details) and a labelled join code second, each with its text equivalent beside it.
3. **Given** display mode with no event running, **When** it is in the lobby or between events, **Then** the codes are large enough to scan from across a room and the display shows who has checked in and the standings.
4. **Given** display mode during an event, **When** the event is shown, **Then** the header shrinks to a slim strip and the rest of the screen is the event's display screen.
5. **Given** display mode, **When** an event starts, progresses, or finishes, **Then** the display follows without anyone touching the shared screen.
6. **Given** players have something to do on their phones, **When** the display is shown, **Then** it shows a banner saying so, a countdown where there is one, and the names of those still to respond.
7. **Given** an event with host-only or player-private information, **When** it is shown in display mode, **Then** that information is not delivered to the display.
8. **Given** the display loses its connection, **When** it is no longer up to date, **Then** it shows a visible warning and recovers by itself when the connection returns.
9. **Given** the tournament is completed, **When** the display is shown, **Then** it shows final standings and winners.

---

### User Story 8 - Fixed or random teams that name themselves (Priority: P2)

As an admin, I want to decide when creating a tournament whether teams stay the same all night or are redrawn for each event, and whether teams name themselves or get a generated name.

**Why this priority**: It shapes the feel of the whole night for team events.

**Independent Test**: Create one tournament with fixed teams and manual names and one with random teams and random names. In each, run two practice team events and verify membership, naming, carry-over versus redraw, and the between-event changes allowed for fixed teams.

**Acceptance Scenarios**:

1. **Given** the admin is creating a tournament, **When** they set it up, **Then** they choose fixed or random teams and manual or random team names, and these cannot be changed afterwards.
2. **Given** a team event must form teams, **When** its host starts it, **Then** the host chooses the number of teams within the event type's limits and either a random balanced draw, which they may adjust, or assigning every player by hand. Only the host sees this draft.
3. **Given** a draft, **When** the host confirms it, **Then** membership is locked, players see their teams, and naming begins.
4. **Given** random teams, **When** each team event starts, **Then** new teams are formed for that event only.
5. **Given** fixed teams, **When** the first team event's teams are confirmed and named, **Then** they become the tournament's teams and every later team event uses them without asking again.
6. **Given** fixed teams exist, **When** no team event is forming or running, **Then** the admin can move players between teams and place players who checked in since; team names and the number of teams do not change.
7. **Given** fixed teams and a team with nobody present for an event, **When** the event starts, **Then** that team sits the event out and returns when a member does.
8. **Given** fixed teams, **When** a team event's limits are not met by the teams taking part, **Then** it does not start and the host is told why.
9. **Given** a team event is cancelled before its newly formed teams have been confirmed and named, **When** the next team event starts, **Then** teams are formed from scratch; once confirmed and named, fixed teams survive a cancellation.
10. **Given** random team names, **When** teams are confirmed, **Then** each receives a unique generated name.
11. **Given** manual team names, **When** teams are confirmed, **Then** each member's device shows a naming screen for their own team where they can submit names, add a generated option, rank the options, and see their team's current result update live as teammates rank.
12. **Given** a member is happy with their ranking, **When** they lock in, **Then** teammates see they have locked in and the ranking can no longer be changed.
13. **Given** a naming vote, **When** every member with a phone has locked in, the time limit ends, or the host ends it, **Then** the winner is decided by ranked-choice counting of every ranking submitted so far, locked in or not.
14. **Given** a naming vote is running, **When** the host needs more time, **Then** they can add thirty seconds.
15. **Given** a team with no options or no rankings when the vote ends, **When** names are decided, **Then** it receives a generated name.
16. **Given** a naming vote is in progress, **When** other teams, spectators, and the shared screen view the tournament, **Then** they see teams, members, and who is still to lock in, but not another team's options.
17. **Given** names are decided, **When** the reveal is shown, **Then** the shared screen shows every team with its members and name, phones show the player's own team and the others, and play begins only when the host taps start.
18. **Given** a team event finishes, **When** results are shown, **Then** team rankings are shown for that event only; there is no night-long team ranking.

---

### User Story 9 - Hand an event to another host (Priority: P2)

As the tournament admin, I want to hand the running of a single event to another player, so someone else can host a game while I play in it.

**Why this priority**: It lets the organiser take part in events with hidden information and spreads the work of running the night.

**Independent Test**: Offer the host role for one event to a checked-in player, accept on their device, run and finish the event from it while the admin plays, and verify the role gave no power outside the event and ended with it.

**Acceptance Scenarios**:

1. **Given** an event that is not finished, **When** the admin offers its host role to a checked-in player with a phone, **Then** that player's device asks them to accept or decline, and the admin remains host until they accept.
2. **Given** a player accepts, **When** they open the event, **Then** they can set it up, start it, form and confirm teams, add late players, run it, and finish or cancel it.
3. **Given** a player is hosting, **When** they try anything outside that event, **Then** it is refused.
4. **Given** another player is hosting, **When** the admin views that event, **Then** the admin sees only what a player or spectator sees.
5. **Given** another player is hosting, **When** the admin takes the role back, **Then** it returns immediately without the host's agreement and the admin is asked whether to host or offer it to someone else.
6. **Given** an event type that allows its host to play, **When** a player in the event becomes host, **Then** nothing changes about their playing.
7. **Given** an event type that does not allow its host to play, **When** a player in the event becomes host, including the admin taking the role back, **Then** they are warned first, leave the event as a player, receive no points for it, and cannot rejoin it as a player.
8. **Given** a hosted event finishes or is cancelled, **When** the next event begins, **Then** the former host has no host powers.
9. **Given** any viewer, **When** they look at the event list or the shared screen, **Then** they can see who is hosting each event.

---

### User Story 10 - Prepare events ahead and reuse content (Priority: P2)

As an organiser, I want each event type to have its own setup and its own library of content that carries across tournaments, so I can prepare before the night and see what has been used before.

**Why this priority**: Events such as a quiz board cannot run without prepared content, and preparing it happens days before the party. The framework must provide this before such events can be specified.

**Independent Test**: Using the practice event, open the library area with the organiser PIN, add items, create a tournament, pick items in the event's setup, run the event, and verify the items show as used in that tournament when setting up a later one.

**Acceptance Scenarios**:

1. **Given** an event type that defines a setup, **When** the event is added to a tournament, **Then** its host can open a setup screen for it before it starts, in as many sittings as needed.
2. **Given** an event whose setup is not complete, **When** its host tries to start it, **Then** it does not start and the host is told what is missing.
3. **Given** the library area, **When** someone enters the organiser PIN, **Then** they can view and edit the library of every event type.
4. **Given** an event type with its own PIN, **When** someone enters that PIN, **Then** they can view and edit only that event type's library.
5. **Given** a library, **When** it is viewed in the library area or in an event's setup, **Then** each item shows when and in which tournaments it was used, or that it has never been used.
6. **Given** an event finishes or is cancelled, **When** it closes, **Then** the library items it used are recorded as used in that tournament.
7. **Given** a player, spectator, or the shared screen, **When** they use the app, **Then** they cannot see any library.
8. **Given** an event type is no longer offered, **When** it is later offered again, **Then** its library and usage history are still there.

---

### User Story 11 - Fix mistakes (Priority: P2)

As an admin, I want to be able to undo the mistakes that happen on a real night.

**Why this priority**: Without these, a slip of the thumb or a wrong name permanently damages the night's record.

**Independent Test**: Trigger each mistake in turn (wrong profile, accidental finish, accidental complete, test tournament) and verify each can be corrected and that standings and the Hall of Fame reflect the correction.

**Acceptance Scenarios**:

1. **Given** the host is about to finish or cancel an event, or the admin is about to complete the tournament, **When** they tap it, **Then** they are asked to confirm.
2. **Given** a completed tournament, **When** the admin reopens it using the admin PIN, **Then** it is active again and can be changed.
3. **Given** a cancelled or finished event, **When** the admin duplicates it, **Then** a new unstarted event is created with the same type, options, and setup.
4. **Given** a tournament that should not count, **When** the admin deletes it, **Then** it and its scores disappear from the Hall of Fame and all-time statistics.
5. **Given** a player checked in as the wrong profile, **When** the admin switches them to another profile, **Then** their participation in this tournament, points included, moves to that profile.
6. **Given** a profile with a typo, **When** the admin renames it, **Then** the new name shows everywhere.
7. **Given** a profile with no history, **When** the admin deletes it, **Then** it no longer appears in search.
8. **Given** a profile with history, **When** the organiser anonymises it, **Then** its name becomes "Former player", it no longer appears in search, and past results and other people's standings are unchanged.
9. **Given** the admin removed a player, **When** that person tries to check in again, **Then** the profile shows as removed and cannot be picked for this tournament until the admin restores it; restoring brings back their points.

---

### User Story 12 - Add a new event type without changing existing ones (Priority: P3)

As a maintainer, I want to add a new event type by providing only that event's own rules and screens.

**Why this priority**: It is the long-term goal of the design, proven by the practice event and then by each real event specification.

**Independent Test**: Add a new event type and verify it can be selected, set up, run, and scored while no existing event type or shared screen was modified beyond listing the new type as available.

**Acceptance Scenarios**:

1. **Given** a new event type that provides its declarations, rules, and screens, **When** it is listed as available, **Then** admins can add it to a tournament like any other.
2. **Given** an event type is removed from the available list, **When** an admin adds events, **Then** it is not offered, and past results from it remain in standings and the Hall of Fame.
3. **Given** the practice event, **When** the framework's checks are run, **Then** it exercises private per-player information, a time limit, a player without a phone, team and individual forms, setup, and library use.

### Edge Cases

- Two devices claim the same profile at nearly the same moment; exactly one succeeds and the other is offered the move-to-this-phone request.
- Two people create profiles with the same name; both are allowed and are told apart by their history.
- A device's saved identity is cleared or the guest changes browser; it is treated as new and the guest uses the move-to-this-phone request.
- A device whose check-in was released, moved, or removed is returned to check-in or the spectator view with an explanation, not an error.
- More players are checked in than an event's maximum; the host must choose who sits out before it can start.
- A player arrives while teams are still a private draft; they are added to the pool the host is arranging. After confirmation they are a late arrival.
- An assigned placement leaves a team empty; the host is told every team needs at least one player.
- Every member of a team is without a phone; the team receives a generated name without waiting.
- A member submits a duplicate, blank, or over-long team name; it is refused with a reason.
- A new name option is added after a member ranked; their ranking still counts and they are prompted to place the new option unless they have locked in.
- A decided team name would clash with another team's name in the tournament; the team takes its next-ranked option, or a generated name if none remains.
- An event is cancelled after starting; no scores from it are recorded and it is shown as cancelled.
- An event finishes level and the host lets the tie stand; the event records the tied result as its type defines.
- A tie-breaker is cancelled part-way; the host is returned to the choice of tie-breaker.
- Many players act at the same moment; every accepted action is applied once, in the order received.
- A time limit ends while every phone is asleep; it takes effect as long as any device, such as the shared screen, has the tournament open, and otherwise the moment one does.
- A device loses connection during an event; when it reconnects it shows the current state for its role.
- The host's device stops responding; the admin takes the host role back and continues from the current state.
- A player declines a host offer or does not respond; the admin remains host.
- The person hosting is moved to a new phone; the admin takes the role back and can offer it to them again.
- The admin marks themselves away or sits out while hosting; they keep hosting.
- The admin completes the tournament with events not yet started; they are left as not played. Completing is refused while an event is forming or running.
- The Wi-Fi password contains punctuation, or the network has no password; the Wi-Fi code still works.
- Several displays are open for one tournament; all show the same thing.
- The admin opened the site by a name guests cannot reach, such as "localhost"; the admin is warned that the join code will not work for guests.
- A scanned code refers to a tournament that is completed or does not exist; the person sees a clear message and a way to the Hall of Fame.
- A removed person registers again under a new name; the admin sees the new name on the roster and can remove it.

## Requirements _(mandatory)_

### Functional Requirements

**Profiles and check-in**

- **FR-001**: The system MUST keep a persistent profile for each person, with a display name of 1-40 characters after trimming, that exists independently of any tournament.
- **FR-002**: The admin screen MUST show one scannable join code per tournament, with the six-digit code it represents.
- **FR-003**: Opening the scanned link MUST take the person directly to that tournament's check-in screen.
- **FR-004**: The check-in screen MUST let a person search previous profiles by name and either pick one or create a new one; each offered profile MUST show summary history so same-named profiles can be told apart.
- **FR-005**: A profile MUST NOT be checked in to the same tournament on more than one device at a time.
- **FR-006**: After check-in, the device MUST be recognized as that player for the rest of the tournament, including after reloads and repeat scans, and MUST be offered its remembered profile at later tournaments.
- **FR-007**: A check-in that is retried after a lost reply MUST complete as the same check-in.
- **FR-008**: A person whose profile is already checked in MUST be able to request, from a new device, that the player be moved to it; the move MUST take effect only when the admin approves, and MUST keep the player's points, team, and event place.
- **FR-009**: The check-in screen MUST offer "Just watching", which gives the read-only view, is remembered by the device, and leaves a way to join as a player.
- **FR-010**: A checked-in player MUST be able to undo their own check-in until they have taken part in an event; afterwards only the admin can change it.
- **FR-011**: The admin MUST be able to add a player on behalf of someone without a phone, release a check-in, and remove a player. A removed player MUST keep their recorded scores, MUST NOT be able to check in to that tournament again, and MUST be restorable by the admin with their points.
- **FR-012**: The admin or the player themselves MUST be able to mark a player away and back. An away player MUST keep their points and standing and MUST be skipped when events choose players.
- **FR-013**: Check-in and profile search MUST be limited in rate to discourage abuse, in a way that does not block a full party joining from one network within a few minutes.
- **FR-014**: Check-in MUST be available while a tournament is in setup or active and refused once it is completed.
- **FR-015**: A device whose saved identity is no longer valid MUST be told why and returned to check-in or the spectator view.

**Tournaments and events**

- **FR-016**: A tournament MUST consist of an ordered list of events and MUST keep the setup, active, and completed lifecycle. Creating a tournament MUST require the organiser PIN.
- **FR-017**: The admin MUST be able to add, configure, reorder, duplicate, and remove events that have not started, choosing each from the available event types.
- **FR-018**: Each event type MUST declare: whether it is an individual or a team event; a minimum and maximum number of players; for team events a minimum and maximum number of teams; whether its host may play; whether every player needs their own phone; its default late-join setting; its options; and whether it has a setup step.
- **FR-019**: Starting an event MUST take its chosen players and, for a team event that must form teams, the number of teams, and MUST be refused when a declared limit is not met or its setup is incomplete, naming the reason.
- **FR-020**: The player list shown before an event starts MUST mark players who will not take part and why: left out by the host, away, removed, or without a phone for an event that needs phones.
- **FR-021**: Each event MUST have a late-join setting. When disabled, the player list is fixed at start. When enabled, a late arrival joins an individual event automatically and is placed by the host in a team event.
- **FR-022**: A player without a phone MUST be left out of an individual event that needs phones, and MAY be on a team in a team event that needs phones.
- **FR-023**: At most one event in a tournament MAY be forming teams, running, or showing its reveal at a time.
- **FR-024**: Finishing an event MUST output, for each player in it, the points earned and the maximum that player could have earned; an event with no natural maximum MUST use the highest score in that event. For team events it MUST also output each team's score for that event. Finishing MUST lock the event. Cancelling MUST record no scores.
- **FR-025**: A player who leaves a running event, by being marked away or removed, MUST keep the points earned in it so far, and the event MUST continue without waiting for them.
- **FR-026**: Each event type MUST provide a host screen, a player screen, a display screen for the shared screen, and a phone-sized read-only screen. The platform MUST show a plain fallback for an event type whose screens are unavailable.
- **FR-027**: Information an event marks as host-only or private to one player MUST NOT be delivered to any other device.
- **FR-028**: Actions within an event MUST be accepted only from its host or from a player in it, as its rules allow. When many arrive together, each accepted action MUST be applied exactly once and in the order the system received them.
- **FR-029**: Any time limit, including the team-name vote and limits set by an event, MUST take effect when it expires without anyone acting, as long as at least one device is viewing the tournament. Countdowns on different devices MUST agree to within one second regardless of each device's clock.
- **FR-029a**: An event MUST be able to mark part of what everyone may see (for example, the order players buzzed in) to be delivered to every device with the live update itself, without a further request. Nothing host-only or private MUST ever be delivered this way.
- **FR-029b**: An event type MUST declare whether it settles ties itself or uses a tie-breaker. When an event that uses a tie-breaker finishes with a tie it reports as mattering, the event MUST pause before points are recorded and show the host who is tied and for which place.
- **FR-029c**: The host MUST then choose a tie-breaker from those available, or let the tie stand. A tie-breaker MUST run with only the tied teams or players, MUST report an order, MUST award no tournament points of its own, and MUST be shown as part of the event it settled, not as a separate event. If it separates some entrants and leaves others level, the host MUST be asked again for only those still level. Until the tie is settled the host MUST be able to return to the event as it was before finishing.
- **FR-029d**: An event type MUST be able to be marked as a tie-breaker, so that it is offered for breaking ties and not offered as an ordinary event. The platform MUST include one tie-breaker, "Host decides", in which the host sets the order.
- **FR-029e**: When a tournament is completed with players level on the top score, the admin MUST be asked whether to settle it or to record joint winners. Settling it uses "Host decides" among the tied players, run by the admin.
- **FR-030**: Adding or removing an event type MUST NOT require changing any other event type or any shared behaviour, other than listing the event type as available.
- **FR-031**: The platform MUST include a practice event, used only for verification and never offered to admins, that exercises every part of the event framework.
- **FR-032**: This feature MUST remove the existing challenge-and-timer screen, tournament-wide teams, and shared-code score changes. No playable event type is delivered by this feature.

**Event setup and libraries**

- **FR-033**: An event type MAY define a setup screen, available to the event's host from when the event is added until it starts, and MAY require setup to be complete before the event can start.
- **FR-034**: The platform MUST give each event type its own library of items that persists across tournaments and survives the event type being withdrawn and restored. An event type MUST NOT be able to read another's library.
- **FR-035**: The platform MUST record which library items each finished or cancelled event used, MUST treat an item as unused again only when every tournament that used it has been deleted, and MUST show, wherever a library is viewed, when and in which tournaments each item was used.
- **FR-036**: A library MUST be visible and editable only: in the library area, to someone who entered the organiser PIN or that event type's PIN; and in an event's setup, to that event's host. Players, spectators, and the shared screen MUST NOT receive library contents except what an event deliberately shows during play.
- **FR-037**: The library area MUST be usable without any tournament existing. The organiser PIN MUST open every library; the organiser MUST be able to set, change, and clear a separate PIN for each event type that opens only its library.
- **FR-037a**: An event type MUST be able to refuse a new or changed library item by comparing it with its own existing items (for example, to forbid duplicates), and MUST be able to decide which changes are allowed to an item that has been used.
- **FR-037b**: The library area MUST accept many items pasted at once for event types that support it, show each as new, refused, or invalid before saving, and save only those confirmed.
- **FR-037c**: A library item MUST be able to carry uploaded files (images, sound, video) within size limits of 5 MB per image, 10 MB per sound, and 50 MB per video. A file MUST reach a device only when that device may see the library or when a running event shows it to that device's role, and its address MUST NOT reveal its original name.
- **FR-037d**: When an event is started, its saved setup MUST be checked again against its library, so the event type can replace or refresh anything that has changed since, and the host MUST be shown what changed.

**Hosts and admin**

- **FR-038**: The admin MUST choose an admin PIN when creating a tournament. Entering it on any device MUST give that device admin control alongside existing admin devices, and admin control MUST survive a reload. Wrong attempts MUST be limited.
- **FR-039**: Every event MUST have exactly one host at a time: the tournament admin unless the role has been handed to a checked-in player.
- **FR-040**: The admin MUST be able to offer an event's host role to any checked-in player with a phone, before or during the event, and to withdraw the offer. The player MUST accept or decline on their own device, and the current host MUST remain until the offer is accepted.
- **FR-041**: A player hosting an event MUST be able to do everything within that event that the admin could, including its setup, and MUST NOT gain any ability outside it. The role MUST end when the event is finished or cancelled.
- **FR-042**: The admin MUST be able to take the host role back at any time without agreement, and MUST then be offered the choice of hosting or offering it to another player.
- **FR-043**: Host-only information MUST reach only the current host's device. While another player hosts, the admin MUST receive only a player's or spectator's view of that event.
- **FR-044**: When the event type allows its host to play, becoming or ceasing to be host MUST NOT change whether that person is playing. When it does not, a person who becomes host MUST be warned, removed from the event as a player with no points for it, and barred from rejoining it as a player.
- **FR-045**: An admin who has checked in as a player MUST be included in events by default, with a switch to sit out, subject to FR-044.
- **FR-046**: Requests that need the admin or host MUST appear as a prompt whichever screen they are on.

**Scoring**

- **FR-047**: Every change to a player's score MUST be recorded as an entry stating its amount, its origin (a specific event, a correction to a specific event, or an admin action), and when it was made. A player's total MUST equal the sum of their entries.
- **FR-048**: Players and spectators MUST NOT be able to change any score directly.
- **FR-049**: The admin MUST be able to add or subtract points for any player with a reason of 1-120 characters while the tournament is active; each adjustment MUST be a non-zero whole number between -10,000 and 10,000. Adjustments MUST NOT change points possible.
- **FR-050**: The admin MUST be able to correct a finished event's points for a player or for every member of a team while the tournament is active; the correction MUST be attributed to that event and reflected in its results.
- **FR-051**: Any viewer MUST be able to see every player's total and each player's breakdown by event and by admin action.
- **FR-052**: Completed tournaments MUST reject check-ins, event changes, and score changes until reopened.
- **FR-053**: Accepted changes MUST appear for all connected viewers within one second, and failures to save MUST be shown and never presented as success.

**Teams and team names**

- **FR-054**: When creating a tournament the admin MUST choose a team mode (fixed or random) and a team-name mode (manual or random); both MUST be unchangeable afterwards.
- **FR-055**: Whenever teams are formed, the host MUST choose the number of teams within the event type's limits and either a random draw balanced to within one player, adjustable before confirming, or assigning each player by hand. The draft MUST be visible only to the host. Confirming MUST lock membership; every team MUST have at least one player. There MUST be no maximum team size.
- **FR-056**: With random teams, teams MUST be formed anew at the start of every team event.
- **FR-057**: With fixed teams, the teams confirmed and named at the first team event MUST be reused by every later team event. Between events the admin MUST be able to move players between teams and place new arrivals; team names and the number of teams MUST NOT change. A team with no member present MUST sit the event out.
- **FR-058**: Teams formed for an event that is cancelled before they are confirmed and named MUST be discarded.
- **FR-059**: With random team names, each team MUST receive a unique generated name when confirmed.
- **FR-060**: With manual team names, each member with a phone MUST be able to submit names of 1-40 characters for their own team (up to eight options per team, no duplicates), add a generated option, and rank the options; MUST see their team's current ranked-choice result and who has locked in, updating live; and MUST be able to lock in, after which their ranking cannot change.
- **FR-061**: A naming vote MUST last ninety seconds by default. The host MUST be able to add thirty seconds or end it early. It MUST end when every eligible member has locked in, when time runs out, or when the host ends it. The winner MUST be decided by ranked-choice counting of every ranking submitted, with ties decided at random; a team without a result MUST receive a generated name.
- **FR-062**: A naming vote MUST be held once per set of teams: once per tournament with fixed teams, and at each team event with random teams.
- **FR-063**: A team's options and rankings MUST be visible only to its members and the host until the vote ends. Other viewers MUST see teams, members, and who is still to lock in.
- **FR-064**: Team names MUST be unique among teams in use in a tournament at the same time.
- **FR-065**: After names are decided, a reveal MUST show every team with its members and name, and play MUST begin only when the host starts it. With fixed teams the reveal happens once.
- **FR-066**: Team rankings MUST exist only within an event. There MUST NOT be a tournament-wide team ranking, and tournament standings and the Hall of Fame remain per player.

**Players' and admins' screens**

- **FR-067**: A checked-in player MUST be able to view, at any time, the active event, the event list, the scoreboard with breakdowns, and the Hall of Fame; spectators MUST have the same views read-only. Moving between them MUST NOT interrupt the player's part in the active event.
- **FR-068**: The event list MUST show each event's order, title, type, individual or team, host, status, and, once finished, each player's points and, for team events, that event's team ranking.
- **FR-069**: A player's device MUST show their current team name and members whenever they are on a team, and MUST make it obvious when an event is active or needs their input.
- **FR-070**: The admin's device MUST additionally provide the roster with each player's state and the admin's player controls, and the tournament's settings.

**Display mode**

- **FR-071**: The system MUST offer a display mode that needs neither check-in nor admin access, reachable by entering the six-digit code and choosing it, and from a link the admin can open.
- **FR-072**: Display mode MUST keep a header visible at all times with a scannable join code and, when Wi-Fi details exist, a scannable Wi-Fi code placed first, each labelled and accompanied by text. The codes MUST be large in the lobby and between events and MAY shrink to a slim strip during an event.
- **FR-073**: Below the header, display mode MUST show checked-in players and standings when no event is running, team forming and the name reveal when teams are being formed, the event's display screen while one runs, and final standings and winners when completed, following these changes automatically.
- **FR-074**: Whenever players have something to do on their phones, display mode MUST say so, with a countdown where there is one and the names of those still to respond.
- **FR-075**: Display mode MUST show no controls, MUST be legible from a distance, MUST receive only information everyone in the room may see, and MUST show a warning when it has lost its connection.
- **FR-075a**: Display mode MUST ask for one tap when opened so that events can play sound, and MUST show a reminder until it has been given.
- **FR-076**: The admin MUST be able to save Wi-Fi details (network name, password, security type) for the tournament and change or clear them; the display MUST reflect changes.

**Hall of Fame and history**

- **FR-077**: The Hall of Fame MUST list completed tournaments with date, final standings, and winners. A tournament in which nobody scored MUST have no winner.
- **FR-078**: The all-time table MUST rank profiles by tournaments won, breaking ties by points earned as a share of points possible, and MUST show tournaments won, tournaments attended, and points earned out of points possible. Points possible MUST count only events the player took part in.
- **FR-079**: The Hall of Fame MUST show top performers per event type.
- **FR-080**: Results recorded before this feature MUST be preserved and MUST count toward tournaments won but not toward the points-possible share; each distinct historic name MUST become a profile.

**Corrections and housekeeping**

- **FR-081**: Finishing an event, cancelling an event, completing a tournament, and deleting a tournament MUST each ask for confirmation.
- **FR-082**: The admin MUST be able to reopen a completed tournament using the admin PIN, and to delete a tournament, which MUST remove it and its scores from the Hall of Fame and all-time statistics.
- **FR-083**: The admin MUST be able to switch a player to a different profile, moving that tournament's participation and points; to rename a profile; and to delete a profile that has no history.
- **FR-084**: The organiser MUST be able to anonymise a profile that has history: its name becomes "Former player", it is no longer offered at check-in, and all results remain.
- **FR-085**: Phone screens MUST meet these accessibility targets: body text at least 16 px, tap targets at least 44 px, text contrast of at least 4.5:1, and no action that can only be done by dragging. Display screens MUST be readable from three metres on a typical television.
- **FR-086**: The system MUST keep a record of failed and rejected actions, without names or secrets, that the person running the site can read afterwards.

### Key Entities

- **Profile**: A person known to the group across tournaments; has a display name and accumulated history.
- **Tournament**: One night of play; has a team mode, a team-name mode, an admin PIN, optional Wi-Fi details, a roster, and an ordered list of events.
- **Tournament player**: A profile's participation in one tournament, bound to one device or to none; can be away or removed; has a total derived from score entries.
- **Event type**: A kind of game; declares its form, limits, options, rules, screens, and optionally a setup and a library.
- **Event**: One use of an event type in a tournament; has a host, options, setup, a late-join setting, players, optional teams, a status, and results.
- **Team**: A named group of players, formed for one event (random) or for the tournament (fixed).
- **Team name vote**: A team's name options and each member's ranking and lock-in.
- **Library item**: A piece of prepared content belonging to one event type, with a record of each tournament that used it.
- **Score entry**: One recorded change to a player's score, attributed to an event, a correction to an event, or an admin action.
- **Hall of Fame record**: Completed tournaments and the per-profile and per-event-type statistics derived from them.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: A new guest can go from scanning the code to appearing on the roster in under 30 seconds.
- **SC-002**: A returning guest on a remembered device can check in with a single confirmation in under 10 seconds.
- **SC-003**: Thirty guests on one network can all check in within five minutes with none refused for too many requests.
- **SC-004**: A checked-in device is still recognized as the same player after a reload in 100% of tested cases.
- **SC-005**: An admin can regain control on a second device with the PIN in under 30 seconds.
- **SC-006**: Every player's displayed total equals the sum of their score entries in 100% of tested cases, and every entry shows its origin.
- **SC-007**: Attempts by a player or spectator device to change a score directly are rejected in 100% of tested cases.
- **SC-008**: Host-only and other players' private information is absent from what every other device receives in 100% of tested cases, including the admin's device while another player hosts.
- **SC-009**: With thirty devices connected, 95% of accepted changes appear on every device within one second.
- **SC-010**: When thirty players act within the same two seconds, every action is recorded exactly once in 100% of tested cases.
- **SC-011**: A time limit takes effect within two seconds of expiring whenever at least one device is viewing the tournament.
- **SC-012**: With display mode open, the shared screen needs no interaction for a whole tournament.
- **SC-013**: In a fixed-team tournament, team names and the number of teams are identical across all team events in 100% of tested cases.
- **SC-014**: A team of four can submit, rank, and lock in a name in under 60 seconds.
- **SC-015**: A host role can be offered, accepted, and in use in under 20 seconds, and taken back by the admin in under 5 seconds.
- **SC-016**: The practice event is added, and later removed, without modifying any shared behaviour beyond the list of available event types.
- **SC-017**: All results recorded before this feature remain visible in the Hall of Fame.

## Assumptions

- The site runs on the organiser's home network and is reached only from devices on that network, over an ordinary (not secure) connection; it is not exposed to the internet. Guests join the Wi-Fi first and then scan the join code. Several decisions below rely on this and must be revisited if it changes.
- Because of that connection, phones cannot be kept awake by the site and cannot receive notifications from it. The shared screen is the main way the room learns that phones need attention.
- One friend group uses a deployment. Profiles and the Hall of Fame are shared by everyone on the network; there is no separate group or league concept.
- Picking a previous profile is not identity verification. Anyone on the network can claim a profile that is not checked in. This is an accepted casual-play tradeoff, bounded by one device per profile, admin approval for moving devices, and admin removal.
- A device is remembered through information saved in that browser. Clearing it, private browsing, or another browser makes the device new.
- One phone is one player. Two people sharing a device are handled by the admin adding one of them as a player without a phone.
- The organiser PIN is set by whoever installs the site, as part of its configuration. Until it is set it is 1234, and the README and the library area say so and recommend changing it. It is required to create tournaments, which also keeps a library's contents from being read by a guest who creates their own tournament.
- Wi-Fi details are saved with the tournament and shown to anyone who can open it. This is acceptable only because the site is not reachable from outside the network.
- The offer of a host role is made only by the tournament admin; a host cannot pass it on.
- Whoever prepares an event's content has seen it, and so is expected to host rather than play that event; the platform does not enforce this beyond the host-may-not-play rule.
- Team sizes are not capped and may be uneven. Fairness with uneven teams is left to the host and to each event type's scoring.
- An event type is either individual or team. A game wanted in both forms is offered as two event types.
- How a team result becomes per-player points, whether late joiners share in points scored before they joined, and what a library item contains are decided by each event type's own specification.
- Events hold their own provisional scores while running; points reach the tournament standings when the event finishes.
- Ranked-choice counting uses instant runoff: the option with the fewest first choices is eliminated and its rankings move to their next choice until one option has a majority.
- Merging two profiles that both have history is out of scope.
- Sound effects and animations are left to each event type.
