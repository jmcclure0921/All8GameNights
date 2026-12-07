# Quickstart: Modular Tournament System

## Prerequisites

- Node.js/npm, Docker Desktop, and the Supabase CLI
- Dependencies installed with `npm install`
- A phone on the same network, or a second browser profile, to act as a player

## Start local services

From the project root:

```text
npm run start:local
```

Open the Vite URL printed in the terminal. To scan the QR code from a phone, open the app on the admin device using the machine's network address rather than `localhost`, so the encoded link is reachable.

## Validate the feature

1. Create a tournament with **Random teams** and **Random team names**. Verify the admin screen shows a QR code and the six-digit code. Reload and verify admin controls remain.
2. Scan the code on a second device. Verify it opens the check-in screen directly. Type a new name, create the profile, and verify the player appears on the admin roster.
3. Reload the player device and scan again; verify it is still recognized without checking in.
4. On a third device, try to pick the same profile; verify it is refused. Release the check-in as admin and verify the profile can be claimed again and the earlier device is no longer that player.
5. Start the tournament. Add a **Score round** event and start it; choose two teams and a random draw, move one player, and confirm. Verify balanced teams with generated names, the admin controls on the admin device, and the read-only team view on the player device.
6. Check in a new player during the event. With late join enabled, add them, choosing their team. Repeat with late join disabled on another event and verify they are held until the next event.
7. Award points and finish the event. Verify each player's total changed and the breakdown shows the event as the source.
8. Add a **Timed challenge** event and leave every player out; verify start is refused and the message names the minimum player limit. Restore the roster, start it, draw challenges for two players, and verify independent timers and that each player device highlights its own challenge.
9. Check in on the admin device and opt in to a pending event; verify the admin receives a score entry when it finishes.
10. Apply an admin adjustment with a reason; verify it appears in the breakdown as an admin action. From the player device, confirm there is no score control, and that a direct request to the removed score endpoint is rejected.
11. On a player device, switch between the active event, the event list, the scoreboard, and the Hall of Fame; verify finished events show their results, the team strip shows the player's team and members, and returning to the active event resumes where it was.
12. Offer the host role for a pending event to a player; accept on their device, start and run the event from it while the admin device shows only the player view, then take the role back from the admin device and verify the choice to host or reassign. Repeat with an event type whose host may not play and verify the warning and that the new host scores nothing for that event.
13. Complete the tournament. Verify further check-ins, event changes, and adjustments are rejected.
14. Open the Hall of Fame. Verify the tournament, the all-time table, and records by event type. Verify tournaments completed before this feature still appear and their names are offered at check-in.
15. Open the display link from the admin screen in another window. First enter Wi-Fi details on the admin screen. Verify the fixed header shows a join QR and a Wi-Fi QR on every display state, that scanning the Wi-Fi code joins the network, and that a display link opened without Wi-Fi details shows only the join QR. Verify the lobby shows the roster and standings; that it switches to the event's display screen when an event starts and back when it finishes, with no controls; and that it shows final results after completion.
16. Create a second tournament with **Fixed teams** and **Manual team names**; verify on the first player device the one-tap "welcome back" check-in. Start a team event with assigned placement. On each player device submit names, add a generated option, and rank them; verify other teams and the display cannot see the options, that the vote closes when all have voted, and that the ranked-choice winner becomes the name. Let one team submit nothing and verify it receives a generated name. Start a second team event and verify the same teams and names are used with no vote; check in a new player and verify the admin must place them before starting. Verify team rankings appear only inside each event.

Run automated checks:

```text
npm run build
npm run lint
npm run test
npm run test:integration
npm run test:e2e
```

See [the API contract](./contracts/tournament-api.md), [the event plugin contract](./contracts/event-plugin.md), and [the data model](./data-model.md).
