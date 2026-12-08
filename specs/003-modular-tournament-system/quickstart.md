# Quickstart: Modular Tournament Platform

## Prerequisites

- Node.js/npm, Docker Desktop, and the Supabase CLI
- Dependencies installed with `npm install`
- The organiser PIN set in the local configuration (see `supabase/functions/.env.example`; it is `1234` until you set one)
- A phone on the same network, plus a second browser window to act as the shared screen

## Start local services

```text
npm run start:local
```

Open the app on the admin device using the machine's network address, not `localhost`, so the join code works for phones. Start with the test flag (`ENABLE_TEST_EVENTS=1` in `supabase/functions/.env`, documented in the README) so the practice event is available; without it no event types are offered, which is expected for this feature.

## Validate the feature

1. **Create.** Create a tournament with the organiser PIN, an admin PIN, **Fixed teams**, and **Manual team names**. Verify the join code is shown, and that opening the app as `localhost` shows a warning.
2. **Second admin device.** On another device enter the six-digit code and the admin PIN; verify it has admin control. Enter a wrong PIN repeatedly and verify attempts are refused.
3. **Check in.** Scan the code on a phone, create a profile, and verify the roster updates. Reload and rescan; verify it is still that player.
4. **Wrong pick and phone move.** On another phone pick the same profile; verify the "move me to this phone" offer, approve it as admin, and verify the first phone returns to check-in with an explanation. Use "Not me" on a fresh check-in. Choose "Just watching" on another device and then join as a player.
5. **Roster controls.** Add a player without a phone. Mark a player away from their own phone and from the admin device. Remove a player, verify they cannot check back in, and restore them. Switch a player to a different profile and rename a profile.
6. **Display.** On the shared screen enter the code and choose TV display. Save Wi-Fi details as admin. Verify the header shows the Wi-Fi code then the join code with text, large in the lobby.
7. **Library.** Open the library area with the organiser PIN and add practice items. Set a PIN for the practice event type and verify it opens only that library. Verify a player device cannot reach the library.
8. **Setup.** Add a practice team event. Try to start it and verify it is refused as incomplete. Open setup, pick library items, and verify usage history is shown.
9. **Hand over the host.** Offer the host role to a player; accept on their phone. Verify the admin device now shows only a player's view, and that the host cannot adjust scores.
10. **Form teams.** As host, start the event; choose three teams and a random draw, move a player, and verify phones and the display show nothing of the draft. Confirm.
11. **Name teams.** On two phones in one team submit names, add a generated one, rank, and watch the live result change. Lock in on one. Add thirty seconds as host. Verify the display shows who is still to lock in and no options. Let one team submit nothing.
12. **Reveal and play.** Verify the reveal waits for the host. Start; answer on phones; verify the phoneless player is not waited on, the display shows the "check your phones" banner with names, and the deadline ends the round by itself.
13. **Leave and arrive.** Mark a playing player away mid-event and verify the event continues. Check in a new player and verify the host's prompt to place them.
14. **Finish.** Finish (confirm prompt). Verify points, the breakdown, the event's team ranking in the event list, and that the library items show as used.
15. **Fixed teams.** Between events move a player between teams. Start a second team event; verify the same teams and names, no vote, and that an unplaced new arrival blocks the start until placed.
16. **Take back.** During the second event take the host role back; verify the stop-playing warning and that the admin scores nothing for it.
17. **Scoring.** Apply an adjustment with a reason. Correct the first event's result for a team. From a player device, confirm there is no score control and a direct request is rejected.
18. **Mistakes.** Duplicate a finished event. Complete the tournament (confirm), verify changes are rejected, reopen it with the admin PIN, and complete it again.
19. **Hall of Fame.** Verify the tournament, the all-time table ordered by wins then share of possible points, event records, and that earlier results still appear without a points-possible figure.
20. **Returning guest.** Create a second tournament with **Random teams** and **Random names**; verify one-tap check-in on a remembered phone, automatic late join in an individual practice event, and fresh teams with generated names at each team event.
21. **Delete.** Delete the second tournament and verify it leaves the Hall of Fame. Anonymise a profile with the organiser PIN.

Run automated checks:

```text
npm run build
npm run lint
npm run test
npm run test:integration
npm run test:e2e
```

See [the API contract](./contracts/tournament-api.md), [the event plugin contract](./contracts/event-plugin.md), and [the data model](./data-model.md).
