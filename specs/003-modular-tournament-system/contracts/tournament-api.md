# API Contract: Modular Tournament Platform

Base path `/functions/v1`. `{code}` is the six-digit join code (legacy long codes remain valid). Errors keep the shape `{ "error": { "code": "...", "message": "..." } }`.

## Credentials

| Level     | How it is sent                                                        | Grants                                                                                             |
| --------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Viewer    | Valid `{code}` only                                                   | Read-only snapshot, scoreboard, event list; display mode                                           |
| Player    | `X-Player-Token`                                                      | Player projection; event actions the event allows; own away switch; own team's naming              |
| Host      | `X-Player-Token` of the player who accepted an event's host role      | That event's host endpoints, setup, and host projection                                            |
| Admin     | `Authorization: Bearer <adminToken>` registered at creation or by PIN | Tournament, roster, score, and settings administration; host of every event not handed to a player |
| Library   | `X-Library-Token` from a library session                              | The library area, for all event types or one                                                       |
| Organiser | The organiser PIN in the request body                                 | Creating tournaments, library PINs, anonymising profiles                                           |

Every request carries a random `X-Device-Id` kept in the browser, used only for rate limiting. Tokens are generated on the device; only their SHA-256 hash is ever sent for registration. A device may send admin and player headers together. Invalid credentials are rejected with `401`, never silently downgraded; the client then discards that credential, explains, and continues as a viewer or returns to check-in.

Display mode sends no credentials.

## Tournament

- `POST /game-nights` with `{ "organiserPin", "adminPin", "adminTokenHash", "teamMode": "fixed|random", "teamNameMode": "manual|random" }` → `201 { gameNight, spectatorCode }`. `adminPin` is 4-8 digits. `403 ORGANISER_PIN_REQUIRED`.
- `POST /game-nights/{code}/admin/claim` with `{ "adminPin", "adminTokenHash" }` registers this device as an admin device. `403 WRONG_PIN`; `429 RATE_LIMITED` after 5 wrong attempts per device per 5 minutes or 30 per tournament per 15 minutes.
- `POST /game-nights/{code}/admin/pin` (admin) changes the PIN.
- `POST /game-nights/{code}/start` (admin): `setup → active`.
- `POST /game-nights/{code}/complete` (admin) with optional `{ "ties": "joint" | "tiebreak" }`. When players are level on the top score and `ties` is absent it returns `409 TIE_UNDECIDED` with the tied players; `"tiebreak"` starts the `host-decides` tie-breaker among them, hosted by the admin, and the tournament completes when it reports. `409 EVENT_ACTIVE` while an event is forming or running.
- `POST /game-nights/{code}/reopen` (admin) with `{ "adminPin" }`: `completed → active`.
- `POST /game-nights/{code}/delete` (admin) with `{ "adminPin" }` deletes the tournament and everything it owns.
- `POST /game-nights/{code}/wifi` (admin) with `{ "ssid", "password", "security": "WPA|WEP|nopass" }`, or `{ "ssid": null }` to clear.
- `POST /game-nights/{code}/admin/sit-out` (admin) with `{ "sitOut": true }`.

### Snapshot

`GET /game-nights/{code}` returns the tournament projected for the caller:

```json
{
  "gameNight": {
    "id": "uuid",
    "status": "active",
    "teamMode": "fixed",
    "teamNameMode": "manual",
    "serverNow": "...",
    "wifi": { "ssid": "...", "password": "...", "security": "WPA" },
    "viewer": { "role": "admin|player|viewer", "participantId": "uuid|null" },
    "participants": [
      {
        "id": "uuid",
        "profileId": "uuid",
        "displayName": "Mike",
        "score": 30,
        "hasDevice": true,
        "away": false,
        "removed": false
      }
    ],
    "pending": { "moveRequests": ["participantId"], "lateArrivals": ["participantId"] },
    "fixedTeams": {
      "id": "uuid",
      "teams": [{ "id": "uuid", "name": "...", "memberIds": ["uuid"] }]
    },
    "events": [
      {
        "id": "uuid",
        "typeKey": "practice",
        "title": "Round 1",
        "position": 0,
        "kind": "team",
        "status": "active",
        "allowLateJoin": true,
        "host": {
          "participantId": "uuid|null",
          "displayName": "Steve",
          "pendingOfferTo": "uuid|null"
        },
        "viewerIsHost": false,
        "wakeAt": "...|null",
        "players": [
          { "participantId": "uuid", "teamId": "uuid|null", "joinedLate": false, "left": false }
        ],
        "teams": [{ "id": "uuid", "name": "Nebula Foxes" }],
        "teamSet": null,
        "attention": { "message": "...", "participantIds": ["uuid"], "deadline": "..." },
        "view": {},
        "results": null
      }
    ],
    "eventTypes": [
      {
        "key": "practice",
        "name": "...",
        "kind": "team",
        "minPlayers": 2,
        "maxPlayers": 64,
        "minTeams": 2,
        "maxTeams": 8,
        "hostCanPlay": false,
        "needsPhones": true,
        "defaultAllowLateJoin": true,
        "hasSetup": true
      }
    ],
    "winners": []
  }
}
```

`pending` is returned to the admin only (and `lateArrivals` to the current host). `view` is present for the forming or active event and is produced for this caller's role in that event. `results` is `{ "players": { "<id>": { "points": 10, "possible": 20 } }, "teams": { "<id>": 30 }, "host": "..." }` once finished and is public. `config` and `setup` are returned only to the event's host. For a pending event the host also receives `roster`: every tournament player with `playing: true|false` and a `reason` (`excluded`, `away`, `removed`, `no_phone`, `barred`, `admin_sitting_out`).

`GET /game-nights/{code}/events/{eventId}/view` returns just `{ status, version, wakeAt, attention, teamSet, view }` for the caller; clients use it when a realtime hint names that event.

## Check-in and roster

- `GET /game-nights/{code}/profiles?q=mi` (viewer): `q` at least 2 characters, at most 10 results: `{ id, displayName, tournamentsAttended, wins, status: "available|checked_in|removed" }`. Anonymised profiles are never returned. The client waits for a pause in typing.
- `POST /game-nights/{code}/check-in` (viewer) with `{ "profileId" | "displayName", "tokenHash" }` → `201 { participant }`. Repeating with the same `tokenHash` returns the same result. `409 PROFILE_ALREADY_CHECKED_IN`, `409 PROFILE_REMOVED`, `409 NIGHT_COMPLETED`, `404 NOT_FOUND`, `400 VALIDATION_ERROR`, `429 RATE_LIMITED`. In an active individual event with late join on, the player is added to it in the same transaction.
- `POST /game-nights/{code}/check-in/move` (viewer) with `{ "profileId", "tokenHash" }` records a move request. `POST …/participants/{id}/move` (admin) with `{ "approve": true|false }`.
- `POST /game-nights/{code}/check-in/undo` (player): allowed until the player has been on a started event's roster. `409 ALREADY_PLAYED`.
- `POST /game-nights/{code}/participants` (admin) with `{ "profileId" | "displayName" }` adds a player without a device.
- `POST …/participants/{id}/away` (admin, or that player) with `{ "away": true|false }`. If they are in the running event they leave it (`removePlayer`).
- `POST …/participants/{id}/release` (admin) clears the device.
- `POST …/participants/{id}/remove` and `…/restore` (admin).
- `POST …/participants/{id}/profile` (admin) with `{ "profileId" }` switches the player to another profile. `409 PROFILE_ALREADY_CHECKED_IN` if that profile is in this tournament.

Rate limits are counted per device and per tournament, never per IP alone: 30 searches and 6 check-ins per device per 5 minutes; 1,500 searches and 150 check-ins per tournament per 15 minutes. The per-IP throttle on invalid join codes is unchanged.

## Events

Creating, configuring, reordering, duplicating, and deleting events are admin only. All other event endpoints require the event's **current host**. While a player hosts, the admin must take the role back before acting on that event.

- `POST /game-nights/{code}/events` with `{ "typeKey", "title", "allowLateJoin", "config" }` → `201`. `400 UNKNOWN_EVENT_TYPE`.
- `POST …/events/{eventId}` updates title, late join, config, position while `pending`.
- `POST …/events/{eventId}/duplicate` creates a pending copy with the same type, config, and setup.
- `POST …/events/{eventId}/delete` removes a pending event.
- `POST …/events/{eventId}/excluded` (host) with `{ "participantIds": [] }` while `pending`.
- `POST …/events/{eventId}/setup` (host) with `{ "setup": {} }` saves setup while `pending`; validated by the event type. `GET …/events/{eventId}/library` (host) lists that event type's library with usage; `POST …/events/{eventId}/library` (host) adds an item.
- `POST …/events/{eventId}/start` (host). Individual events, and fixed-team events whose teams exist, become `active`. A team event that must form teams takes `{ "teamCount", "placement": "random" }` or `{ "teamCount", "placement": "assigned", "assignments": { "<participantId>": 0 } }` and becomes `forming` at stage `draft`. Errors: `409 EVENT_ACTIVE`, `409 PLAYER_LIMIT`, `409 TEAM_LIMIT`, `409 SETUP_INCOMPLETE` (with the event's reason; setup is re-validated against the library here, and the response carries `setupChanges` when it was altered), `409 UNPLACED_PLAYERS` (fixed teams: roster players not on a team), `400 VALIDATION_ERROR`, `409 INVALID_STATE_TRANSITION`.
- `POST …/events/{eventId}/teams/move` (host) with `{ "participantId", "teamId" }` at stage `draft`. `409 TEAMS_LOCKED` otherwise.
- `POST …/events/{eventId}/teams/confirm` (host): locks membership. Manual names → stage `naming`, deadline starts. Random names → teams named, stage `reveal`. `409 EMPTY_TEAM`.
- `POST …/events/{eventId}/naming/extend` (host) adds 30 seconds. `POST …/events/{eventId}/naming/close` (host) ends the vote now. Either way, and when all eligible members have locked in or the deadline passes, names are decided and the stage becomes `reveal`.
- `POST …/events/{eventId}/begin` (host) at stage `reveal`: runs the event type's `init` and sets `active`.
- `POST …/events/{eventId}/players` (host) with `{ "participantId", "teamId" }` places a late arrival in a team event. `409 LATE_JOIN_DISABLED`, `409 PLAYER_LIMIT`.
- `POST …/events/{eventId}/actions` (host or player) with `{ "type", "payload", "idempotencyKey" }` → `{ version, view }` for the caller. Applied under the event's lock in arrival order. `403 ACTION_NOT_ALLOWED`, `400 INVALID_ACTION`, `409 EVENT_NOT_ACTIVE`.
- `POST …/events/{eventId}/tick` (viewer; no body) applies anything due: a passed naming deadline or plugin `wakeAt`. The server decides by its own clock; early or repeated calls change nothing.
- `POST …/events/{eventId}/finish` (host) with optional `{ "confirm": true }`: when the event type gives a finish warning and `confirm` is absent it returns `409 FINISH_WARNING` with the message and changes nothing. Otherwise it writes one score entry for each player the event's results include, with points and possible (a player the results leave out gets no entry), stores team results and library usage, sets `finished`. `409 EVENT_NOT_READY`.
- `POST …/events/{eventId}/cancel` (host): no scores; library items the event reports as used are still recorded; a team set that has not reached `ready` is deleted.
- `POST …/events/{eventId}/corrections` (admin) on a finished event while the tournament is active, with `{ "participantId" | "teamId", "delta", "reason"? }`. A team correction adds `delta` to each member who played; the event's own team result is not changed.

### Ties

- When `finish` meets an unresolved tie the event's status becomes `tiebreak` and its snapshot carries `"tie": { "groups": [{ "place": 1, "ids": ["uuid"] }], "available": [{ "key": "host-decides", "name": "..." }], "running": "eventId|null" }`. No scores are written yet.
- `POST …/events/{eventId}/tiebreak` (host) with `{ "group": 0, "typeKey": "host-decides" }` starts a tie-breaker for that group as a child event, played through the ordinary action, tick, and view endpoints; or `{ "group": 0, "stand": true }` lets it stand. A tie-breaker that leaves some entrants level produces a new group for just those. `POST …/events/{eventId}/tiebreak/back` (host) returns the event to `active` exactly as it was, while no group has been settled. When every group is settled the event finishes and scores are written.

### Hosts

- `POST …/events/{eventId}/host/offer` (admin) with `{ "participantId" }` (a checked-in player with a device) or `null` to withdraw.
- `POST …/events/{eventId}/host/respond` (the offered player) with `{ "accept" }`. Where `hostCanPlay` is false and they are on the roster, accepting requires `{ "confirmStopPlaying": true }`, removes them as a player, and bars them. `409 OFFER_WITHDRAWN`, `409 HOST_CANNOT_PLAY`.
- `POST …/events/{eventId}/host/reclaim` (admin): immediate. The same `confirmStopPlaying` rule applies to the admin's own player.

### Fixed teams between events

- `POST /game-nights/{code}/teams/move` (admin) with `{ "participantId", "teamId" }`, fixed mode only, when no event is `forming` or `active`. Also places new arrivals. `409 TEAMS_LOCKED`.

### Team names

At stage `naming`, with the player token of a member of `{teamId}`:

- `POST /game-nights/{code}/teams/{teamId}/names` with `{ "name" }` or `{ "generate": true }`. `409 DUPLICATE_TEAM_NAME`, `409 NAME_OPTION_LIMIT`, `409 NAMING_CLOSED`, `403 NOT_ON_TEAM`.
- `POST /game-nights/{code}/teams/{teamId}/ballot` with `{ "ranking": ["optionId"], "lockIn": false }`. `409 BALLOT_LOCKED`.

A forming event carries:

```json
"teamSet": {
  "id": "uuid", "stage": "draft|naming|reveal|ready", "namingDeadline": "...",
  "teams": [{ "id": "uuid", "name": null, "placeholder": "Team 1", "memberIds": ["uuid"], "lockedIn": ["uuid"], "eligible": ["uuid"] }],
  "myTeam": { "teamId": "uuid", "options": [{ "id": "uuid", "name": "Quiz Pro Quo", "mine": true }],
    "myRanking": ["uuid"], "lockedIn": false,
    "standing": { "leaderOptionId": "uuid", "rounds": [{ "counts": { "<optionId>": 2 }, "eliminated": "uuid|null" }] } }
}
```

At stage `draft` only the host receives `teams`. `myTeam` goes only to members; the host receives options for every team. Everyone else sees membership and who has locked in.

## Scores

- `GET /game-nights/{code}/scores` (viewer) → entries `{ id, participantId, source: "event|correction|admin|legacy", eventId, delta, possible, reason, createdAt }`.
- `POST /game-nights/{code}/scores/adjustments` (admin) with `{ "participantId", "delta", "reason", "idempotencyKey" }`; `delta` non-zero, between -10,000 and 10,000; `reason` 1-120 characters; tournament `active`.

## Library area

- `POST /library/session` with `{ "pin", "tokenHash", "typeKey"? }` (`typeKey` present means the PIN is that type's; absent means the organiser PIN) → `{ scope: "*" | "<typeKey>", expiresAt }`. The organiser PIN gives `*`; an event type's PIN gives that type. Attempt-limited like the admin PIN.
- `GET /library/types` (library) lists event types in scope, including withdrawn ones that still have items.
- `GET /library/{typeKey}/items` (library) → items with `{ id, data, label, archived, usage: [{ gameNightId, date }] }`.
- `POST /library/{typeKey}/items`, `POST /library/{typeKey}/items/{id}`, `POST …/items/{id}/archive` (library). Items are validated by the event type against its existing items (`409 ITEM_REFUSED` with its reason); an item that has been used is archived, not deleted.
- `POST /library/{typeKey}/pin` with `{ "organiserPin", "pin" | null }` sets or clears that type's PIN.

- `POST /library/{typeKey}/import` (library) with `{ "lines": ["..."], "dryRun": true }` (each line is split on the vertical bar into the type\'s import columns, trimmed, with the last column taking the rest of the line; a line the type refuses as a duplicate is `refused`, any other failure is `invalid`) → per line `{ status: "new" | "refused" | "invalid", reason?, item? }`. With `dryRun: false` only lines sent are saved, each validated again. `400 IMPORT_NOT_SUPPORTED`.
- `POST /library/{typeKey}/files` (library) with `{ "name", "size", "mime", "sha256" }` → `{ fileId, uploadUrl | null }`. An identical file already stored for this type returns its `fileId` and no upload URL. Otherwise the client uploads directly to `uploadUrl`. `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_MEDIA`. Files live in a private bucket under random names; files no item refers to are removed when the next upload for that type is made.
- `POST /library/{typeKey}/items/batch` (library) with `{ "changes": [{ "id", "data" }] }` validates and saves all or none, one type at a time.
- Files are fetched by signed storage address valid for several hours, issued only inside a library response or an event view that references the file for that caller, and returned as a path the client resolves against the address it already uses for the API.

## Profiles

- `POST /profiles/{id}/rename` (any tournament admin) with `{ "code", "displayName" }`.
- `POST /profiles/{id}/delete` (any tournament admin) with `{ "code" }`: only when the profile has no participation. `409 PROFILE_HAS_HISTORY`.
- `POST /profiles/{id}/anonymise` with `{ "organiserPin" }`.

## Hall of Fame

`GET /leaderboard` →

```json
{
  "entries": [
    {
      "gameNightId": "uuid",
      "date": "...",
      "participants": [{ "profileId": "uuid", "displayName": "Mike", "score": 30 }],
      "winners": []
    }
  ],
  "allTime": [
    {
      "profileId": "uuid",
      "displayName": "Mike",
      "wins": 2,
      "tournamentsAttended": 4,
      "pointsEarned": 310,
      "pointsPossible": 420
    }
  ],
  "eventRecords": [
    {
      "typeKey": "...",
      "name": "...",
      "top": [
        {
          "profileId": "uuid",
          "displayName": "Mike",
          "eventsPlayed": 6,
          "pointsEarned": 120,
          "pointsPossible": 180
        }
      ]
    }
  ]
}
```

`allTime` is ordered by `wins`, then `pointsEarned / pointsPossible`. `winners` is empty when the top score is zero. `pointsPossible` sums `possible` over `event` entries only; corrections and adjustments change only `pointsEarned`; legacy results contribute to `wins` and `tournamentsAttended` only.

## Removed endpoints

| Endpoint                                                                                                   | Replacement                                       |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `POST /game-nights/{code}/participants/{id}/score`                                                         | Event results, corrections, and admin adjustments |
| `POST /game-nights/{code}/teams` (create, rename, delete, randomize, generate), `…/participants/{id}/team` | Teams formed at event start                       |
| `POST /game-nights/{code}/challenge-draws`, `…/challenge-rounds/{id}/timer`                                | A future event type                               |

They return `404`. The bundled frontend is the only consumer and changes in the same release.

## Realtime

Channel `game-night:{shareCodeHash}`, event `state_changed`, sent only by the server; the channel MUST NOT accept messages from clients (a private channel with a read-only policy, or an equivalent confirmed when built). Payload is `{ "scope": "all" }` or `{ "scope": "event", "eventId": "uuid", "version": 12, "live": {} }`. `live` is present only when the event type provides public broadcast data; it never contains host-only or private state. Clients apply `live` at once when its `version` is newer than what they hold, discard any `live` whose version is ahead of the next view they fetch, and still refetch that event's view; they refetch the snapshot for `all` and on reconnect.
