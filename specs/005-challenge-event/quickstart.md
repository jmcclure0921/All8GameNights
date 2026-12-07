# Quickstart: Challenges Event

Needs the platform running locally (see the platform quickstart) with all migrations applied, an admin device, four phones or browser profiles, one player added without a phone, and a display window.

1. **Carry-over.** Open the library area and choose Challenges. Confirm the eight existing challenges are there, "Mirror Match" as one against one and the rest solo, none needing equipment, each showing "Never played".
2. **Equipment and challenges.** Add equipment "Console". Add a challenge by form: two against two, needs the console, ninety seconds. Add a solo challenge with three attempts needing one pass, and a one-against-one with three games needing two. Add "mirror match" and see it refused.
3. **Paste.** Paste six lines separated by vertical bars, including one duplicate, one with form `3v2`, and one needing "Dartboard". Confirm the preview marks them new, duplicate, and invalid; save, and confirm "Dartboard" is now in the equipment list.
4. **Rename, retire.** Rename "Console" to "Games console" and confirm every challenge that needs it shows the new name. Try to remove it and see that it stays while a challenge needs it. Retire one challenge and restore another.
5. **Add the event.** Add a Challenges event; leave pass points 100, team bonus 100, time limit 60 seconds. Start it without opening setup, cancel it, and confirm nothing was scored.
6. **Setup.** Add another. In setup confirm every piece of equipment is ticked with a count of one and the counts of solo and matched challenges are shown with when each was last played. Untick "Dartboard" and see the count fall. Leave one challenge out. Switch on "Use new ones first".
7. **Start.** Start, form two teams, name them. Confirm every player holds one challenge, none needs the dartboard, every screen shows who holds what and three lines of rules, and no phone offers Start.
8. **Swap.** On one phone ask a teammate to swap; on the other see both challenges and accept. Ask again and decline.
9. **Open play and a solo challenge.** Tap "Open play". On a phone whose challenge needs nothing tap Start: the countdown runs on every screen. Tap Done from a teammate's phone, then record a pass on the holder's phone. Tap undo within fifteen seconds and record it again; wait and confirm undo is gone.
10. **Time runs out.** Start another and let it reach zero with the phone asleep. Confirm the other screens show "Time ran out", the phone sounds and vibrates if awake, nothing is ruled, and the holder can still record pass or fail, shown with "Time ran out" beside it.
11. **Equipment.** Start a challenge that needs the console. On another holder's phone confirm Start is unavailable and names who is using it. Record the result and confirm the second can start. As host raise the count to two and start two at once; free a unit by hand for a clock that was stopped but not recorded; mark the console unavailable and confirm unstarted challenges that need it are flagged.
12. **Matched.** On a two-against-two challenge confirm the opponents named are from one other team. Choose a partner; change the opponents from an opposing team member's phone; tap Ready. Confirm the holder's side has no Start. Start from an opponent's phone, tap Done from a partner's, and have the holder and one opponent each answer "holder's side won". On another matched challenge give different answers and confirm both sides are told and nothing is recorded.
13. **Several attempts.** On the three-attempt challenge fail the first attempt; confirm "Attempt 2 of 3", the full time again, and that the equipment is still held. Pass the second and confirm the challenge is passed. In the best-of-three, ask to end early as a pass and agree from an opponent's phone.
14. **Host.** Open the event as host. Confirm "Needs you" comes first and lists the disagreement and the player without a phone. Settle the disagreement. For the player without a phone tap their card, Start, Done, Pass: four taps. Pause, resume, and reset another clock. Change a recorded pass to a fail and confirm every screen shows a line saying so. Change a time limit, redraw opponents, and replace an unstarted challenge.
15. **Late joiner and away.** Check in a new player, place them, and confirm they are dealt at once. Check in another and choose to sit out. Mark a player away and confirm they drop off "still to play" and their roles as opponent are refilled.
16. **Last call.** Tap "Last call" and confirm the display names everyone still to play, and that the banner is absent otherwise.
17. **Display and spectator.** With more than six clocks running confirm the display rotates every eight seconds and keeps clocks awaiting a result in view; with none running confirm team columns, equipment, and shares. Open the event on a phone as a spectator. Switch the display off and play one challenge using phones only.
18. **Finish.** Tap Finish with someone still to play: confirm the refusal names them. Tap "Finish anyway", then Finish. Confirm the finish screen lists every player's points, each team's share as "3 of 5", the best team, and the fastest pass, and that the scoreboard matches: in a team of three where two passed, 150, 150, and 100.
19. **Played before.** Open the library and confirm started challenges show tonight's date. Set up another event with "Use new ones first" and fewer players than unplayed challenges; confirm only unplayed ones are dealt.
20. **Permissions.** From each phone try, with browser tools, every player action against a challenge that phone has no part in; confirm each is refused. Confirm no screen shows, and no response to a player, spectator, or display contains, a challenge that was not dealt.

```text
npm run build
npm run lint
npm run test
npm run test:integration
npm run test:e2e
```
