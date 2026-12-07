# Specification Quality Checklist: Timed Challenge Event

**Purpose**: Validate specification completeness before planning

**Created**: 2026-12-07

**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details
- [x] Focused on user value
- [x] All mandatory sections completed

## Requirement Completeness

- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Acceptance scenarios and edge cases are defined
- [x] Scope is bounded; dependencies and assumptions identified
- [x] Everything the event plugin contract asks an event spec to state is stated
- [ ] Open decisions confirmed by the owner (see "Decisions needing the owner")

## Notes

- First draft, written on 2026-12-07 from the existing challenge game (its screens, rules, tests, and specs 001 and 002) and the platform documents in spec 003. It has not yet been reviewed with the owner.
- The spec keeps today's rules wherever the platform allows. The differences are listed in the spec under "What changes from today", and everything that does not exist today is marked "New".
- Platform capabilities this event relies on are listed in the spec and specified in spec 003. No new platform capability is required; one optional refinement is described there.
- Where the existing game gave no evidence for a choice, the option closest to today's behaviour was written into the spec and is recorded below for the owner to confirm or change.
- Where the plugin contract's list is covered: ties, kind, limits, host play, phones, and late join in Declarations and FR-045; options, setup, and library in FR-001 to FR-014; actions in FR-015; what each role sees in FR-035 to FR-042; timers in FR-025 to FR-031; points, points possible, late joiners, and leavers in FR-043 to FR-046; the four screens in FR-037 to FR-040. Team points do not apply to an individual event.

## Decisions needing the owner

1. **How many points is a challenge worth, and who decides?** Today nobody decides in the app: someone taps +100 or −100 by hand.
   - A. Every completed challenge is worth the same amount, set by the admin when adding the event (default 100).
   - B. The host types the points each time they rule.
   - C. Each challenge carries its own value in the library.
   - **Written into the spec: A.** It matches the 100-point step of today's buttons and needs one tap.

2. **What is "points possible" for a player?** This feeds the all-time share in the Hall of Fame.
   - A. The challenge points times the number of that player's challenges that were ruled on (completed or not).
   - B. No fixed maximum; the platform uses the highest score in the event.
   - C. The same for everyone: the most challenges any one player was given.
   - **Written into the spec: A.** A player given fewer challenges is not marked down for it.

3. **May the same challenge come up again on a later night?** Today it may: only the current night is remembered.
   - A. Yes, as today; the host can turn on "Leave out challenges played on earlier nights" for an event.
   - B. Challenges never played before are drawn first, then the rest.
   - C. Never repeated, like quiz board questions.
   - **Written into the spec: A**, with the switch off by default.

4. **May the host also play?** Today the host device simply runs the board, and nothing stops the host being one of the named players.
   - A. Yes. The host rules on their own challenges.
   - B. No. Whoever hosts sits the event out.
   - **Written into the spec: A.** Nothing is hidden during play, including which challenges are left.

5. **What happens when the timer runs out?** Today the screens say "Time is up!" and nothing else happens.
   - A. Signal only; the host still rules, and may restart the clock.
   - B. The challenge is marked Not completed automatically.
   - C. An option per event to choose between A and B.
   - **Written into the spec: A.**

6. **Should several players be on the clock at once?** Today each player has their own challenge and timer, and any number can run together.
   - A. Keep it: one challenge per player, many at once.
   - B. One challenge at a time for the whole room, which would suit the shared screen better.
   - **Written into the spec: A.** The shared screen shows up to six at once and rotates beyond that.

7. **What happens to a skipped challenge?** Skip is new. Today every drawn challenge is used up for the night.
   - A. It is used up for the night and recorded as played, like any drawn challenge.
   - B. It goes back into the deck and may be drawn again.
   - C. It is set aside for this event but not recorded as played.
   - **Written into the spec: A.**

8. **Do players do anything on their phones?** Today they cannot; only the host has controls.
   - A. No. Phones show the player's challenge and countdown only.
   - B. A player can tap "Done" to stop their own clock, and the host then rules.
   - C. A player can start their own timer.
   - **Written into the spec: A.** It also means a player without a phone loses nothing.

9. **How is the deck chosen?** Today it is always the whole list.
   - A. The whole library by default, with nothing for the host to do; the host may leave challenges out in setup.
   - B. The host must pick the challenges before each event.
   - **Written into the spec: A.**

10. **What is it called, and is it for individuals or teams?** Today the screen says "Bonus round", "{player}'s challenge", and "Beat the clock", and challenges go to individual players. Spec 003 refers to it as "a timed challenge".
    - A. "Timed Challenge", an individual event.
    - B. "Challenges" or "Bonus Round", an individual event.
    - C. Also offer a team form now, as a second event type.
    - **Written into the spec: A.**
