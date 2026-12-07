# API Contract: Modular Tournament System

Base path: `/functions/v1/game-nights`. `{code}` is the six-digit join code (legacy long codes remain valid).

## Credentials

| Level  | How it is sent                                                   | Grants                                                                  |
| ------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Viewer | Valid `{code}` only                                              | Read-only snapshot and standings                                        |
| Player | `X-Player-Token: <token>` issued at check-in                     | Player projection; event actions the event's rules allow                |
| Host   | `X-Player-Token` of the player who accepted an event's host role | Everything under **Events** for that one event, and its host projection |
| Admin  | `Authorization: Bearer <hostCapability>`                         | All tournament, event, roster, and score administration                 |

Display mode sends no credentials: it is a viewer and receives the viewer projection. It is opened with the join link plus a display parameter, which only changes the client layout.

A device may send both headers. Invalid credentials are rejected with `401`, never silently downgraded. On `401` the client discards the rejected credential, explains what happened, and continues as a viewer or returns to check-in.

Errors keep the existing shape `{ "error": { "code": "...", "message": "..." } }`.

## Tournament

- `POST /` creates a tournament with `{ "teamMode": "fixed|random", "teamNameMode": "manual|random" }` (both default to `random`). Returns `gameNight` (now including both modes), `hostCapability`, `spectatorCode`. The modes cannot be changed later.
- `POST /{code}/start` (admin) moves `setup → active`. A roster is no longer required to start.
- `POST /{code}/complete` (admin) completes the tournament. Rejected with `409 EVENT_ACTIVE` while an event is running.
- `GET /{code}` returns the snapshot projected for the caller:

```json
{
  "gameNight": {
    "id": "uuid",
    "status": "active",
    "createdAt": "...",
    "startedAt": "...",
    "completedAt": null,
    "serverNow": "...",
    "viewer": { "role": "admin|player|viewer", "participantId": "uuid|null" },
    "participants": [
      {
        "id": "uuid",
        "profileId": "uuid",
        "displayName": "Mike",
        "score": 30,
        "checkedIn": true,
        "removed": false
      }
    ],
    "events": [
      {
        "id": "uuid",
        "typeKey": "score-round",
        "title": "Round 1",
        "position": 0,
        "status": "active",
        "allowLateJoin": true,
        "teamSetId": "uuid|null",
        "host": {
          "participantId": "uuid|null",
          "displayName": "Steve",
          "pendingOfferTo": "uuid|null"
        },
        "viewerIsHost": true,
        "wakeAt": "...|null",
        "version": 7,
        "players": [{ "participantId": "uuid", "teamId": "uuid|null", "joinedLate": false }],
        "teams": [{ "id": "uuid", "name": "Nebula Foxes" }],
        "view": {},
        "results": null
      }
    ],
    "eventTypes": [
      {
        "key": "score-round",
        "name": "Score round",
        "minPlayers": 2,
        "maxPlayers": 64,
        "kind": "team",
        "minTeams": 2,
        "maxTeams": 8,
        "hostCanPlay": true,
        "defaultAllowLateJoin": true
      }
    ],
    "winners": []
  }
}
```

`results` is `null` until the event is finished, then `{ "players": { "<participantId>": 10 }, "teams": { "<teamId>": 30 } }` (`teams` only for team events) and is returned to every viewer, as are the teams and members of finished events. `view` is produced by the event type for this viewer and is present only for the `active` event. `config` is returned to the admin for `pending` events. Raw event state is never returned.

## Check-in

- `GET /{code}/profiles?q=mi` (viewer). `q` must be at least 2 characters. Returns up to 10 matches:
  `{ "profiles": [{ "id": "uuid", "displayName": "Mike", "tournamentsAttended": 4, "wins": 2, "checkedIn": false }] }`.
  The client waits for typing to pause before searching.
- `POST /{code}/check-in` (viewer) with `{ "profileId": "uuid", "tokenHash": "<sha-256 hex>" }` or `{ "displayName": "Mike", "tokenHash": "..." }`.
  The device generates its own 256-bit player token, keeps it, and sends only the hash; the token itself never travels in a response. Repeating the same request with the same `tokenHash` returns the same `201` result, so a lost reply is recovered by retrying.
  Response `201`: `{ "participant": { ... } }`.
  Errors: `409 PROFILE_ALREADY_CHECKED_IN` (claimed with a different token), `404 NOT_FOUND` (unknown profile), `400 VALIDATION_ERROR`, `409 NIGHT_COMPLETED`, `429 RATE_LIMITED`.
- Rate limits for both are counted per tournament and per device, never per IP address alone, because every guest at a party shares one address. Each request carries a random `X-Device-Id` kept in the browser. Limits: 30 searches and 6 check-ins per device per 5 minutes; 1,500 searches and 150 check-ins per tournament per 15 minutes. The per-tournament ceiling is the real bound, since a device id can be changed; the existing per-IP throttle on invalid join codes is unchanged.
- `POST /{code}/participants` (admin) with `{ "profileId": "uuid" }` or `{ "displayName": "Mike" }` adds a player who has no device. No token is issued; the profile can later be claimed from a device through check-in.
- `POST /{code}/participants/{participantId}/release` (admin) clears the device token. Scores and event membership are kept.
- `POST /{code}/participants/{participantId}/remove` (admin) marks the player removed and clears the token. `409 PLAYER_IN_ACTIVE_EVENT` if they are in the running event.

## Events

Creating, configuring, reordering, and deleting events are admin only. The remaining event endpoints require the event's **current host**: the admin by default, or the player who accepted the host role. While a player hosts, the admin must take the role back before acting on that event, which keeps host-only information on one device.

- `POST /{code}/events` with `{ "typeKey": "score-round", "title": "Round 1", "allowLateJoin": true, "config": {} }` → `201` with the event. Errors: `400 UNKNOWN_EVENT_TYPE`, `400 VALIDATION_ERROR`.
- `POST /{code}/events/{eventId}` updates title, late-join flag, config, position, excluded player ids, and admin opt-in while `pending`. `409 INVALID_STATE_TRANSITION` otherwise.
- `POST /{code}/events/{eventId}/delete` removes a `pending` event.
- `POST /{code}/events/{eventId}/start` fixes the roster and either begins play or enters `forming`. For a team event that must form teams (random mode, or the first team event in fixed mode) the body is `{ "teamCount": 3, "placement": "random" }` or `{ "teamCount": 2, "placement": "assigned", "assignments": { "<participantId>": 0 } }` (team index per player; every roster player required). For a fixed-mode event with existing teams the body is `{ "assignments": { "<participantId>": "<teamId>" } }` covering exactly the roster players not yet on a team, and may be empty. Errors: `409 EVENT_ACTIVE` (another event is forming or running), `409 PLAYER_LIMIT` or `409 TEAM_LIMIT` with the unmet limit in the message, `400 VALIDATION_ERROR` (incomplete or unknown assignments), `409 ADMIN_CANNOT_PLAY`, `409 INVALID_STATE_TRANSITION` (tournament not active).
- `POST /{code}/events/{eventId}/teams/move` (host) with `{ "participantId": "uuid", "teamId": "uuid" }` adjusts a draft. Allowed only while the event is `forming` and its team set is at stage `draft`; `409 TEAMS_LOCKED` otherwise. Players do not see draft teams.
- `POST /{code}/events/{eventId}/teams/confirm` (host) locks membership. With manual names the team set moves to stage `naming` and the vote deadline starts now; with random names every team is named and the event begins. `409 EMPTY_TEAM` if any team has no members.
- `POST /{code}/events/{eventId}/begin` (host) ends the naming stage early: counts the vote, assigns generated names where needed, runs the event type's `init`, and sets `active`. The same happens without the host when every eligible member has voted or when the deadline passes (see `tick`).
- `POST /{code}/events/{eventId}/tick` (viewer; no body) asks the server to apply anything that is due for this event: a passed naming deadline or a passed plugin `wakeAt`. The server decides using its own clock; calling early or repeatedly changes nothing. Every connected client calls it once when the snapshot's `wakeAt` passes, so the first to arrive does the work.
- `POST /{code}/events/{eventId}/host/offer` (admin) with `{ "participantId": "uuid" }` offers the host role to a checked-in player with a device; replaces any earlier offer. `{ "participantId": null }` withdraws it.
- `POST /{code}/events/{eventId}/host/respond` (player token of the offered player) with `{ "accept": true }` makes them host; `false` clears the offer. If the event type has `hostCanPlay: false` and they are on its roster, accepting removes them as a player (the plugin's `removePlayer` is called) and they receive no score entry for the event. `409 OFFER_WITHDRAWN` if the offer no longer stands.
- `POST /{code}/events/{eventId}/host/reclaim` (admin) returns the host role to the admin immediately. If `hostCanPlay` is false and the admin is on the roster, the request must include `{ "confirmStopPlaying": true }`, otherwise `409 HOST_CANNOT_PLAY`; a player who has been host of such an event does not rejoin it.
- `POST /{code}/events/{eventId}/players` with `{ "participantId": "uuid", "teamId": "uuid" }` adds a late player (`teamId` required for team events; with fixed teams this also adds them to the tournament's teams). `409 LATE_JOIN_DISABLED`, `409 PLAYER_LIMIT`.
- `POST /{code}/events/{eventId}/actions` (admin or player) with `{ "type": "...", "payload": {}, "idempotencyKey": "..." }`.
  The engine takes the event's lock, authorizes the actor through the event type, applies the rule to the latest state, and saves, so actions are applied one at a time in arrival order. Response `200`: `{ "version": 8, "view": {} }` projected for the caller.
  Errors: `403 ACTION_NOT_ALLOWED`, `400 INVALID_ACTION`, `409 EVENT_NOT_ACTIVE`.
- `POST /{code}/events/{eventId}/finish` asks the event type for results, writes one score entry per event player, and sets `finished`. Response includes the per-player results and, for team events, the per-team results, which are stored on the event. `409 EVENT_NOT_READY` when the event type reports it cannot finish yet.
- `POST /{code}/events/{eventId}/cancel` sets `cancelled`; writes no score entries. If the event was `forming` a new team set that has not reached stage `ready`, that team set is deleted.

## Team names

Available while the event's team set is at stage `naming`. Player token required; the player must be a member of `{teamId}`.

- `POST /{code}/teams/{teamId}/names` with `{ "name": "Quiz Pro Quo" }` or `{ "generate": true }` adds an option. Errors: `409 DUPLICATE_TEAM_NAME`, `409 NAME_OPTION_LIMIT` (8 per team), `409 NAMING_CLOSED`, `403 NOT_ON_TEAM`.
- `POST /{code}/teams/{teamId}/ballot` with `{ "ranking": ["optionId", "optionId"], "lockIn": false }` saves or replaces the caller's ranked ballot; `lockIn: true` makes it final. Errors: `400 VALIDATION_ERROR` (empty, repeated, or foreign option ids), `409 BALLOT_LOCKED`, `409 NAMING_CLOSED`, `403 NOT_ON_TEAM`.

In the snapshot, an event in `forming` carries:

```json
"teamSet": {
  "id": "uuid", "stage": "draft|naming|ready", "namingDeadline": "...",
  "teams": [{ "id": "uuid", "name": null, "placeholder": "Team 1", "memberIds": ["uuid"], "votesIn": 2, "votersTotal": 3 }],
  "myTeam": { "teamId": "uuid", "options": [{ "id": "uuid", "name": "Quiz Pro Quo", "mine": true }], "myRanking": ["uuid"], "lockedIn": false,
    "standing": { "leaderOptionId": "uuid", "rounds": [{ "counts": { "<optionId>": 2 }, "eliminated": "uuid|null" }] },
    "members": [{ "participantId": "uuid", "hasRanked": true, "lockedIn": false }] }
}
```

While the stage is `draft`, only the host receives `teams`. `standing` is the ranked-choice count of the rankings submitted so far and changes as teammates rank. The vote closes when every eligible member has locked in or the deadline passes; all submitted rankings count. `myTeam` is present only for a player on a team; the host receives `options` for every team. Viewers and the display receive team membership and vote progress but no options.

## Scores

- `GET /{code}/scores` (viewer) → `{ "entries": [{ "id": "uuid", "participantId": "uuid", "source": "event|admin|legacy", "eventId": "uuid|null", "delta": 10, "reason": null, "createdAt": "..." }] }`.
- `POST /{code}/scores/adjustments` (admin) with `{ "participantId": "uuid", "delta": -5, "reason": "Spilled the drinks", "idempotencyKey": "..." }` → `201` with the entry. `delta` is a non-zero integer between -10,000 and 10,000; `reason` is 1-120 characters. Tournament must be `active`.

## Hall of Fame

`GET /functions/v1/leaderboard` → existing `entries` (unchanged shape, plus `profileId` on each participant) and:

```json
{
  "allTime": [
    {
      "profileId": "uuid",
      "displayName": "Mike",
      "tournamentsAttended": 4,
      "wins": 2,
      "totalPoints": 310
    }
  ],
  "eventRecords": [
    {
      "typeKey": "score-round",
      "name": "Score round",
      "top": [{ "profileId": "uuid", "displayName": "Mike", "eventsPlayed": 6, "totalPoints": 120 }]
    }
  ]
}
```

## Wi-Fi details

- `POST /{code}/wifi` (admin) with `{ "ssid": "HomeNet", "password": "...", "security": "WPA|WEP|nopass" }` saves the details; `{ "ssid": null }` clears them.
- The snapshot returns `"wifi": { "ssid": "...", "password": "...", "security": "WPA" }` or `null` to every viewer. This relies on the site being reachable only from that network.

## Removed endpoints

| Endpoint                                                        | Replacement                                   |
| --------------------------------------------------------------- | --------------------------------------------- |
| `POST /{code}/participants/{id}/score`                          | Event results and admin adjustments           |
| `POST /{code}/teams…`, `…/participants/{id}/team`               | Teams formed at event start (fixed or random) |
| `POST /{code}/challenge-draws`, `…/challenge-rounds/{id}/timer` | Timed-challenge event actions                 |

Removed endpoints return `404`. The bundled frontend is the only consumer and is updated in the same release.

## Realtime

Unchanged: payload-free `state_changed` on `game-night:{shareCodeHash}` after any committed change to participants, events, event players, teams, name options, ballots, or score entries. Clients refetch their own snapshot.
