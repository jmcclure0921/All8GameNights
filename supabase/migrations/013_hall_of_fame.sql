-- Increment 10: the Hall of Fame. Views over completed tournaments, read only by the
-- leaderboard function. Additive only.
--
-- Rules (contracts/tournament-api.md, Hall of Fame):
--   * Only completed tournaments count, and only players who were not removed.
--   * A tournament in which nobody scored more than zero has no winner.
--   * Points earned are every ledger entry except pre-ledger (legacy) totals, so
--     corrections and admin adjustments count; points possible add up `possible` on event
--     entries only. Legacy results count toward wins and attendance only.
--   * Anonymised profiles keep their place in each tournament's results under their
--     anonymised name, but have no row in the all-time table or the event records.

create or replace view public.hall_tournament_players
with (security_invoker = true)
as
with players as (
  select night.id as game_night_id,
    night.completed_at,
    participant.id as participant_id,
    participant.profile_id,
    profile.display_name,
    profile.anonymised_at is not null as anonymised,
    participant.score,
    max(participant.score) over (partition by night.id) as top_score
  from public.game_nights as night
  join public.participants as participant on participant.game_night_id = night.id
  join public.profiles as profile on profile.id = participant.profile_id
  where night.status = 'completed' and participant.removed_at is null
)
select game_night_id, completed_at, participant_id, profile_id, display_name, anonymised,
  score, (top_score > 0 and score = top_score) as winner
from players;

create or replace view public.hall_all_time
with (security_invoker = true)
as
with ledger as (
  select entry.participant_id,
    coalesce(sum(entry.delta) filter (where entry.source <> 'legacy'), 0)::integer as earned,
    coalesce(sum(entry.possible) filter (where entry.source = 'event'), 0)::integer as possible
  from public.score_entries as entry
  group by entry.participant_id
)
select player.profile_id,
  min(player.display_name) as display_name,
  count(*) filter (where player.winner)::integer as wins,
  count(*)::integer as tournaments_attended,
  coalesce(sum(ledger.earned), 0)::integer as points_earned,
  coalesce(sum(ledger.possible), 0)::integer as points_possible
from public.hall_tournament_players as player
left join ledger on ledger.participant_id = player.participant_id
where not player.anonymised
group by player.profile_id;

-- Per event type: each profile's event results, with that event's corrections counted
-- toward points earned but never toward points possible.
create or replace view public.hall_event_records
with (security_invoker = true)
as
with per_event as (
  select event.type_key,
    entry.participant_id,
    entry.event_id,
    sum(entry.delta)::integer as earned,
    coalesce(sum(entry.possible) filter (where entry.source = 'event'), 0)::integer as possible,
    bool_or(entry.source = 'event') as played
  from public.score_entries as entry
  join public.events as event on event.id = entry.event_id
  where entry.source in ('event', 'correction')
  group by event.type_key, entry.participant_id, entry.event_id
)
select per_event.type_key,
  player.profile_id,
  min(player.display_name) as display_name,
  count(*) filter (where per_event.played)::integer as events_played,
  sum(per_event.earned)::integer as points_earned,
  sum(per_event.possible)::integer as points_possible
from per_event
join public.hall_tournament_players as player on player.participant_id = per_event.participant_id
where not player.anonymised
group by per_event.type_key, player.profile_id;

revoke all on public.hall_tournament_players, public.hall_all_time, public.hall_event_records
  from public, anon, authenticated;
grant select on public.hall_tournament_players, public.hall_all_time, public.hall_event_records
  to service_role;
