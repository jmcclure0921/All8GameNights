-- Increment 4 of the modular tournament platform: a tournament is a list of events. Each
-- event has a type whose rules live in the Edge Functions; its state is stored here and
-- changed only under the event's row lock. The timed challenge and the free-form teams are
-- retired: their functions and live-update triggers go, their tables stay in place.
-- Additive only: completed results are untouched.

create table public.events (
  id uuid primary key default gen_random_uuid(),
  game_night_id uuid not null references public.game_nights (id) on delete cascade,
  type_key text not null check (type_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(type_key) <= 60),
  title text not null check (title = btrim(title) and char_length(title) between 1 and 60),
  position integer not null default 0,
  version integer not null default 0 check (version >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'forming', 'active', 'finished', 'cancelled')),
  allow_late_join boolean not null,
  config jsonb not null default '{}'::jsonb,
  setup jsonb,
  state jsonb,
  results jsonb,
  team_set_id uuid,
  excluded_participant_ids uuid[] not null default '{}',
  barred_participant_ids uuid[] not null default '{}',
  host_participant_id uuid,
  host_offer_participant_id uuid,
  wake_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (game_night_id, id),
  constraint events_host
    foreign key (game_night_id, host_participant_id)
    references public.participants (game_night_id, id)
    on delete set null (host_participant_id),
  constraint events_host_offer
    foreign key (game_night_id, host_offer_participant_id)
    references public.participants (game_night_id, id)
    on delete set null (host_offer_participant_id),
  constraint events_started
    check ((status in ('pending')) = (started_at is null) or status = 'cancelled'),
  constraint events_finished
    check ((status = 'finished') = (finished_at is not null and results is not null)),
  constraint events_live_state
    check (status not in ('active', 'finished') or state is not null),
  constraint events_ended_hosts
    check (
      status not in ('finished', 'cancelled')
      or (host_participant_id is null and host_offer_participant_id is null and wake_at is null)
    )
);

-- At most one event is being formed or played in a tournament at a time.
create unique index events_one_live_per_tournament
  on public.events (game_night_id)
  where status in ('forming', 'active');
create index events_by_tournament on public.events (game_night_id, position, created_at);

create table public.event_players (
  event_id uuid not null,
  game_night_id uuid not null,
  participant_id uuid not null,
  team_id uuid,
  joined_late boolean not null default false,
  left_at timestamptz,
  barred boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (event_id, participant_id),
  constraint event_players_event
    foreign key (game_night_id, event_id)
    references public.events (game_night_id, id)
    on delete cascade,
  constraint event_players_participant
    foreign key (game_night_id, participant_id)
    references public.participants (game_night_id, id)
    on delete cascade,
  constraint event_players_barred_left
    check (not barred or left_at is not null)
);
create index event_players_by_participant on public.event_players (participant_id);

alter table public.events enable row level security;
alter table public.event_players enable row level security;
revoke all on public.events, public.event_players from public, anon, authenticated;
grant all on public.events, public.event_players to service_role;

-- Event score entries now refer to a real event.
alter table public.score_entries
  add constraint score_entries_event
    foreign key (event_id) references public.events (id) on delete cascade;

-- Finishing an event: one score entry per player who took part and was not barred, the
-- results stored, the host fields cleared. Called by the engine inside the transaction
-- that holds the event's row lock. p_entries is [{ participantId, points, possible }].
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
  if v_event.status <> 'active' then
    raise exception using errcode = '55000', message = 'INVALID_STATE_TRANSITION';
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

-- A tournament cannot be completed while an event is being formed or played. The retired
-- challenge timers are no longer touched.
create or replace function public.complete_game_night(p_game_night_id uuid)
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
    where game_night_id = p_game_night_id and status in ('forming', 'active')
  ) then
    raise exception using errcode = '55000', message = 'EVENT_ACTIVE';
  end if;
  update public.game_nights
  set status = 'completed', started_at = coalesce(started_at, now()), completed_at = now()
  where id = p_game_night_id returning * into v_night;
  return v_night;
end;
$$;
revoke all on function public.complete_game_night(uuid) from public, anon, authenticated;
grant execute on function public.complete_game_night(uuid) to service_role;

-- Live updates: sent only by the server on a private channel. A change to the tournament,
-- its players, or its event list asks every screen to refetch the snapshot. Changes to an
-- event's own state are announced by the engine with the event's id and version instead.
create or replace function public.notify_tournament(p_game_night_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share_code_hash text;
begin
  select share_code_hash into v_share_code_hash
  from public.game_nights where id = p_game_night_id;
  if v_share_code_hash is not null then
    perform realtime.send(
      jsonb_build_object('scope', 'all'),
      'state_changed',
      'game-night:' || v_share_code_hash,
      true
    );
  end if;
end;
$$;
revoke all on function public.notify_tournament(uuid) from public, anon, authenticated;

create or replace function public.broadcast_game_night_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  if tg_table_name = 'game_nights' then
    perform public.notify_tournament(v_row.id);
  else
    perform public.notify_tournament(v_row.game_night_id);
  end if;
  return null;
end;
$$;
revoke all on function public.broadcast_game_night_change() from public, anon, authenticated;

-- Event rows: anything but the engine's own state, version, and wake time changes what the
-- snapshot shows.
create or replace function public.broadcast_event_list_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
    and (to_jsonb(new) - array['state', 'version', 'wake_at'])
      = (to_jsonb(old) - array['state', 'version', 'wake_at']) then
    return null;
  end if;
  perform public.notify_tournament(
    case when tg_op = 'DELETE' then old.game_night_id else new.game_night_id end
  );
  return null;
end;
$$;
revoke all on function public.broadcast_event_list_change() from public, anon, authenticated;

create trigger events_broadcast_change
  after insert or update or delete on public.events
  for each row execute function public.broadcast_event_list_change();
create trigger event_players_broadcast_change
  after insert or update on public.event_players
  for each row execute function public.broadcast_game_night_change();

-- Retired: the timed challenge and the free-form teams. Their tables stay in place for a
-- later event specification; nothing reads or writes them any more.
drop trigger if exists challenge_rounds_broadcast_change on public.challenge_rounds;
drop trigger if exists teams_broadcast_change on public.teams;
drop function if exists public.broadcast_game_night_team_change();
drop function if exists public.draw_unused_challenge(uuid, text);
drop function if exists public.draw_unused_challenge(uuid, uuid, text);
drop function if exists public.apply_timer_action(uuid, uuid, text, integer);
drop function if exists public.remove_game_night_team(uuid, uuid);
drop function if exists public.randomize_game_night_teams(uuid);
drop function if exists public.generate_game_night_teams(uuid, text[]);

-- Screens join the private channel with the publishable key. They may receive the
-- tournament's broadcasts; no policy lets them send, so only the server can.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $policy$
      create policy "game night screens receive broadcasts"
      on realtime.messages
      for select
      to anon, authenticated
      using (realtime.topic() like 'game-night:%' and extension = 'broadcast')
    $policy$;
  end if;
end;
$$;
