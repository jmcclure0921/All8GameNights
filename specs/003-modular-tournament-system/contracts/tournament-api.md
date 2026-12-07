# API Contract: Modular Tournament System

Base path: `/functions/v1/game-nights`. `{code}` is the six-digit join code (legacy long codes remain valid).

## Credentials

| Level  | How it is sent                               | Grants                                                   |
| ------ | -------------------------------------------- | -------------------------------------------------------- |
| Viewer | Valid `{code}` only                          | Read-only snapshot and standings                         |
| Player | `X-Player-Token: <token>` issued at check-in | Player projection; event actions the event's rules allow |
| Admin  | `Authorization: Bearer <hostCapability>`     | All tournament, event, roster, and score administration  |

Display mode sends no credentials: it is a viewer and receives the viewer projection. It is opened with the join link plus a display parameter, which only changes the client layout.

A device may send both headers. Invalid credentials are rejected with `401`, never silently downgraded.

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
        "minPlayers": 1,
        "maxPlayers": 64,
        "kind": "team",
        "minTeams": 2,
        "maxTeams": 8,
        "adminCanPlay": true,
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
  Rate limit: 60 per IP per 15 minutes.
- `POST /{code}/check-in` (viewer) with `{ "profileId": "uuid", "idempotencyKey": "..." }` or `{ "displayName": "Mike", "idempotencyKey": "..." }`.
  Response `201`: `{ "participant": { ... }, "playerToken": "..." }`. The token is returned once.
  Errors: `409 PROFILE_ALREADY_CHECKED_IN`, `404 NOT_FOUND` (unknown profile), `400 VALIDATION_ERROR`, `409 NIGHT_COMPLETED`, `429 RATE_LIMITED` (20 per IP per 15 minutes).
- `POST /{code}/participants` (admin) with `{ "profileId": "uuid" }` or `{ "displayName": "Mike" }` adds a player who has no device. No token is issued; the profile can later be claimed from a device through check-in.
- `POST /{code}/participants/{participantId}/release` (admin) clears the device token. Scores and event membership are kept.
- `POST /{code}/participants/{participantId}/remove` (admin) marks the player removed and clears the token. `409 PLAYER_IN_ACTIVE_EVENT` if they are in the running event.

## Events

All admin unless stated.

- `POST /{code}/events` with `{ "typeKey": "score-round", "title": "Round 1", "allowLateJoin": true, "config": {} }` → `201` with the event. Errors: `400 UNKNOWN_EVENT_TYPE`, `400 VALIDATION_ERROR`.
- `POST /{code}/events/{eventId}` updates title, late-join flag, config, position, excluded player ids, and admin opt-in while `pending`. `409 INVALID_STATE_TRANSITION` otherwise.
- `POST /{code}/events/{eventId}/delete` removes a `pending` event.
- `POST /{code}/events/{eventId}/start` fixes the roster and either begins play or enters `forming`. For a team event that must form teams (random mode, or the first team event in fixed mode) the body is `{ "teamCount": 3, "placement": "random" }` or `{ "teamCount": 2, "placement": "assigned", "assignments": { "<participantId>": 0 } }` (team index per player; every roster player required). For a fixed-mode event with existing teams the body is `{ "assignments": { "<participantId>": "<teamId>" } }` covering exactly the roster players not yet on a team, and may be empty. Errors: `409 EVENT_ACTIVE` (another event is forming or running), `409 PLAYER_LIMIT` or `409 TEAM_LIMIT` with the unmet limit in the message, `400 VALIDATION_ERROR` (incomplete or unknown assignments), `409 ADMIN_CANNOT_PLAY`, `409 INVALID_STATE_TRANSITION` (tournament not active).
- `POST /{code}/events/{eventId}/teams/move` (admin) with `{ "participantId": "uuid", "teamId": "uuid" }` adjusts a draw while the event is `forming` and its team set is new. `409 TEAMS_LOCKED` otherwise.
- `POST /{code}/events/{eventId}/begin` (admin) leaves `forming`: closes an open naming vote, assigns generated names where needed, runs the event type's `init`, and sets `active`. Called automatically when a vote completes or its deadline passes and no adjustment is pending; with random names the admin calls it to confirm the draw.
- `POST /{code}/events/{eventId}/players` with `{ "participantId": "uuid", "teamId": "uuid" }` adds a late player (`teamId` required for team events; with fixed teams this also adds them to the tournament's teams). `409 LATE_JOIN_DISABLED`, `409 PLAYER_LIMIT`.
- `POST /{code}/events/{eventId}/actions` (admin or player) with `{ "type": "...", "payload": {}, "idempotencyKey": "..." }`.
  The engine authorizes the actor through the event type, applies the rule, and saves with a version check. Response `200`: `{ "version": 8, "view": {} }` projected for the caller.
  Errors: `403 ACTION_NOT_ALLOWED`, `400 INVALID_ACTION`, `409 EVENT_NOT_ACTIVE`, `409 CONFLICT_RETRY` (version retries exhausted).
- `POST /{code}/events/{eventId}/finish` asks the event type for results, writes one score entry per event player, and sets `finished`. Response includes the per-player results and, for team events, the per-team results, which are stored on the event. `409 EVENT_NOT_READY` when the event type reports it cannot finish yet.
- `POST /{code}/events/{eventId}/cancel` sets `cancelled`; writes no score entries.

## Team names

Available while the event's team set has `namingStatus: "open"`. Player token required; the player must be a member of `{teamId}`.

- `POST /{code}/teams/{teamId}/names` with `{ "name": "Quiz Pro Quo" }` or `{ "generate": true }` adds an option. Errors: `409 DUPLICATE_TEAM_NAME`, `409 NAME_OPTION_LIMIT` (8 per team), `409 NAMING_CLOSED`, `403 NOT_ON_TEAM`.
- `POST /{code}/teams/{teamId}/ballot` with `{ "ranking": ["optionId", "optionId"] }` saves or replaces the caller's ranked ballot. Errors: `400 VALIDATION_ERROR` (empty, repeated, or foreign option ids), `409 NAMING_CLOSED`, `403 NOT_ON_TEAM`.

In the snapshot, an event in `forming` carries:

```json
"teamSet": {
  "id": "uuid", "namingStatus": "open", "namingDeadline": "...",
  "teams": [{ "id": "uuid", "name": null, "placeholder": "Team 1", "memberIds": ["uuid"], "votesIn": 2, "votersTotal": 3 }],
  "myTeam": { "teamId": "uuid", "options": [{ "id": "uuid", "name": "Quiz Pro Quo", "mine": true }], "myRanking": ["uuid"] }
}
```

`myTeam` is present only for a player on a team; the admin receives `options` for every team. Viewers and the display receive team membership and vote progress but no options.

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

There is no endpoint. Wi-Fi name, password, and security type are stored only in the admin browser and appended to the display link as a URL fragment, which browsers do not send to any server. The display reads the fragment, keeps it in its own storage for reloads, and renders the standard Wi-Fi QR payload locally.

## Removed endpoints

| Endpoint                                                        | Replacement                                   |
| --------------------------------------------------------------- | --------------------------------------------- |
| `POST /{code}/participants/{id}/score`                          | Event results and admin adjustments           |
| `POST /{code}/teams…`, `…/participants/{id}/team`               | Teams formed at event start (fixed or random) |
| `POST /{code}/challenge-draws`, `…/challenge-rounds/{id}/timer` | Timed-challenge event actions                 |

Removed endpoints return `404`. The bundled frontend is the only consumer and is updated in the same release.

## Realtime

Unchanged: payload-free `state_changed` on `game-night:{shareCodeHash}` after any committed change to participants, events, event players, teams, name options, ballots, or score entries. Clients refetch their own snapshot.
