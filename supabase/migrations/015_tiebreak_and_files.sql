-- Increment 12: tie-breakers and library files. Additive only.

-- ---------------------------------------------------------------------------------------
-- Tie-breakers. An event whose results report an unresolved tie waits in `tiebreak` while
-- tie-breaker events (child events with role 'tiebreaker') settle each group. The tied
-- groups and their outcomes live in `tie`. A tournament tie is settled by a tie-breaker
-- event with no parent; its outcome is kept in game_nights.winner_tiebreak.

alter table public.events
  add column parent_event_id uuid,
  add column role text not null default 'event' check (role in ('event', 'tiebreaker')),
  add column tie jsonb,
  add constraint events_parent
    foreign key (game_night_id, parent_event_id)
    references public.events (game_night_id, id)
    on delete cascade,
  add constraint events_parent_is_tiebreaker
    check (parent_event_id is null or role = 'tiebreaker');

alter table public.events drop constraint events_status_check;
alter table public.events add constraint events_status_check
  check (status in ('pending', 'forming', 'active', 'tiebreak', 'finished', 'cancelled'));

alter table public.events drop constraint events_live_state;
alter table public.events add constraint events_live_state
  check (status not in ('active', 'tiebreak', 'finished') or state is not null);

alter table public.events add constraint events_tie
  check (status <> 'tiebreak' or tie is not null);

create index events_by_parent on public.events (parent_event_id) where parent_event_id is not null;

-- The one-live-event rule counts an event waiting on a tie-breaker, with its running
-- tie-breaker, as one: no other event may start meanwhile.
create unique index events_one_live_top_level
  on public.events (game_night_id)
  where status in ('forming', 'active', 'tiebreak') and parent_event_id is null;

alter table public.game_nights add column winner_tiebreak jsonb;

-- Finishing is also allowed from `tiebreak`, once every tied group is settled.
create or replace function public.finish_event(p_event_id uuid, p_results jsonb, p_entries jsonb)
returns public.events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_entry jsonb;
begin
  select * into v_event from public.events where id = p_event_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'EVENT_NOT_FOUND';
  end if;
  if v_event.status not in ('active', 'tiebreak') then
    raise exception using errcode = '55000', message = 'INVALID_STATE_TRANSITION';
  end if;
  -- A tie-breaker writes no score entries.
  if v_event.role = 'tiebreaker' and jsonb_array_length(coalesce(p_entries, '[]'::jsonb)) > 0 then
    raise exception using errcode = '22023', message = 'TIEBREAKER_SCORES';
  end if;
  for v_entry in select * from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) loop
    if not exists (
      select 1 from public.event_players
      where event_id = p_event_id
        and participant_id = (v_entry ->> 'participantId')::uuid
        and not barred
    ) then
      raise exception using errcode = '22023', message = 'NOT_AN_EVENT_PLAYER';
    end if;
    insert into public.score_entries (game_night_id, participant_id, source, event_id, delta, possible)
    values (
      v_event.game_night_id,
      (v_entry ->> 'participantId')::uuid,
      'event',
      p_event_id,
      (v_entry ->> 'points')::integer,
      (v_entry ->> 'possible')::integer
    );
  end loop;
  update public.events
  set status = 'finished',
      results = p_results,
      finished_at = now(),
      wake_at = null,
      host_participant_id = null,
      host_offer_participant_id = null,
      version = version + 1
  where id = p_event_id
  returning * into v_event;
  return v_event;
end;
$$;
revoke all on function public.finish_event(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.finish_event(uuid, jsonb, jsonb) to service_role;

-- Completing refuses while anything is live, including an event waiting on a tie-breaker
-- and a tournament tie-breaker, and records how a tie for the win was settled.
create or replace function public.complete_game_night(
  p_game_night_id uuid,
  p_winner_tiebreak jsonb
)
returns public.game_nights
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_night public.game_nights;
begin
  select * into v_night from public.game_nights
  where id = p_game_night_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NIGHT_NOT_FOUND';
  end if;
  if v_night.status = 'completed' then
    return v_night;
  end if;
  if not exists (select 1 from public.participants where game_night_id = p_game_night_id) then
    raise exception using errcode = '22023', message = 'EMPTY_ROSTER';
  end if;
  if exists (
    select 1 from public.events
    where game_night_id = p_game_night_id and status in ('forming', 'active', 'tiebreak')
  ) then
    raise exception using errcode = '55000', message = 'EVENT_ACTIVE';
  end if;
  update public.game_nights
  set status = 'completed', started_at = coalesce(started_at, now()), completed_at = now(),
      winner_tiebreak = p_winner_tiebreak
  where id = p_game_night_id returning * into v_night;
  return v_night;
end;
$$;
revoke all on function public.complete_game_night(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.complete_game_night(uuid, jsonb) to service_role;

-- The one-argument form stays for callers that have no tie to record.
create or replace function public.complete_game_night(p_game_night_id uuid)
returns public.game_nights
language sql
security definer
set search_path = ''
as $$
  select * from public.complete_game_night(p_game_night_id, null::jsonb);
$$;
revoke all on function public.complete_game_night(uuid) from public, anon, authenticated;
grant execute on function public.complete_game_night(uuid) to service_role;

-- Reopening forgets how the tie for the win was settled.
create or replace function public.reopen_game_night(p_game_night_id uuid)
returns public.game_nights
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_night public.game_nights;
begin
  select * into v_night from public.game_nights where id = p_game_night_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NIGHT_NOT_FOUND';
  end if;
  if v_night.status <> 'completed' then
    raise exception using errcode = '55000', message = 'NIGHT_NOT_COMPLETED';
  end if;
  update public.game_nights
  set status = 'active', started_at = coalesce(started_at, completed_at), completed_at = null,
      winner_tiebreak = null
  where id = p_game_night_id returning * into v_night;
  return v_night;
end;
$$;
revoke all on function public.reopen_game_night(uuid) from public, anon, authenticated;
grant execute on function public.reopen_game_night(uuid) to service_role;

-- Winners follow a settled tie: with a tie-breaker order, only the first place wins.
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
    max(participant.score) over (partition by night.id) as top_score,
    night.winner_tiebreak -> 'order' -> 0 as first_place
  from public.game_nights as night
  join public.participants as participant on participant.game_night_id = night.id
  join public.profiles as profile on profile.id = participant.profile_id
  where night.status = 'completed' and participant.removed_at is null
)
select game_night_id, completed_at, participant_id, profile_id, display_name, anonymised,
  score,
  (
    top_score > 0 and score = top_score
    and (first_place is null or first_place ? participant_id::text)
  ) as winner
from players;

-- ---------------------------------------------------------------------------------------
-- Library files: stored in a private bucket under random names, de-duplicated per event
-- type by content hash, referenced from item data as { "$file": id }.

create table public.library_files (
  id uuid primary key default gen_random_uuid(),
  type_key text not null check (type_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind text not null check (kind in ('image', 'audio', 'video')),
  mime text not null,
  size integer not null check (size > 0 and size <= 52428800),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  storage_path text not null unique,
  -- The last signed address handed out, reused while it stays valid long enough so
  -- clients see a stable address across refetches.
  signed_url text,
  signed_until timestamptz,
  created_at timestamptz not null default now(),
  unique (type_key, sha256)
);

alter table public.library_files enable row level security;
revoke all on public.library_files from public, anon, authenticated;
grant select, insert, update, delete on public.library_files to service_role;

-- The private bucket, where the storage service is installed (it is not in a bare database).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('library-files', 'library-files', false, 52428800)
    on conflict (id) do nothing;
  end if;
end
$$;
