# Data Model: Modular Tournament Platform

All new tables have row-level security enabled with no anonymous or authenticated grants; only Edge Functions read or write them, as with existing tables. Secrets (tokens, PINs) are stored only as hashes.

## Site settings (new: `site_settings`, single row)

| Field                | Type   | Rules                                                                   |
| -------------------- | ------ | ----------------------------------------------------------------------- |
| `organiser_pin_hash` | string | Seeded from server configuration at start-up; never set through the app |

## Profile (new: `profiles`)

| Field           | Type                | Rules                                                                              |
| --------------- | ------------------- | ---------------------------------------------------------------------------------- |
| `id`            | UUID                | Primary identifier                                                                 |
| `display_name`  | string              | Trimmed, 1-40 characters; not unique                                               |
| `anonymised_at` | timestamp, nullable | When set, the name is "Former player" and the profile is never offered at check-in |
| `created_at`    | timestamp           |                                                                                    |

Indexed on `lower(display_name)`. Statistics are derived. A profile can be deleted only when no participant row refers to it.

## Tournament (existing: `game_nights`, extended)

Lifecycle `setup`, `active`, `completed`; `completed → active` is allowed (reopen). New columns:

| Field                                         | Type             | Rules                                                        |
| --------------------------------------------- | ---------------- | ------------------------------------------------------------ |
| `team_mode`                                   | enum             | `fixed` or `random`; set at creation, never updated          |
| `team_name_mode`                              | enum             | `manual` or `random`; set at creation, never updated         |
| `admin_pin_hash`                              | string           | Required for new tournaments                                 |
| `team_naming_seconds`                         | integer          | Default 90                                                   |
| `wifi_ssid`, `wifi_password`, `wifi_security` | string, nullable | Returned to viewers; relies on LAN-only hosting              |
| `admin_participant_id`                        | UUID, nullable   | The admin's own player, once checked in from an admin device |
| `admin_sits_out`                              | boolean          | Default false; the admin's switch to not play                |

`host_token_hash` is superseded by `admin_devices` and kept only for tournaments created before this feature. Deleting a tournament cascades to everything it owns.

## Admin device (new: `admin_devices`)

| Field           | Type      | Rules                                                              |
| --------------- | --------- | ------------------------------------------------------------------ |
| `game_night_id` | UUID      | Part of primary key                                                |
| `token_hash`    | string    | Part of primary key; registered at creation or after a correct PIN |
| `created_at`    | timestamp |                                                                    |

## Tournament player (existing: `participants`, extended)

| Field                                               | Type                | Rules                                                                                                              |
| --------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`, `game_night_id`, `display_name`, `created_at` | existing            | `display_name` is copied from the profile and follows renames                                                      |
| `profile_id`                                        | UUID                | Required after backfill; changes only through the admin's switch-profile action                                    |
| `player_token_hash`                                 | string, nullable    | Supplied by the device; null when released or never claimed. Same hash again succeeds; a different hash is refused |
| `pending_token_hash`                                | string, nullable    | A device asking to take over this player; cleared on approve or deny                                               |
| `checked_in_at`                                     | timestamp, nullable |                                                                                                                    |
| `away_at`                                           | timestamp, nullable | Set while away                                                                                                     |
| `removed_at`                                        | timestamp, nullable | Set while removed; blocks check-in for this profile in this tournament                                             |
| `has_played`                                        | boolean             | True once on any started event's roster; disables self-undo                                                        |
| `score`                                             | integer             | Cached total maintained by trigger from `score_entries`                                                            |
| `team_id`                                           | UUID, nullable      | Retired                                                                                                            |

Unique `(game_night_id, profile_id)`. The per-tournament unique name index is dropped. `hasDevice` is derived from `player_token_hash`.

## Score entry (new: `score_entries`)

Append-only.

| Field                             | Type              | Rules                                                              |
| --------------------------------- | ----------------- | ------------------------------------------------------------------ |
| `id`                              | UUID              |                                                                    |
| `game_night_id`, `participant_id` | UUID              | Same tournament                                                    |
| `source`                          | enum              | `event`, `correction`, `admin`, or `legacy`                        |
| `event_id`                        | UUID, nullable    | Required for `event` and `correction`                              |
| `delta`                           | integer           | Non-zero for `admin` and `correction`; may be zero for `event`     |
| `possible`                        | integer, nullable | Set only for `event`; the most this player could have earned       |
| `reason`                          | string, nullable  | Required for `admin` (1-120 characters); optional for `correction` |
| `created_at`                      | timestamp         |                                                                    |

At most one `event` entry per `(event_id, participant_id)`. An insert trigger updates `participants.score` and notifies. Inserts are rejected for completed tournaments. Switching a player's profile changes no entries, because entries refer to the participant.

## Event (new: `events`)

| Field                       | Type                | Rules                                                                                           |
| --------------------------- | ------------------- | ----------------------------------------------------------------------------------------------- |
| `id`, `game_night_id`       | UUID                |                                                                                                 |
| `type_key`                  | string              | Kept even if the type is later withdrawn                                                        |
| `title`                     | string              | 1-60 characters                                                                                 |
| `position`                  | integer             | Order within the tournament                                                                     |
| `version`                   | integer             | Increases with every accepted change to the event; returned to clients                          |
| `status`                    | enum                | `pending`, `forming`, `active`, `finished`, `cancelled`                                         |
| `allow_late_join`           | boolean             | Defaults from the event type                                                                    |
| `config`                    | JSON                | Options validated by the event type                                                             |
| `setup`                     | JSON                | Owned by the event type; edited through its setup screen                                        |
| `state`                     | JSON                | Owned by the event type; never returned unprojected                                             |
| `results`                   | JSON, nullable      | Per-player points and possible, per-team points, and the last host, kept current by corrections |
| `team_set_id`               | UUID, nullable      | Null for individual events and until teams are formed                                           |
| `excluded_participant_ids`  | UUID array          | Players the host left out while `pending`                                                       |
| `barred_participant_ids`    | UUID array          | Players who hosted an event whose host may not play                                             |
| `host_participant_id`       | UUID, nullable      | Null means the tournament admin hosts                                                           |
| `host_offer_participant_id` | UUID, nullable      | A pending offer                                                                                 |
| `wake_at`                   | timestamp, nullable | Next moment something is due                                                                    |
| `started_at`, `finished_at` | timestamp, nullable |                                                                                                 |

**Transitions**: `pending → forming → active → finished`; `pending → active` for individual events and for fixed-team events whose teams exist; `pending`, `forming`, or `active → cancelled`; `active → tiebreak → finished`; `tiebreak → cancelled`. At most one `forming` or `active` event per tournament (partial unique index). State is written only under the event's row lock. Host fields are cleared when the event ends.

**Implicit roster while pending**: every checked-in player who is not away, removed, excluded, or barred; not without a device when an individual event needs phones; and not the admin's own player when the admin sits out or is hosting an event whose host may not play.

## Event player (new: `event_players`)

| Field                        | Type                | Rules                                                                                |
| ---------------------------- | ------------------- | ------------------------------------------------------------------------------------ |
| `event_id`, `participant_id` | UUID                | Primary key                                                                          |
| `team_id`                    | UUID, nullable      | Team in the event's team set                                                         |
| `joined_late`                | boolean             |                                                                                      |
| `left_at`                    | timestamp, nullable | Set when the player leaves mid-event; they still receive results                     |
| `barred`                     | boolean             | Left because they became host of an event whose host may not play; receives no entry |

## Team set, team, member (new: `team_sets`, `set_teams`, `set_team_members`)

`team_sets`: `id`, `game_night_id`, `stage` (`draft`, `naming`, `reveal`, `ready`), `naming_deadline`, `created_at`. Fixed mode has at most one set that has reached `ready`; a set discarded before `ready` is deleted.

`set_teams`: `id`, `team_set_id`, `game_night_id`, `position`, `name` (nullable until decided; 1-40 characters; unique without regard to case among sets in use in the tournament). No maximum size.

`set_team_members`: `(team_set_id, participant_id)` primary key, `team_id`. Rows may change freely at stage `draft`. At `ready` in fixed mode they may change only while no event is `forming` or `active`. Otherwise only inserts for late arrivals.

## Team name option and ballot (new: `team_name_options`, `team_name_ballots`)

`team_name_options`: `id`, `team_id`, `name` (unique within the team, without regard to case), `submitted_by` (null when generated). At most eight per team; inserts only at stage `naming`.

`team_name_ballots`: `(team_id, participant_id)` primary key, `ranking` (ordered option ids, no repeats, at least one), `locked_in_at` (nullable; once set the row cannot change), `updated_at`.

`count_team_names(team_set_id)` returns the instant-runoff rounds per team for the live standing. `close_team_naming` uses the same count, breaks ties at random, resolves clashes by taking the next-ranked option or a generated name, writes names, and moves the set to `reveal`.

## Library (new: `library_items`, `library_usage`, `library_pins`)

`library_items`: `id`, `type_key`, `data` (JSON validated by the event type), `archived_at` (nullable), `created_at`, `updated_at`. Indexed by `type_key`. Never deleted while usage refers to it.

`library_usage`: `item_id`, `event_id`, `game_night_id`, `used_at`. Written when an event finishes or is cancelled. Usage cascades with its tournament, so deleting a practice night also clears the "used" marks it created.

`library_files`: `id`, `type_key`, `kind` (`image`, `audio`, `video`), `mime`, `size`, `sha256`, `storage_path` (random), `created_at`. Unique on `(type_key, sha256)`. Referenced from item `data` as `{ "$file": id }`; unreferenced files are removed when the next file is uploaded for that type.

`library_pins`: `type_key` primary key, `pin_hash`. Managed by the organiser.

`library_sessions`: `token_hash` primary key, `scope` (`*` or a type key), `expires_at` (twelve hours).

## Tie-breakers

`events` gains `parent_event_id` (nullable; set on a tie-breaker run for another event), `role` (`event` or `tiebreaker`), and `tie` (JSON: reported groups and their outcomes). `events.status` gains `tiebreak` between `active` and `finished` (and `tiebreak → active` when the host goes back); the one-live-event rule counts a parent in `tiebreak` and its running child as one. Child events are not listed, write no score entries, and are deleted with their parent.

`game_nights` gains `winner_tiebreak` (JSON, nullable): the tied participants and the order reported, or that joint winners were recorded.

## Rate limits and logs

The existing `rate_limits` table gains device-id and per-tournament buckets. New `rejected_actions`: `at`, `game_night_id`, `route`, `code`, `actor_role`; no names, tokens, or payloads; pruned after thirty days.

## Retired structures

`teams`, `participants.team_id`, `challenge_rounds`, and `challenges` are no longer read or written by the platform. They are left in place for the later event specification that will reuse or drop them. `mutation_requests` continues to serve idempotency keys.

## Migration and compatibility guidance

One additive migration per delivery increment, so nothing already applied is edited. The foundations migration, in one transaction:

1. Create `site_settings`, `profiles`, `admin_devices`; insert one profile per distinct `lower(btrim(display_name))` among existing participants, keeping the earliest spelling.
2. Add the new `game_nights` and `participants` columns; set `profile_id`; make it required; swap the unique indexes.
3. Create `score_entries`; insert one `legacy` entry per participant with a non-zero score; then create the total-maintaining trigger so backfill is not double-counted.
4. For tournaments created before this feature, keep `host_token_hash` working as an admin credential; they have no admin PIN.

Later migrations add events, teams and voting, hosts, libraries, and Wi-Fi columns with their functions. Nothing is deployed for a real night until all are applied together with the first event type. Deploy between nights: a tournament in progress keeps its players and scores but loses its unfinished challenges and tournament-wide teams. Rollback is restoring the previous function and frontend builds; added tables and columns can remain.
