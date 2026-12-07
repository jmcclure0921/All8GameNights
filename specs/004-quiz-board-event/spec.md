# Feature Specification: Quiz Board Event

**Feature Branch**: `004-quiz-board-event`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "A category-and-value quiz board event with buzzers. Categories are selected when starting the event. Questions are never reused and cannot be duplicates. Everyone can buzz for their team. The screen shows buzz order. The host selects the winning team."

## Scope

This is the first event type for the [modular tournament platform](../003-modular-tournament-system/spec.md) and is deployed together with it. It follows the [event plugin contract](../003-modular-tournament-system/contracts/event-plugin.md) and relies on two platform capabilities added for it: recording used library items when an event is cancelled, and letting an event type refuse duplicate items and lock used ones (platform FR-035 and FR-037a).

It is an original quiz format: a board of categories and point values, teams buzzing on their phones, and a host who reads questions aloud and rules on answers. It uses no name, wording, artwork, sounds, or questions from any television quiz show.

Not included in this version: answer timers and picture questions.

## Declarations

| Declaration                   | Value                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Kind                          | Team                                                                                                           |
| Teams                         | 2 to 8                                                                                                         |
| Players                       | 2 or more; no upper limit beyond the platform's                                                                |
| Host may play                 | No. The host sees every answer.                                                                                |
| Phones needed by every player | No. A team needs at least one phone to buzz.                                                                   |
| Late join                     | On by default                                                                                                  |
| Options                       | Rounds, 1 to 5 (default 1); wager squares per round, 0 to 2 (default 1); final question on or off (default on) |
| Setup                         | Yes, done when starting the event                                                                              |
| Library                       | Yes: questions grouped by category                                                                             |

## User Scenarios & Testing

### User Story 1 - Play a board with buzzers (Priority: P1)

The host opens a question from the board and reads it aloud. Anyone on any team can buzz on their phone. The shared screen shows the order teams buzzed in. The host hears answers, marks a wrong answer so that team loses the value, and selects the team that got it right, which scores the value.

**Why this priority**: This is the event. Everything else supports it.

**Independent Test**: With three teams and a prepared board, open a question, buzz from phones on different teams, confirm the order shown matches the order pressed, award a team, and see its score rise by the question's value.

**Acceptance Scenarios**:

1. **Given** a board is showing, **When** the host selects a square, **Then** the question appears on the shared screen and every phone, the answer appears only to the host, and buzzers stay closed.
2. **Given** a question is showing with buzzers closed, **When** the host opens buzzers, **Then** every player's phone shows an active buzz button.
3. **Given** buzzers are open, **When** players on different teams buzz, **Then** the shared screen, the host, and every phone show the teams in the order their first buzz reached the server, with the name of the player who buzzed.
4. **Given** a team has already buzzed on this question, **When** another member of that team buzzes, **Then** the team's place does not change and that member sees their team is already in.
5. **Given** at least one team has buzzed, **When** the host selects a team as the winner, **Then** that team gains the question's value, the answer is shown to everyone, and the square is marked done.
6. **Given** a team has buzzed, **When** the host marks that team wrong, **Then** the team loses the question's value but never drops below zero, it cannot buzz again on this question, and other teams can still buzz or answer.
7. **Given** a team with 100 points answers a 300-point question wrongly, **When** the host marks it wrong, **Then** the team's score becomes 0.
8. **Given** a question is open, **When** the host selects "Nobody got it", **Then** no further points change, the answer is shown to everyone, and the square is marked done.
9. **Given** a player presses buzz before buzzers are open, **When** the press arrives, **Then** it is ignored and the player sees buzzers are not open yet.
10. **Given** the host has just made a ruling (right, wrong, or nobody), **When** the host selects "Undo", **Then** that ruling's points are restored exactly, including points lost to the zero floor, and the question returns to its state before the ruling with the buzz order kept.
11. **Given** every square in a round is done, **When** the host continues, **Then** the next round's board appears with its higher values, and team scores carry over.

---

### User Story 2 - Choose rounds and categories when starting (Priority: P1)

The admin sets the number of rounds, from one to five. When the host starts the event they pick which categories to play in each round from those with enough unused questions. Each round's board is filled automatically with questions that have never been played.

**Why this priority**: Without a board there is nothing to play, and choosing on the day lets the host suit the room.

**Independent Test**: With a library holding several categories, start the event, choose two rounds, pick four categories for each, and verify two boards appear with one unused question at each value in each category.

**Acceptance Scenarios**:

1. **Given** the host starts the event, **When** the category picker opens, **Then** each category shows how many unused questions it has at each value, and categories that cannot fill a column cannot be picked.
2. **Given** the host has picked between three and six categories for every round, **When** they continue, **Then** one unused question is drawn at random for each level in each category, and no category appears in more than one round.
3. **Given** a drawn board, **When** the host reviews it before play, **Then** they see every question and answer and can swap any one question for another unused question of the same category and value, if one exists.
4. **Given** the library cannot supply three categories for every round, **When** the host tries to start, **Then** the start is refused with a message saying more questions are needed.
5. **Given** an event with three rounds, **When** the boards are shown, **Then** round 1 squares are worth 100 to 500, round 2 squares 200 to 1,000, and round 3 squares 300 to 1,500.
6. **Given** the host is choosing categories, **When** players and the shared screen look at the event, **Then** they see only that the host is setting up the board.

---

### User Story 3 - Build a question library with no repeats (Priority: P1)

Before the day, someone with library access enters questions by category and value. A question that already exists cannot be entered again, and a question that has been shown in any event is never drawn again.

**Why this priority**: The event cannot run without questions, and repeated questions spoil it for returning guests.

**Independent Test**: Add a question, try to add it again with different capitalisation and punctuation and see it refused; play it in an event, then start another event and confirm it is never drawn.

**Acceptance Scenarios**:

1. **Given** the library area, **When** a question is added with a category, value, question text, and answer, **Then** it is saved as unused.
2. **Given** a question exists, **When** another is added whose text matches after ignoring case, spacing, and punctuation, **Then** it is refused and the existing question is shown, even if the existing one is used or archived.
3. **Given** a question has been shown to the room in any event, **When** any later board is drawn, **Then** that question is not eligible.
4. **Given** a question was drawn onto a board but never opened, **When** the event ends, **Then** it remains unused.
5. **Given** a used question, **When** someone views it in the library, **Then** it shows when it was played and cannot be edited or returned to unused.
6. **Given** the library, **When** someone views a category, **Then** they see how many unused questions remain at each value.

---

### User Story 4 - Follow along on the shared screen and phones (Priority: P2)

The shared screen shows the board, the open question, the buzz order, and team scores. Players' phones show the buzz button and their team's standing. Spectators see what the screen shows.

**Independent Test**: With the display open, play one question and verify the board, question, buzz order, answer reveal, and scores each appear at the right moment, and the answer never appears early.

**Acceptance Scenarios**:

1. **Given** no question is open, **When** anyone looks at the shared screen, **Then** they see the board with category names, values, and which squares are done, plus every team's score.
2. **Given** a question is open, **When** teams buzz, **Then** the shared screen lists teams in buzz order with the first team clearly marked.
3. **Given** a question is open and not ruled on, **When** any non-host device is inspected, **Then** the answer is not present on it.
4. **Given** a player's phone, **When** a question is open, **Then** it shows the question, a large buzz button, and after buzzing their team's place in the order.
5. **Given** a ruling is made, **When** the screen updates, **Then** it shows the answer and which team scored before returning to the board when the host continues.

---

### User Story 5 - Finish and score (Priority: P2)

When the last round is done, or the host decides to stop, the event finishes and each player receives their team's points.

**Independent Test**: Finish an event with questions remaining, confirm the prompt, and verify each player's tournament score rose by their team's total.

**Acceptance Scenarios**:

1. **Given** every square in the last round is done, **When** the host finishes, **Then** team totals are final and the event's team ranking is shown.
2. **Given** squares or rounds remain, **When** the host finishes, **Then** they are asked to confirm, and unopened questions stay unused.
3. **Given** the event finishes, **When** scores are written, **Then** every player on a team receives that team's total, and points possible for each player is the total value of all questions that were opened.
4. **Given** a player joined late or left early, **When** scores are written, **Then** they receive their team's full total.
5. **Given** the event is cancelled, **When** it closes, **Then** no points are awarded and questions that were opened are still marked used.

---

### User Story 6 - Wager squares (Priority: P2)

Hidden on each round's board are squares where, instead of buzzing, one team stakes points on a single answer. The host chooses which squares these are, or has them placed at random.

**Independent Test**: Set one wager square, open it, name the team, enter a wager, mark the answer wrong, and verify that team alone loses the wager and nobody could buzz.

**Acceptance Scenarios**:

1. **Given** the host is reviewing the boards before play, **When** they set wager squares, **Then** they can tap squares to choose them or have them placed at random, up to the number set for each round.
2. **Given** a board in play, **When** anyone but the host looks at it, **Then** nothing shows which squares are wager squares.
3. **Given** the host opens a wager square, **When** it opens, **Then** everyone sees it is a wager square and its category, the question stays hidden, and buzzers stay closed.
4. **Given** a wager square is open, **When** the host selects the team that chose it and enters the wager the team calls out, **Then** the wager must be at least 100 and no more than the larger of the team's score and the highest value on that round's board.
5. **Given** a wager is entered, **When** the host shows the question and marks the team right, **Then** the team gains the wager; marked wrong, it loses the wager, never dropping below zero.
6. **Given** a wager square is resolved, **When** the host selects "Undo", **Then** the score is restored and the wager and team can be re-entered.

---

### User Story 7 - Final question (Priority: P2)

After the last round every team secretly stakes some of its points on one last question and writes its answer on a phone. The host chooses the question beforehand or has one picked at random.

**Independent Test**: With three teams holding points, run the final question, enter different wagers and answers on phones, reveal them one team at a time, and verify each score changes by that team's wager only.

**Acceptance Scenarios**:

1. **Given** the host is setting up and the final question is on, **When** they choose it, **Then** they can pick any unused question not on a board or have one drawn at random from questions marked as final questions.
1. **Given** the last round is over, **When** the host starts the final question, **Then** they first set the minimum stake (default 0), whether wagers are entered on phones or in person, and separately whether answers are given on phones or in person; then everyone sees the category only.
1. **Given** wagering is open, **When** any member of a team enters or changes the wager on their phone, **Then** teammates see it, it must be between zero and the larger of the team's score and the minimum stake, and no other team or the shared screen can see it.
1. **Given** wagers are in person, **When** the category is shown, **Then** phones show no wager box, teams write their wagers down in the room, and at the reveal the host enters each team's wager, which must be between zero and the larger of that team's score and the minimum stake.
1. **Given** the host closes wagering and answers are on phones, **When** the question is shown, **Then** each team can type and change one shared answer on their phones until the host closes answers.
1. **Given** the host closes wagering and answers are in person, **When** the question is shown, **Then** phones show the question with no answer box, teams write or say their answers in the room, and the host moves to the reveal when ready.
1. **Given** answers are in person, **When** the host reveals a team, **Then** the host hears or reads that team's answer, marks it right or wrong, and the wager and new score are shown.
1. **Given** answers are closed, **When** the host reveals, **Then** teams are revealed one at a time from the lowest score upward: the answer, the host's ruling, then the wager and new score.
1. **Given** a team is marked right, **When** its wager is revealed, **Then** it gains the wager; marked wrong, it loses the wager.
1. **Given** a team has fewer points than the minimum stake, **When** it wagers, **Then** it may stake up to the minimum; if wrong it loses the wager but never drops below zero. With a minimum of 0, a team with no points may answer but cannot wager.
1. **Given** a team has no phone, **When** wagers and answers are collected, **Then** the host can enter them for that team.
1. **Given** a team entered no wager or no answer before the host closed that step, **When** it is revealed, **Then** the wager counts as zero and a missing answer counts as wrong.
1. **Given** a team has entered a wager or an answer, **When** any member taps "Lock in", **Then** it is frozen on every teammate's phone and the shared screen shows that team as ready.
1. **Given** a team is locked in and the host has not closed the step, **When** any member taps "Unlock", **Then** the team can change it again and is no longer shown as ready.
1. **Given** every team that can take part has locked in, **When** the host looks at their screen, **Then** they are told everyone is ready; the step still closes only when the host closes it.
1. **Given** the host closes a step, **When** a team had not locked in, **Then** whatever it had entered is used.

### Edge Cases

- The host finishes before the final question: allowed after confirmation; the final question stays unused.
- A wager square is opened by mistake: the host can close it before showing the question and it stays hidden and unused.
- The host changes during the final question: the new host sees all wagers and answers.
- Two teammates edit the wager or answer at once: the last change to reach the server stands, and both see it. A change that arrives after a teammate locked in is refused and the sender sees the locked value.

- Two buzzes arrive almost together: the server's arrival order decides and is the same on every device.
- A team has no phones: it cannot buzz; the host is warned before the event starts and may still continue.
- The host rules on a team that did not buzz: not allowed; the host can only mark teams in the buzz order right or wrong, or select "Nobody got it".
- Every team has buzzed and been marked wrong: the question closes as "Nobody got it".
- A team at zero answers wrongly: it stays at zero.
- The host wants to skip the rest of a round: they can move to the next round after confirming; unopened questions stay unused.
- An event is duplicated or prepared ahead and some of its drawn questions have since been used elsewhere: at start those questions are redrawn, and the host is shown which changed.
- The host opens the wrong square: before buzzers are opened the host can close it again and it stays unused and available; once buzzers have opened it counts as shown.
- A player joins late while a question is open: they can buzz for their team straight away.
- A player leaves and their team has others: play continues. A team left with nobody stays on the board with its score and cannot buzz.
- The host changes mid-event: the new host sees answers; the old host stops seeing them.
- The library runs short during a swap: the swap control is unavailable for that square.
- Two people add the same question at the same moment: one is saved and the other is refused as a duplicate.
- A category is renamed in the library: boards already drawn keep the name they were drawn with.

## Requirements

### Functional Requirements

**Library**

- **FR-001**: A question MUST have a category, question text, an answer, and either a value level from 1 to 5 or a mark that it is a final question. Final-marked questions are never drawn onto a board.
- **FR-002**: The library MUST refuse a question whose text matches an existing question after ignoring case, spacing, and punctuation, regardless of category, and regardless of whether the existing question is used or archived.
- **FR-003**: A question MUST be marked used when it has been shown to the room with buzzers opened in any event, including an event that is later cancelled.
- **FR-004**: A used question MUST never be drawn again, MUST NOT be editable, and MUST NOT be returned to unused.
- **FR-005**: The library MUST show, per category, the number of unused questions at each value level, and each used question's date of play.
- **FR-006**: Categories MUST be created by typing a new name or picking an existing one when adding a question.

**Setup**

- **FR-006a**: The admin MUST be able to set the number of rounds from 1 to 5 when adding the event; the default is 1.
- **FR-007**: When starting the event the host MUST choose between three and six categories for each round; only categories with at least one unused question at every level can be chosen, and a category MUST NOT appear in more than one round of the same event.
- **FR-008**: Each round's board MUST be filled by drawing one unused question at random for each value level in each chosen category.
- **FR-009**: The host MUST be able to review the drawn boards with answers, and swap any single question for another unused question of the same category and value, before play begins.
- **FR-010**: A square's value MUST be its level (1 to 5) times 100 times the round number: 100 to 500 in round 1, up to 500 to 2,500 in round 5.
- **FR-011**: The event MUST refuse to start when the library cannot supply three categories for every round, and say how many more are needed.
- **FR-012**: When play begins, any drawn question that has since been used elsewhere MUST be replaced by a fresh draw, and the host told which squares changed.

**Play**

- **FR-013**: Only the host MUST be able to open a square, open buzzers, rule on a question, undo a ruling, continue to the board, move to the next round, and finish.
- **FR-014**: Opening a square MUST show the question to everyone with buzzers closed; the host opens buzzers as a separate step.
- **FR-015**: Any player on a team MUST be able to buzz for that team while buzzers are open. Only the first buzz from a team counts and only that player is shown; later buzzes from teammates are not shown anywhere.
- **FR-016**: Buzz order MUST be the order buzzes reached the server and MUST be identical on every device.
- **FR-016a**: The buzz button MUST act the instant it is touched, with no confirmation, and MUST show at once that the press was sent. Nothing else in the event may delay a buzz being received, ordered, or shown.
- **FR-017**: Buzzes received while buzzers are closed MUST be ignored without penalty.
- **FR-018**: The host MUST rule by marking a team in the buzz order right or wrong, or by selecting "Nobody got it". A right ruling or "Nobody got it" closes the question.
- **FR-018a**: A team marked wrong MUST lose the question's value, MUST NOT go below zero, and MUST NOT be able to buzz again on that question. Teams that have not buzzed MUST still be able to buzz. When every team has been marked wrong the question MUST close.
- **FR-019**: A team marked right MUST gain the question's value. Team scores MUST carry across rounds and be visible to everyone throughout.
- **FR-020**: The host MUST be able to undo the most recent ruling until the next square is opened; undoing MUST restore the exact score from before it.
- **FR-021**: Rounds MUST be played in order. Within a round the host MUST be able to open squares in any order; the event does not enforce whose turn it is to choose.
- **FR-022**: The host MUST be able to finish at any time, with a confirmation when squares or rounds remain, and MUST be able to move to the next round early in the same way.

**What each role sees**

- **FR-023**: The answer to a question MUST be sent only to the host until the question is ruled on, after which it is shown to everyone.
- **FR-024**: The host MUST see the board with every question and answer at all times.
- **FR-025**: Players, spectators, and the shared screen MUST see the board, the open question, buzz order with team name, the buzzing player's name, and which teams have been marked wrong, the round number, team scores, and after a ruling the answer and the winning team.
- **FR-026**: A player's phone MUST show a buzz button large enough to hit without looking, its state (closed, open, team already buzzed), and their team's place once buzzed.
- **FR-027**: The shared screen MUST use the platform's "check your phones" banner only while buzzers are open.

**Wager squares**

- **FR-032**: The admin MUST be able to set 0, 1, or 2 wager squares per round. Before play the host MUST be able to choose which squares they are or place them at random; unplaced ones are placed at random when play begins.
- **FR-033**: Which squares are wager squares MUST be known only to the host until each is opened.
- **FR-034**: A wager square MUST be played without buzzers: the host selects one team and enters its wager, of at least 100 and at most the larger of the team's score and the highest value on that round's board, before the question is shown.
- **FR-035**: The team MUST gain the wager if marked right and lose it, to no lower than zero, if marked wrong. No other team's score changes.

**Final question**

- **FR-036**: The admin MUST be able to turn the final question on or off. When on, the host MUST choose it before play, either by picking any unused question not on a board or by a random draw from unused questions marked as final questions; the event MUST refuse to start without one.
- **FR-037**: The final question MUST run after the last round in host-controlled steps: host sets the minimum stake and the answer method; category shown and wagers collected; question shown and answers collected; reveal team by team from lowest score upward; done.
- **FR-037a**: Before the category is shown the host MUST be able to set a minimum stake from 0 to 5,000 in steps of 100 (default 0), and choose separately whether wagers are entered on phones or in person and whether answers are given on phones or in person (both default to phones). None of these can change once the category is shown.
- **FR-037b**: When wagers are in person, phones MUST NOT ask for a wager, and the host MUST enter each team's wager at its reveal, within the same limits. When both are in person the final question needs no phones.
- **FR-038**: When wagers are on phones each team MUST be able to set one wager between zero and the larger of its score and the minimum stake, from any member's phone. When answers are on phones each team MUST be able to type one answer from any member's phone. The host MUST be able to enter a wager or answer for any team.
- **FR-039**: A team's wager and answer MUST be visible only to that team and the host until revealed. The shared screen MUST show only which teams have entered something and which have locked in.
- **FR-039a**: Any member MUST be able to lock in their team's wager, and separately its answer, which stops changes on every teammate's phone; any member MUST be able to unlock it until the host closes that step. An empty answer cannot be locked in. The host MUST be told when every participating team has locked in, and closing a step MUST use each team's current entry whether or not it locked in.
- **FR-040**: At reveal the host MUST mark each team right or wrong; the team gains its wager or loses it, to no lower than zero. A missing wager is zero. When answers are on phones a missing answer is wrong; when in person the host judges what the team presents.
- **FR-041**: The final question MUST be marked used once it has been shown to the room.

**Results**

- **FR-028**: At finish every player on a team, including late joiners and those who left, MUST receive that team's total.
- **FR-029**: Points possible for every player MUST be the total face value of all squares opened during the event, or the highest team total if that is larger.
- **FR-030**: The event's team results MUST be the team totals.
- **FR-031**: The event MUST report every question opened with buzzers as used.

## Success Criteria

- **SC-001**: In a test of 200 near-simultaneous buzzes from 30 devices, every device shows the same order, and it matches the server's arrival order.
- **SC-002**: On the home network a buzz appears on the shared screen within a quarter of a second of the touch for 95% of buzzes, and the pressing phone shows the press was sent within a tenth of a second.
- **SC-003**: Across any number of events, no question is shown to the room twice.
- **SC-004**: In inspection of every non-host device during play, no unanswered question's answer is ever present.
- **SC-005**: A host can go from tapping Start to an open board in under two minutes with a prepared library.
- **SC-006**: A new helper can add 20 questions to the library in under 15 minutes without instruction.

## Assumptions

- The team that chose a wager square is the one that plays it; the host selects that team because the event does not track whose turn it is.
- Wagers on wager squares are called out and entered by the host. In-person final wagers are written down by each team before the question is shown and handed over or held up at the reveal; the room polices that, not the app.

- Answers are spoken aloud; the host judges them. The team first in the buzz order normally answers first, and the host moves down the order by ear.
- The room decides who picks the next square; a common house rule is the team that last scored.
- "Wrong" is the host's call; a team that buzzes and says nothing is marked wrong.
- Questions are text only in this version.
