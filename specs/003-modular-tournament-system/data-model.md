# Data Model: Modular Tournament System

All new tables have row-level security enabled with no anonymous or authenticated grants; only Edge Functions using the service role read or write them, as with existing tables.

## Profile (new: `profiles`)

A person known to the group across tournaments.

| Field          | Type      | Rules                                                             |
| -------------- | --------- | ----------------------------------------------------------------- |
| `id`           | UUID      | Primary identifier                                                |
| `display_name` | string    | Trimmed, 1-40 characters. Not unique: two people may share a name |
| `created_at`   | timestamp | Set on creation                                                   |

Indexed on `lower(display_name)` for search. Statistics (tournaments attended, wins, total points) are derived, not stored.

## Tournament (existing: `game_nights`)

Existing lifecycle (`setup`, `active`, `completed`). Now also owns events, team sets, and score entries. New columns set at creation and never updated: `team_mode` (`fixed` or `random`, default `random`) and `team_name_mode` (`manual` or `random`, default `random`); existing rows take the defaults. Also new: `wifi_ssid`, `wifi_password`, and `wifi_security` (nullable; returned to viewers, which relies on LAN-only hosting), `admin_participant_id` (nullable), the admin's own player once they check in from the admin device, and `team_naming_seconds` (default 45), the length of a naming vote. Check-in is allowed in `setup` and `active`.

## Tournament player (existing: `participants`, extended)

A profile's participation in one tournament.

| Field                                               | Type                | Rules                                                                                                                                                                            |
| --------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `game_night_id`, `display_name`, `created_at` | existing            | `display_name` is copied from the profile at check-in                                                                                                                            |
| `profile_id`                                        | UUID                | Required after backfill; references `profiles`                                                                                                                                   |
| `player_token_hash`                                 | string, nullable    | SHA-256 of the device token, supplied by the device at check-in; null when released or never claimed. A repeat check-in with the same hash succeeds; a different hash is refused |
| `checked_in_at`                                     | timestamp, nullable | Set at check-in                                                                                                                                                                  |
| `removed_at`                                        | timestamp, nullable | Set when the admin removes the player; score entries remain                                                                                                                      |
| `score`                                             | integer             | Cached total maintained by trigger from `score_entries`; never written directly                                                                                                  |
| `team_id`                                           | UUID, nullable      | Retired; no longer read or written                                                                                                                                               |

**Rules**:

- Unique `(game_night_id, profile_id)`: a profile has one player row per tournament. A second claim while `player_token_hash` is set is rejected; after release, the same row is re-claimed with a new token.
- The existing unique name index per tournament is dropped, because two profiles may share a name.
- Removed players are excluded from event rosters and active standings but remain in completed results if they hold score entries.

## Score entry (new: `score_entries`)

Append-only record of every score change.

| Field            | Type             | Rules                                                                      |
| ---------------- | ---------------- | -------------------------------------------------------------------------- |
| `id`             | UUID             | Primary identifier                                                         |
| `game_night_id`  | UUID             | Required                                                                   |
| `participant_id` | UUID             | Required; same tournament                                                  |
| `source`         | enum             | `event`, `admin`, or `legacy`                                              |
| `event_id`       | UUID, nullable   | Required when `source = event`; null otherwise                             |
| `delta`          | integer          | Non-zero for `admin`; may be zero for `event` so participation is recorded |
| `reason`         | string, nullable | Required for `admin` (1-120 characters)                                    |
| `created_at`     | timestamp        | Set on insert                                                              |

**Rules**:

- Insert only. No update or delete grants, including for corrections.
- At most one `event` entry per `(event_id, participant_id)`.
- An insert trigger adds `delta` to `participants.score` and sends the tournament's change notification.
- Inserts are rejected when the tournament is completed.

## Event (new: `events`)

One use of an event type in a tournament.

| Field                       | Type                | Rules                                                                                  |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------------- |
| `id`                        | UUID                | Primary identifier                                                                     |
| `game_night_id`             | UUID                | Required                                                                               |
| `type_key`                  | string              | Key of a registered event type; kept even if the type is later removed                 |
| `title`                     | string              | 1-60 characters; defaults to the event type's name                                     |
| `position`                  | integer             | Order within the tournament                                                            |
| `status`                    | enum                | `pending`, `forming`, `active`, `finished`, `cancelled`                                |
| `allow_late_join`           | boolean             | Defaults from the event type                                                           |
| `team_set_id`               | UUID, nullable      | The team set this event uses; null for events without teams and until teams are formed |
| `config`                    | JSON                | Options validated by the event type                                                    |
| `state`                     | JSON                | Owned by the event type; never returned unprojected                                    |
| `version`                   | integer             | Incremented on every state change                                                      |
| `results`                   | JSON, nullable      | Set at finish: per-player points and, for team events, per-team points for this event  |
| `host_participant_id`       | UUID, nullable      | The player hosting this event; null means the tournament admin hosts                   |
| `host_offer_participant_id` | UUID, nullable      | A player who has been offered the host role and not yet answered                       |
| `excluded_participant_ids`  | UUID array          | Players the host has left out while the event is `pending`                             |
| `admin_opted_in`            | boolean             | Whether the admin's own player is on the roster                                        |
| `barred_participant_ids`    | UUID array          | Players who hosted an event whose host may not play; they cannot join its roster       |
| `wake_at`                   | timestamp, nullable | Copy of the plugin's `wakeAt`, so clients know when to call `tick`                     |
| `started_at`, `finished_at` | timestamp, nullable |                                                                                        |

**State transitions**: `pending → forming → active → finished`; `pending → active` directly for events without teams and for fixed-team events whose teams already exist and have no unplaced players; `pending`, `forming`, or `active → cancelled`. `forming` covers team placement and the naming vote; the event type's `init` runs on entry to `active`. `finished` and `cancelled` are terminal.

**Rules**:

- A partial unique index allows at most one `forming` or `active` event per tournament.
- Host fields are cleared when the event becomes `finished` or `cancelled`; the last host is kept in `results` for display.
- State is read and written only while holding the event's row lock inside one database transaction, which also checks the caller is the current host or a roster player.
- Options, late-join flag, team count, and roster are editable only while `pending` (roster additions also while `active` when late join is enabled).
- Events can be started only when the tournament is `active`.

## Event player (new: `event_players`)

| Field            | Type           | Rules                                                           |
| ---------------- | -------------- | --------------------------------------------------------------- |
| `event_id`       | UUID           | Part of primary key                                             |
| `participant_id` | UUID           | Part of primary key; same tournament as the event               |
| `team_id`        | UUID, nullable | The player's team in this event's team set                      |
| `joined_late`    | boolean        | True when added after start                                     |
| `has_device`     | boolean        | False for players added by the admin who never claimed a device |

While an event is `pending`, the roster is implicit: every checked-in, non-removed player except those listed in the event's exclusions and except the admin's own player unless opted in. Rows are written when the event starts and for each late join.

## Team set (new: `team_sets`)

One formation of teams. A random-team tournament has one per team event; a fixed-team tournament has exactly one, created at its first team event.

| Field             | Type                | Rules                                                                                                                       |
| ----------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `id`              | UUID                | Primary identifier                                                                                                          |
| `game_night_id`   | UUID                | Required                                                                                                                    |
| `stage`           | enum                | `draft` (host is arranging teams; hidden from players), `naming` (membership locked, vote open), `ready` (every team named) |
| `naming_deadline` | timestamp, nullable | When an open vote closes automatically                                                                                      |
| `created_at`      | timestamp           |                                                                                                                             |

With `team_mode = fixed` a tournament has at most one team set; the forming function reuses the existing set instead of creating another.

## Team (new: `set_teams`)

| Field         | Type             | Rules                                                                                             |
| ------------- | ---------------- | ------------------------------------------------------------------------------------------------- |
| `id`          | UUID             | Primary identifier                                                                                |
| `team_set_id` | UUID             | Required                                                                                          |
| `position`    | integer          | Order; the placeholder name is "Team {position + 1}" while naming is open                         |
| `name`        | string, nullable | Trimmed, 1-40 characters; unique within the tournament without regard to case; null until decided |

Each team also carries its tournament's `game_night_id` so that names can be kept unique across the tournament. Teams have no maximum size. Every team in a set must have at least one member before an event using it can begin.

## Team member (new: `set_team_members`)

| Field            | Type | Rules                                                   |
| ---------------- | ---- | ------------------------------------------------------- |
| `team_set_id`    | UUID | Part of primary key                                     |
| `participant_id` | UUID | Part of primary key, so a player is on one team per set |
| `team_id`        | UUID | Team in the same set                                    |

Members can be moved freely while the set is at stage `draft`. After that, rows can only be inserted (late arrivals), never moved or deleted.

## Team name option (new: `team_name_options`)

| Field          | Type           | Rules                                                                   |
| -------------- | -------------- | ----------------------------------------------------------------------- |
| `id`           | UUID           | Primary identifier                                                      |
| `team_id`      | UUID           | Required                                                                |
| `name`         | string         | Trimmed, 1-40 characters; unique within the team without regard to case |
| `submitted_by` | UUID, nullable | Participant on that team; null for generated options                    |

Limited to 8 options per team. Inserts are accepted only at stage `naming`.

## Team name ballot (new: `team_name_ballots`)

| Field            | Type                | Rules                                                             |
| ---------------- | ------------------- | ----------------------------------------------------------------- |
| `team_id`        | UUID                | Part of primary key                                               |
| `participant_id` | UUID                | Part of primary key; must be a member of the team                 |
| `ranking`        | UUID array          | Ordered option ids for this team, no repeats, at least one        |
| `locked_in_at`   | timestamp, nullable | Set when the member locks in; the ballot cannot change afterwards |
| `updated_at`     | timestamp           | Latest ballot replaces the earlier one                            |

Closing a vote runs instant-runoff counting per team inside one database function, writes each `name`, and sets the stage to `ready`. Ties are broken with database randomness; a team without options or ballots, or whose winner collides with another team's name, takes a generated name.

## Retired structures

- `teams` and `participants.team_id`: no longer read or written. Left in place by this migration; removal is a later cleanup.
- `challenge_rounds`: historic rows are kept; the timed-challenge event stores its rounds in event state.
- `challenges`: unchanged and still the catalogue the timed-challenge event draws from.

## Migration and compatibility guidance

Each delivery increment has its own additive migration file (`006` foundations, then one per later increment that changes the schema), so an increment can be deployed without editing a migration that has already been applied. The foundations migration runs in one transaction:

1. Create `profiles`; insert one per distinct `lower(btrim(display_name))` across existing participants, keeping the earliest spelling.
2. Add the new `participants` columns; set `profile_id` from the matching profile; then make it required.
3. Create `score_entries`; insert one `legacy` entry per participant with a non-zero score. Create the total-maintaining trigger afterwards so backfill does not double-count.
4. Add `team_mode` and `team_name_mode` to `game_nights`. Create `events`, `event_players`, `team_sets`, `set_teams`, `set_team_members`, `team_name_options`, and `team_name_ballots` with constraints and notification triggers.
5. Change the existing `apply_score_delta` function to insert a score entry rather than update the total, so scores recorded through the old screens before they are retired stay consistent with the ledger.
6. Drop the per-tournament unique name index; add the unique `(game_night_id, profile_id)` index.

Tournaments in `setup` or `active` at deploy time keep their players and scores; their unfinished challenge rounds and tournament-wide teams are no longer shown. Deploy between game nights. Rollback is restoring the previous function and frontend builds; the added tables and columns can remain.
