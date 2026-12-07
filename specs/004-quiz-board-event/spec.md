# Feature Specification: Quiz Board Event

**Feature Branch**: `004-quiz-board-event`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "A category-and-value quiz board event with buzzers. Categories are selected when setting up the event. Questions are never reused and cannot be duplicates. Everyone can buzz for their team and only the first to buzz from a team is shown. The screen shows buzz order. The host rules on answers; wrong answers lose points down to zero. One to five rounds, each worth more than the last. Hidden wager squares and a final question, chosen by the host or at random. Questions can carry images, sounds, and videos. Buzzing as close to real time as possible."

## Scope

This is the first event type for the [modular tournament platform](../003-modular-tournament-system/spec.md) and is deployed together with it. It follows the [event plugin contract](../003-modular-tournament-system/contracts/event-plugin.md).

It is an original quiz format: boards of categories and point values, teams buzzing on their phones, and a host who reads questions aloud and rules on answers. In the app it is called **Quiz Board**. It uses no name, wording, artwork, sounds, music, or questions from any television quiz show, in its screens, its type key, its default titles, or any supplied content.

Not included in this version: a clock that rules on answers, typed answers on ordinary squares, and supplied question packs.

## Declarations

| Declaration                            | Value                                                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Name and key                           | Quiz Board, `quiz-board`                                                                            |
| Kind                                   | Team                                                                                                |
| Teams                                  | 2 to 8                                                                                              |
| Players                                | 2 or more; no upper limit beyond the platform's                                                     |
| Host may play                          | No. The host sees every answer.                                                                     |
| Phones needed by every player          | No. A team needs at least one phone to buzz, and the host can add a team to the buzz order by hand. |
| Late join                              | On by default                                                                                       |
| Ties                                   | Uses the platform tie-breaker for ties among the scoring places                                     |
| Options (admin, when adding the event) | Tournament points for first, second, and third place (default 150, 100, 50)                         |
| Setup (host, before Start)             | Rounds, categories, wager squares, final question and its settings                                  |
| Library                                | Questions grouped by category, with optional media                                                  |
| Timers                                 | None that rule. One optional host-started countdown in the final question.                          |

## User Scenarios & Testing

### User Story 1 - Play a board with buzzers (Priority: P1)

The host previews a question privately, shows it to the room, reads it aloud, and opens buzzers. Anyone can buzz for their team. The shared screen shows the order teams buzzed in and whose turn it is to answer. The host marks answers right or wrong; right gains the question's value, wrong loses it.

**Why this priority**: This is the event. Everything else supports it.

**Independent Test**: With three teams and a prepared board, show a question, buzz from phones on different teams, confirm the order shown matches the order pressed, mark the first team wrong and the second right, and see both scores change by the question's value.

**Acceptance Scenarios**:

1. **Given** a board is showing, **When** the host taps a square, **Then** only the host sees the question and answer, with "Show to room" and "Close".
2. **Given** the host is previewing a square, **When** they tap "Close", **Then** nothing was shown to anyone, and the square remains unplayed and its question unused.
3. **Given** the host taps "Show to room", **When** the question appears, **Then** the shared screen and every phone show it, the answer stays with the host, and buzzers are closed.
4. **Given** a question is showing with buzzers closed, **When** a player presses buzz, **Then** the press is not counted, the phone shows "Too early", and that phone's button is dead for half a second.
5. **Given** the host opens buzzers, **When** players on different teams buzz, **Then** every screen shows the teams in the order their first buzz reached the server, each with the name of the player who buzzed.
6. **Given** a team has already buzzed, **When** another member buzzes, **Then** nothing changes anywhere except that member's phone, which shows who buzzed for the team and their place.
7. **Given** teams have buzzed, **When** anyone looks at the shared screen, **Then** the team whose turn it is to answer is shown large and the rest of the order small, and that team's phones say it is their answer.
8. **Given** a team is answering, **When** the host marks it right, **Then** the team gains the question's value, the answer is shown to everyone, and the square is done.
9. **Given** a team is answering, **When** the host marks it wrong, **Then** the team loses the question's value but never drops below zero, it cannot buzz again on this question, and the next team in the order becomes the answering team.
10. **Given** every team in the order has been marked wrong and others have not buzzed, **When** the room looks at the screens, **Then** they say the question is still open and buzzers are still live.
11. **Given** a question is open, **When** the host selects "Nobody got it", **Then** no further points change, the answer is shown to everyone, and the square is done.
12. **Given** a ruling has closed the question, **When** the host taps "Continue", **Then** every screen returns to the board.
13. **Given** a team cannot buzz because its phones have failed, **When** the host adds that team to the buzz order, **Then** it joins at the end of the order.
14. **Given** every square in a round is done, **When** the host continues, **Then** a round-change screen shows standings and the next round's categories and values, and the next board appears when the host continues again.

---

### User Story 2 - Build the game before starting (Priority: P1)

On the event's setup screen, before tapping Start, the host chooses the number of rounds and the categories for each, and each board is filled automatically with questions that have never been played. This can be done on the night or days ahead.

**Why this priority**: Without boards there is nothing to play.

**Independent Test**: With a library holding several categories, open setup, choose two rounds, tap "Fill for me", change one category, and verify two boards appear with one unused question at each level in each category and a time estimate.

**Acceptance Scenarios**:

1. **Given** the host opens setup, **When** they choose rounds and categories, **Then** each category shows how many unused questions it has at each level, categories that cannot fill a column cannot be chosen, and no category can be chosen for two rounds.
2. **Given** the host is choosing, **When** rounds or categories change, **Then** an estimate of the game's length is shown.
3. **Given** the host taps "Fill for me", **When** it completes, **Then** playable categories for every round, wager squares, and a final question are chosen at random, and the host can change any of them.
4. **Given** categories are chosen, **When** the boards are drawn, **Then** one unused question is drawn at random for each level in each category.
5. **Given** drawn boards, **When** the host chooses to review them, **Then** they see every question and answer and can swap any one for another unused question of the same category and level.
6. **Given** a game of three rounds, **When** the boards are shown, **Then** round 1 squares are worth 100 to 500, round 2 squares 200 to 1,000, and round 3 squares 300 to 1,500.
7. **Given** the library cannot supply three categories for every round, **When** the host tries to complete setup, **Then** they are told how many more complete categories are needed and can reduce the number of rounds.
8. **Given** setup was completed earlier and some drawn questions have since been played or changed, **When** the host taps Start, **Then** those squares are redrawn or refreshed and the host is shown which changed.
9. **Given** the host taps Start, **When** teams have been formed and named, **Then** play opens on the buzzer check.

---

### User Story 3 - Build a question library with no repeats (Priority: P1)

Before the day, someone with library access enters questions by category and level, one at a time or many at once, optionally with an image, sound, or video. A question cannot be entered twice, and a question that has been shown to a room is never drawn again.

**Why this priority**: The event cannot run without questions, and repeated questions spoil it for returning guests.

**Independent Test**: Add a question, try to add it again with different capitalisation and see it refused; paste twenty lines and see duplicates flagged before saving; play a question, then set up another event and confirm it is never drawn.

**Acceptance Scenarios**:

1. **Given** the library area, **When** a question is added with a category, level, text, and answer, **Then** it is saved as unused, and the form keeps the category and moves to the next level.
2. **Given** a question without media exists, **When** another without media is added whose text matches after ignoring case, spacing, and punctuation, **Then** it is refused and the existing question is shown, even if that one is used or archived.
3. **Given** a media file is attached to a question, **When** the same file is attached to another, **Then** it is refused; two questions with the same text and different files are both accepted.
4. **Given** a question is added, **When** other questions in the same category have the same answer, **Then** they are listed as a warning and the question can still be saved.
5. **Given** many questions written elsewhere, **When** they are pasted in as one line each, **Then** a preview marks every line as new, duplicate, or invalid, and only the lines the person confirms are saved.
6. **Given** a question's text or media has reached any device other than the host's in any event, **When** any later game is set up, **Then** that question is not eligible.
7. **Given** a question was drawn onto a board but never shown, **When** the event ends, **Then** it remains unused.
8. **Given** a used question, **When** someone views it in the library, **Then** it shows when it was played, and its text, answer, level, and media cannot be changed.
9. **Given** a category name, **When** someone renames it or merges it into another, **Then** every question in it, used or not, moves to the new name.
10. **Given** the library, **When** someone views it, **Then** each category shows its unused questions per level, and categories close to playable are pointed out.
11. **Given** a tournament is deleted, **When** its record is removed, **Then** the questions it used become unused again.

---

### User Story 4 - Questions with pictures, sound, and video (Priority: P2)

A question can carry one image, sound clip, or video, and its answer can carry an image. The host decides when the room sees or hears it.

**Independent Test**: Attach a sound clip to a question and an image to its answer; in play, verify nothing plays on the host's device until tapped, the clip plays on the shared screen only, buzzers can be opened while it plays, and the image appears with the answer.

**Acceptance Scenarios**:

1. **Given** a question with media, **When** the host previews it, **Then** the media is neither shown nor played until the host taps to view or play it on their own device.
2. **Given** the host shows a question with an image, **When** it appears, **Then** the image is on the shared screen and on phones.
3. **Given** the host shows a question with sound or video, **When** it appears, **Then** nothing plays until the host taps play; it then plays on the shared screen only, and phones say to watch the screen.
4. **Given** sound or video is playing, **When** the host pauses, replays, or opens buzzers, **Then** each happens independently of the others.
5. **Given** the host has switched on "Play on my device", **When** the host plays sound or video, **Then** it plays on the host's device.
6. **Given** an answer has an image, **When** the answer is shown to the room, **Then** the image is shown with it.
7. **Given** a question has media, **When** any non-host device is inspected before the host shows it, **Then** the file and anything naming it are absent.

---

### User Story 5 - Follow along on the shared screen and phones (Priority: P2)

The shared screen carries the game: board, question, buzz order, scores, whose pick it is. Phones show the buzz button and the player's team. Sounds from the shared screen mark the first buzz and each ruling.

**Independent Test**: With the display open, play one question and verify board, picking team, question, buzz order, answering team, answer reveal, sounds, and scores each appear at the right moment, and the answer never appears early.

**Acceptance Scenarios**:

1. **Given** no question is open, **When** anyone looks at the shared screen, **Then** they see the round, the board with category names, values, and done squares, every team's score, and which team picks next.
2. **Given** a square is ruled on, **When** play returns to the board, **Then** the picking team is the team that last scored, unchanged after "Nobody got it"; the host can move it to any team and can open any square regardless.
3. **Given** buzzers are open, **When** the first team buzzes, **Then** the shared screen flashes and plays a tone, and the host's screen shows that team prominently.
4. **Given** a player buzzes, **When** their finger touches the button, **Then** the whole phone screen changes at once, then shows their team's place, and vibrates where the phone allows.
5. **Given** a question is open and not ruled on, **When** any non-host device is inspected, **Then** the answer is not present on it.
6. **Given** a ruling is made, **When** the screens update, **Then** a right or wrong tone plays and the score change is shown.
7. **Given** the host mutes sound, **When** later events occur, **Then** the shared screen stays silent.
8. **Given** a phone was asleep, **When** it wakes, **Then** it shows the current state of the game within a second.
9. **Given** a buzz could not be sent, **When** retries fail, **Then** the phone says the buzz was not sent.

---

### User Story 6 - Wager squares (Priority: P2)

Hidden on each round's board are squares where, instead of buzzing, one team stakes points on a single answer. The host chooses which squares these are, or has them placed at random.

**Independent Test**: Set one wager square, show it, confirm the team, enter a wager, mark the answer wrong, and verify that team alone loses the wager and nobody could buzz.

**Acceptance Scenarios**:

1. **Given** the host is in setup, **When** they set wager squares, **Then** they choose 0, 1, or 2 per round and tap squares to place them or have them placed at random.
2. **Given** a board in play, **When** anyone but the host looks at it, **Then** nothing shows which squares are wager squares.
3. **Given** the host previews a wager square and taps "Show to room", **When** it appears, **Then** everyone sees it is a wager square and its category, the question stays hidden, buzzers stay closed, and other teams' phones say who is wagering.
4. **Given** a wager square is showing, **When** the host confirms the team, **Then** the picking team is pre-selected and can be changed, and the screens show the team, its score, and its allowed range.
5. **Given** the team calls its wager, **When** the host enters it, **Then** it must be a multiple of 100, at least 100, and no more than the larger of the team's score and the highest value on that round's board; quick buttons offer the minimum, half, and maximum.
6. **Given** a wager is entered, **When** the host shows the question and marks the team right, **Then** the team gains the wager; marked wrong, it loses the wager, never dropping below zero.

---

### User Story 7 - Final question (Priority: P2)

After the last round every team stakes points on one last question. The host chooses the question beforehand or has one picked at random, and chooses whether wagers and answers are entered on phones or handled in person.

**Independent Test**: With three teams, run the final question on phones with different wagers and answers, lock in, reveal one team at a time, and verify each score changes by that team's wager, within the zero floor.

**Acceptance Scenarios**:

1. **Given** the host is in setup and the final question is on, **When** they choose it, **Then** they can pick any unused question not on a board or have one drawn at random from questions marked as final questions, and they see pre-filled settings for the guaranteed stake and for wagers and answers on phones or in person.
2. **Given** the last round is over, **When** the host starts the final question, **Then** the settings are shown again and can be changed; once the host shows the category they are fixed.
3. **Given** the guaranteed stake has not been changed, **When** it is shown, **Then** it equals the highest value on the last round's board.
4. **Given** wagers are on phones, **When** wagering is open, **Then** any member can set the team's wager, teammates see it and who last changed it, it must be a multiple of 100 between zero and the larger of the team's score and the guaranteed stake, and no other team or the shared screen can see it.
5. **Given** wagers are in person, **When** the category is shown, **Then** phones show no wager box, the shared screen tells teams to write their stake down and keep it hidden, and the host enters each team's wager at its reveal within the same limits.
6. **Given** answers are on phones, **When** the question is shown, **Then** each team can type and change one shared answer of up to 80 characters.
7. **Given** answers are in person, **When** the question is shown, **Then** phones show the question with no answer box and the shared screen tells teams to write their answer down.
8. **Given** a team has entered a wager or an answer on a phone, **When** any member taps "Lock in", **Then** it is frozen for the whole team and the shared screen shows the team as ready; any member can unlock it until the step closes.
9. **Given** a phone step is open, **When** the shared screen is viewed, **Then** it shows which teams have locked in and names the teams still to respond.
10. **Given** a phone step is open, **When** the host taps "Last 20 seconds", **Then** a countdown appears on every screen and the step closes when it ends; the host can also close the step at any moment.
11. **Given** the host closes a step, **When** a team had not locked in, **Then** whatever it had entered is used; a missing wager is zero and a missing typed answer is wrong.
12. **Given** answers are closed, **When** the host reveals, **Then** teams are revealed one at a time from the lowest score upward, each by the same "Next" button: the answer, the host's ruling, then the wager and new score.
13. **Given** a team is marked right, **When** its wager is revealed, **Then** it gains the wager; marked wrong, it loses the wager, never dropping below zero.
14. **Given** a team has no working phone, **When** wagers and answers are on phones, **Then** the host can enter them for that team.
15. **Given** a player joins late during the final question, **When** they open the event, **Then** they see and can edit their team's entry like any member.

---

### User Story 8 - Finish, break ties, and score (Priority: P2)

When the game ends, the teams in first, second, and third place earn tournament points for every member. A tie for a scoring place goes to a tie-breaker unless the host lets it stand.

**Independent Test**: Finish a game with four teams where two are level for second place; choose "Host decides", pick an order, and verify members receive 150, 100, 50, and 0 tournament points.

**Acceptance Scenarios**:

1. **Given** the final question is done, or the host finishes early and confirms, **When** the event finishes, **Then** a winner screen and a short recap are shown, followed by one tap back to the tournament.
2. **Given** no ties among the scoring places, **When** results are recorded, **Then** every member of the first-place team receives the first-place points, and likewise for second and third; all other players receive zero; points possible is the first-place points for everyone.
3. **Given** two or more teams are level for first, second, or third, **When** the host finishes, **Then** the platform's tie-breaker step runs for those teams before points are recorded.
4. **Given** the host lets a tie stand, **When** results are recorded, **Then** the tied teams each receive that place's points and the following place or places are skipped.
5. **Given** teams are level below third place, **When** the host finishes, **Then** no tie-breaker is offered.
6. **Given** every team finishes on zero, **When** results are recorded, **Then** nobody receives tournament points.
7. **Given** a player joined late or left early, **When** results are recorded, **Then** they receive the same as the rest of their team.
8. **Given** the host finishes during a question or during the final question, **When** they confirm, **Then** scores stand as they are, wagers not yet revealed are void, and questions never shown stay unused.
9. **Given** the event is cancelled, **When** it closes, **Then** no tournament points are awarded and questions that were shown are still marked used.

---

### User Story 9 - Correct mistakes during play (Priority: P2)

The host can step back through rulings on the current question and can adjust any team's score at any time, so a slip or an upheld protest never needs the game rewound.

**Independent Test**: Mark a team wrong, then right on the next team, undo twice, and verify scores return exactly; then adjust a team by +300 and see it on the shared screen.

**Acceptance Scenarios**:

1. **Given** rulings have been made on the current question, **When** the host taps "Undo", **Then** the most recent one is reversed with scores restored exactly, including points lost to the zero floor; tapping again reverses the one before.
2. **Given** the answer has been shown to the room, **When** a ruling is undone, **Then** buzzers do not reopen; the host re-rules among the teams already in the order or selects "Nobody got it".
3. **Given** the next square has been shown to the room, **When** the host looks for undo, **Then** rulings on earlier squares can no longer be undone.
4. **Given** a team's final-question ruling was made, **When** the host has not yet moved to the next team, **Then** it can be undone.
5. **Given** any moment before the event finishes, **When** the host adjusts a team's score up or down, **Then** the score changes by that amount, never below zero, and the shared screen shows the adjustment.
6. **Given** a round was left early by mistake, **When** the host goes back, **Then** the earlier round's unplayed squares can be played.

### Edge Cases

- Two buzzes arrive almost together: the server's arrival order decides and is the same on every device.
- A team buzzed by accident and is never ruled on: it neither gains nor loses.
- The host wants to rule on a team that is not the answering team: they can select any team in the order.
- Every team able to buzz has been marked wrong: the question closes as "Nobody got it". Teams with no members present do not hold it open.
- A team at zero answers wrongly: it stays at zero.
- A player leaves and their team has others: play continues, and a player marked away still sees their team's final-question entry. A team left with nobody keeps its score and cannot buzz.
- The host changes mid-event: the new host sees answers, wagers, and typed answers; the old host stops seeing them.
- The host skips the rest of a round: allowed after confirmation; unplayed questions stay unused.
- The host finishes before the final question: allowed after confirmation; the final question stays unused.
- Two teammates edit a final wager or answer at once: the last change to reach the server stands and both see it; a change arriving after a lock-in is refused.
- The reveal order has level scores: teams are taken in their fixed team order.
- The library runs short during a swap: the swap control is unavailable for that square.
- Two people add the same question at the same moment: one is saved and the other refused.
- A media file fails to load on the shared screen: the host is told, the question text still shows, and the host can retry or move on.
- The shared screen has not been tapped to allow sound: it shows a prompt until it is.

## Requirements

### Functional Requirements

**Library**

- **FR-001**: A question MUST have a category (up to 24 characters), question text (up to 200), an answer (up to 80), and either a difficulty from 1 to 5 or a mark that it is a final question. Final-marked questions are never drawn onto a board. The library MUST show a guide beside the difficulty: 1, most of the room knows it; 2, many will; 3, about half; 4, a few; 5, perhaps one person. Difficulty decides the row a question is drawn for; this document calls that row its level.
- **FR-002**: A question MAY carry one image, sound clip, or video, and its answer MAY carry one image. Files MUST be uploaded into the library, in formats common browsers play, within the platform's size limits.
- **FR-003**: The library MUST refuse a question without media whose text matches an existing question without media after ignoring case, spacing, and punctuation, in any category, used or archived. It MUST refuse a media file already attached to another question. Identical text with different media is allowed.
- **FR-004**: When a question is added, the library MUST list existing questions in the same category with the same answer as a warning that does not block saving.
- **FR-005**: A question MUST be marked used once its text or media has been sent to any device other than the host's in any event, including an event later cancelled. Wager-square questions and the final question follow the same rule.
- **FR-006**: A used question MUST never be drawn again, and its text, answer, level, and media MUST NOT be editable. It becomes unused again only if every tournament that used it is deleted.
- **FR-007**: Category names MUST match ignoring case and spacing, and existing names MUST be offered when typing. A category MUST be able to be renamed or merged into another, moving all its questions, used or not.
- **FR-008**: The library MUST show, per category, unused questions at each level, point out categories close to playable, and show each used question's date of play. Archived questions MUST never be drawn.
- **FR-009**: The library MUST accept many questions pasted as one line each (category, level or "final", question, answer), show each line as new, duplicate, or invalid before saving, and save only what is confirmed. Media is attached afterwards.
- **FR-010**: The single-question form MUST keep the category and advance the level after each save.

**Setup**

- **FR-011**: The host MUST complete setup on the event's setup screen before Start: rounds from 1 to 5 (default 1); for each round, three to six categories (four suggested); wager squares; and the final question with its settings.
- **FR-012**: Only categories with an unused question at every level MUST be selectable, and a category MUST NOT appear in more than one round of the same event.
- **FR-013**: Each round's board MUST be filled by drawing one unused question at random for each level in each chosen category. Reviewing the boards MUST be optional; in review the host MUST be able to swap any question for another unused one of the same category and level.
- **FR-014**: A square's value MUST be its level times 100 times the round number.
- **FR-015**: Setup MUST show an estimate of the game's length that follows the rounds and categories chosen.
- **FR-016**: "Fill for me" MUST choose random playable categories for every round, random wager squares, and a random final question, all changeable afterwards.
- **FR-017**: Setup MUST be incomplete, with a reason, when the library cannot supply three categories for every round or when the final question is on and none is chosen.
- **FR-018**: At Start, any drawn question that has since been used MUST be replaced by a fresh draw and any that has been edited refreshed, and the host MUST be shown which squares changed; if a replacement is impossible, Start MUST be refused with the reason.

**Play**

- **FR-019**: Host actions MUST be: preview a square, close a preview, show to room, play or pause media, open buzzers, add a team to the buzz order, mark right, mark wrong, nobody got it, undo, continue, set the picking team, adjust a team's score, enter a wager-square team and stake, next round, previous round, run each final-question step, mute sound, and finish. Player actions MUST be: buzz; and in the final question set wager, set answer, lock in, and unlock.
- **FR-020**: Play MUST open on a buzzer check showing three lines of rules, on which each team can buzz once to confirm its phones work; the host MUST be able to start round 1 at any time.
- **FR-021**: Tapping a square MUST show its question and answer to the host only. Nothing MUST reach any other device until the host taps "Show to room". Media MUST NOT show or play on the host's device until the host asks.
- **FR-022**: Showing a question MUST leave buzzers closed; the host opens them as a separate step, which MUST be possible while media plays.
- **FR-023**: Any player on a team MUST be able to buzz for that team while buzzers are open. Only the first buzz from a team counts and only that player is shown.
- **FR-024**: Buzz order MUST be the order buzzes reached the server and MUST be identical on every device.
- **FR-025**: The buzz button MUST act the instant it is touched, with no confirmation, and MUST show at once that the press was sent. A buzz that fails to send MUST be retried and, failing that, reported on the phone.
- **FR-026**: A press while buzzers are closed MUST NOT be sent or counted and MUST disable that phone's button for half a second.
- **FR-027**: One team at a time MUST be the answering team: the first in the order, then the next after each wrong ruling. The host's right and wrong controls MUST apply to it by default and MUST allow any other team in the order to be chosen.
- **FR-028**: A team marked right MUST gain the square's value. A team marked wrong MUST lose it, MUST NOT go below zero, and MUST NOT buzz again on that question. Teams that have not buzzed MUST still be able to. A right ruling, "Nobody got it", or every team able to buzz having been marked wrong MUST close the question and show the answer to everyone.
- **FR-029**: The host MUST be able to add any team that has not buzzed to the end of the buzz order.
- **FR-030**: After a question closes, screens MUST stay on the answer until the host taps "Continue".
- **FR-031**: The picking team MUST be shown on the board: a random team at the start of round 1, the lowest-scoring team at the start of later rounds, then the team that last scored. The host MUST be able to change it. It MUST NOT restrict which square the host opens.
- **FR-032**: Rounds MUST be played in order with team scores carried over. Between rounds a round-change screen MUST show standings from lowest to highest and the next round's categories and values until the host continues. The host MUST be able to move to the next round early after confirming, and to return to an earlier round with unplayed squares.
- **FR-033**: The host MUST be able to finish at any time, with confirmation when squares, rounds, or the final question remain.

**Corrections**

- **FR-034**: The host MUST be able to undo rulings on the current question one at a time, most recent first, restoring exact scores, until the next square is shown to the room. Once the answer has been shown, undo MUST NOT reopen buzzers.
- **FR-035**: The host MUST be able to undo a final-question ruling until the next team's reveal begins.
- **FR-036**: The host MUST be able to adjust any team's score by a positive or negative multiple of 100 at any time before finish, never below zero, and the adjustment MUST be shown on the shared screen.

**Wager squares**

- **FR-037**: The host MUST be able to set 0, 1, or 2 wager squares per round (default 1) and place them by choice or at random; unplaced ones MUST be placed at random at Start.
- **FR-038**: Which squares are wager squares MUST be known only to the host until each is shown to the room.
- **FR-039**: A wager square MUST be played without buzzers in this order: category; team, score, and allowed range; stake; question; result. The picking team MUST be pre-selected and changeable.
- **FR-040**: The stake MUST be a multiple of 100, at least 100, and at most the larger of the team's score and the highest value on that round's board. The team gains it if right and loses it, to no lower than zero, if wrong. No other team's score changes.

**Final question**

- **FR-041**: The final question MUST be on by default and able to be turned off in setup. When on, the host MUST choose it in setup, by picking any unused question not on a board or by a random draw from unused final-marked questions.
- **FR-042**: Three settings MUST be pre-filled in setup and offered again when the final question starts, fixed once the category is shown: the guaranteed stake, from 0 to 5,000 in steps of 100, defaulting to the highest value on the last round's board; wagers on phones or in person; answers on phones or in person. Both default to phones.
- **FR-043**: The steps MUST be: settings; category shown and wagers collected; question shown and answers collected; reveal team by team from lowest score upward; done. Each step advances only by the host.
- **FR-044**: A team's wager MUST be a multiple of 100 between zero and the larger of its score and the guaranteed stake.
- **FR-045**: On phones, any member MUST be able to set the team's wager and its one typed answer, and teammates MUST see the current entry and who last changed it. The host MUST be able to enter either for any team.
- **FR-046**: Any member MUST be able to lock in the team's wager, and separately its answer, stopping changes for the whole team, and to unlock it until the step closes. An empty answer cannot be locked in. Closing a step MUST use each team's current entry.
- **FR-047**: A team's wager and typed answer MUST be visible only to that team and the host until revealed.
- **FR-048**: The host MUST be told when every participating team has locked in, MUST be able to close a step at any moment, and MUST be able to start a twenty-second countdown, shown on every screen, that closes the step when it ends.
- **FR-049**: When wagers are in person, phones MUST NOT ask for one and the host MUST enter each team's wager at its reveal. When answers are in person, phones MUST show the question without an answer box. The shared screen MUST tell teams what to do, and setup MUST remind the host that pens and paper are needed.
- **FR-050**: At reveal the host MUST step through each team with one control: answer, ruling, then wager and new score. The team gains its wager if right and loses it, to no lower than zero, if wrong. A missing wager is zero; a missing typed answer is wrong.

**What each role sees**

- **FR-051**: The answer to a question, and an answer's image, MUST be sent only to the host until the question closes.
- **FR-052**: The host MUST see every board with questions, answers, and wager squares at all times, and during an open question a single screen without scrolling: question, answer, the answering team with the score change either ruling would cause, and one primary control in a fixed place.
- **FR-053**: Players, spectators, and the shared screen MUST see: the round; the board; the picking team; the open question and its image; the buzz order with team name, buzzing player, answering team, and teams marked wrong; team scores throughout; and after a question closes the answer and what changed.
- **FR-054**: A player's phone MUST show a buzz button large enough to hit without looking, in three states distinct by word as well as colour (closed, buzz, in), and after a buzz the team's place and who buzzed.
- **FR-055**: Sound and video MUST play on the shared screen only, controlled by the host, or on the host's own device when the host switches on "Play on my device". Phones MUST show the question text and that the media is on the screen.
- **FR-056**: While buzzers are open the shared screen MUST show that on the question itself, without listing names. The platform's "check your phones" banner MUST be used for final-question phone steps, naming teams not yet locked in.
- **FR-057**: The shared screen MUST play short original tones for the first buzz, a right ruling, and a wrong ruling, and flash on the first buzz. The host MUST be able to mute them.
- **FR-058**: A phone MUST refresh the game's state when it wakes and at least once a second while a question is open.
- **FR-059**: The host's screen MUST warn when a team has no working phone.
- **FR-060**: Done squares, wrong teams, and button states MUST be distinguishable without relying on colour alone.

**Results**

- **FR-061**: The admin MUST be able to set tournament points for first, second, and third place when adding the event; defaults are 150, 100, and 50.
- **FR-062**: At finish, teams MUST be ranked by score. Every player on a team, including late joiners and those who left, MUST receive the tournament points of the team's place; places below third receive zero. A team that finishes on zero MUST receive zero whatever its place.
- **FR-063**: Points possible for every player MUST be the first-place points.
- **FR-064**: Teams level for first, second, or third place MUST be passed to the platform's tie-breaker before points are recorded. If the tie stands, the tied teams MUST each receive that place's points and the following places MUST be skipped accordingly. While a tie is unsettled the host MUST be able to go back to the game.
- **FR-065**: The event's own team results MUST be the teams' game scores.
- **FR-066**: Once the event is finished and any tie is settled, every screen MUST show the winner, then a recap (fastest buzzer, most steals, biggest stake won), before returning to the tournament.

## Platform Capabilities This Event Relies On

All are specified in the platform's documents; listed here so the dependency is explicit.

- Setup re-validated against the library at Start (platform FR-037d).
- Used items recorded at finish and at cancel, and freed when a tournament is deleted (platform FR-035).
- An event type refusing or locking library items by its own rules (platform FR-037a); bulk import (FR-037b); file attachments released to a device only when the event shows them (FR-037c).
- Public event information carried on the live update (platform FR-029a).
- Tie-breakers (platform FR-029b to FR-029e).
- The shared screen allowing sound after one tap (platform FR-075a).

## Success Criteria

- **SC-001**: In a test of 200 near-simultaneous buzzes from 30 devices, every device shows the same order, and it matches the server's arrival order.
- **SC-002**: On the home network the pressing phone shows its press was sent within a tenth of a second and its place within a quarter of a second for 95% of buzzes; the shared screen shows a buzz within half a second for 95% and within one second for all.
- **SC-003**: Across any number of events, and absent a deleted tournament, no question is shown to a room twice.
- **SC-004**: In inspection of every non-host device during play, no open question's answer, unshown media, hidden wager square, or another team's final wager or answer is ever present.
- **SC-005**: With a prepared library, a host completes setup for a one-round game in under one minute using "Fill for me".
- **SC-006**: A helper can add 20 questions one at a time in under 15 minutes, or 100 by pasting in under 5, without instruction.
- **SC-007**: A host can run an ordinary question, from preview to back on the board, in five taps or fewer and without scrolling.
- **SC-008**: A one-round, four-category game with a final question completes in under 45 minutes in a trial with real players.

## Assumptions

- Answers on ordinary squares and wager squares are spoken aloud and the host judges them. "Wrong" is the host's call; a team that buzzes and says nothing may be marked wrong or left unruled.
- The picking team is a guide for the room; house rules decide what happens when the room disagrees.
- Wager-square stakes are called out and entered by the host.
- In-person final wagers and answers are written on paper; the room polices that they are not changed afterwards.
- The length estimate assumes about one minute per square, three minutes per round change, and eight minutes for the final question, and is refined after real games.
- The host receives no tournament points for hosting.
- Sound tones are original to this app.
