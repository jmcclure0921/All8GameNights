-- Increment 1 of the modular tournament platform: profiles, admin devices, device-bound
-- player identity, rate-limit buckets, and the rejected-action log. The organiser PIN is
-- read from the Edge Functions' environment (ORGANISER_PIN) and is not stored here.
-- Additive only: no existing table or column is dropped, and completed results are kept.

-- Profiles: a person known across tournaments.
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (
    display_name = btrim(display_name)
    and char_length(display_name) between 1 and 40
  ),
  anonymised_at timestamptz,
  created_at timestamptz not null default now()
);
create index profiles_lower_display_name on public.profiles (lower(display_name));

-- One profile per distinct historic name, keeping the earliest spelling.
insert into public.profiles (display_name, created_at)
select distinct on (lower(btrim(display_name)))
  btrim(display_name), created_at
from public.participants
order by lower(btrim(display_name)), created_at, id;

-- Tournament (game_nights) extensions.
alter table public.game_nights
  alter column host_token_hash drop not null,
  add column team_mode text check (team_mode in ('fixed', 'random')),
  add column team_name_mode text check (team_name_mode in ('manual', 'random')),
  add column admin_pin_hash text,
  add column team_naming_seconds integer not null default 90
    check (team_naming_seconds between 10 and 600),
  add column wifi_ssid text check (wifi_ssid is null or char_length(wifi_ssid) between 1 and 32),
  add column wifi_password text check (wifi_password is null or char_length(wifi_password) <= 63),
  add column wifi_security text check (wifi_security in ('WPA', 'WEP', 'nopass')),
  add column admin_participant_id uuid,
  add column admin_sits_out boolean not null default false,
  -- Tournaments created before this feature have a host token and no admin PIN; new ones
  -- have an admin PIN and both team modes.
  add constraint game_nights_credentials check (
    host_token_hash is not null
    or (admin_pin_hash is not null and team_mode is not null and team_name_mode is not null)
  );

create or replace function public.protect_tournament_modes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.team_mode is not null and new.team_mode is distinct from old.team_mode then
    raise exception using errcode = '22023', message = 'TEAM_MODE_IMMUTABLE';
  end if;
  if old.team_name_mode is not null and new.team_name_mode is distinct from old.team_name_mode then
    raise exception using errcode = '22023', message = 'TEAM_NAME_MODE_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger game_nights_protect_modes
  before update on public.game_nights
  for each row execute function public.protect_tournament_modes();

-- Admin devices: every device that created the tournament or entered the admin PIN.
create table public.admin_devices (
  game_night_id uuid not null references public.game_nights(id) on delete cascade,
  token_hash text not null check (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  primary key (game_night_id, token_hash)
);

-- Tournament player (participants) extensions.
alter table public.participants
  add column profile_id uuid references public.profiles(id),
  add column player_token_hash text check (player_token_hash ~ '^[a-f0-9]{64}$'),
  add column pending_token_hash text check (pending_token_hash ~ '^[a-f0-9]{64}$'),
  add column checked_in_at timestamptz,
  add column away_at timestamptz,
  add column removed_at timestamptz,
  add column has_played boolean not null default false;

update public.participants as participant
set profile_id = profile.id
from public.profiles as profile
where lower(profile.display_name) = lower(btrim(participant.display_name));

-- Existing players were on the roster, so they count as checked in (without a device).
update public.participants set checked_in_at = created_at where checked_in_at is null;

alter table public.participants alter column profile_id set not null;

drop index if exists public.participants_unique_night_name;
alter table public.participants
  add constraint participants_unique_night_profile unique (game_night_id, profile_id);
create unique index participants_unique_night_player_token
  on public.participants (game_night_id, player_token_hash)
  where player_token_hash is not null;
create index participants_profile on public.participants (profile_id);

alter table public.game_nights
  add constraint game_nights_admin_participant
    foreign key (id, admin_participant_id)
    references public.participants (game_night_id, id)
    on delete set null (admin_participant_id);

-- A participant's display name follows their profile.
create or replace function public.sync_profile_display_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.display_name is distinct from old.display_name then
    update public.participants
    set display_name = new.display_name
    where profile_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_profile_display_name() from public, anon, authenticated;

create trigger profiles_sync_display_name
  after update of display_name on public.profiles
  for each row execute function public.sync_profile_display_name();

-- Creating a tournament with its first admin device, atomically.
create or replace function public.create_tournament(
  p_share_code_hash text,
  p_admin_pin_hash text,
  p_admin_token_hash text,
  p_team_mode text,
  p_team_name_mode text
)
returns public.game_nights
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_night public.game_nights;
begin
  insert into public.game_nights (share_code_hash, admin_pin_hash, team_mode, team_name_mode)
  values (p_share_code_hash, p_admin_pin_hash, p_team_mode, p_team_name_mode)
  returning * into v_night;
  insert into public.admin_devices (game_night_id, token_hash)
  values (v_night.id, p_admin_token_hash);
  return v_night;
end;
$$;
revoke all on function public.create_tournament(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_tournament(text, text, text, text, text) to service_role;

-- Adding a player on someone's behalf (no device), by existing profile or new name.
create or replace function public.admin_add_participant(
  p_game_night_id uuid,
  p_profile_id uuid,
  p_display_name text
)
returns public.participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_participant public.participants;
begin
  perform 1 from public.game_nights
  where id = p_game_night_id and status in ('setup', 'active')
  for update;
  if not found then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;

  if p_profile_id is not null then
    select * into v_profile from public.profiles
    where id = p_profile_id and anonymised_at is null;
    if not found then
      raise exception using errcode = 'P0002', message = 'PROFILE_NOT_FOUND';
    end if;
  else
    insert into public.profiles (display_name) values (btrim(p_display_name))
    returning * into v_profile;
  end if;

  if exists (
    select 1 from public.participants
    where game_night_id = p_game_night_id and profile_id = v_profile.id
  ) then
    raise exception using errcode = '23505', message = 'PROFILE_ALREADY_CHECKED_IN';
  end if;

  insert into public.participants (game_night_id, profile_id, display_name, checked_in_at)
  values (p_game_night_id, v_profile.id, v_profile.display_name, now())
  returning * into v_participant;
  return v_participant;
end;
$$;
revoke all on function public.admin_add_participant(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_add_participant(uuid, uuid, text) to service_role;

-- Generic fixed-window rate limit on a caller-built bucket (device, tournament, or IP).
-- Returns whether the bucket is still within its limit. With p_peek it only reports, so
-- that PIN checks can refuse once the limit is reached while counting only wrong PINs.
create or replace function public.check_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer,
  p_peek boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket text;
  v_hits integer;
begin
  v_bucket := 'v2:' || encode(extensions.digest(p_bucket, 'sha256'), 'hex');

  if p_peek then
    select hits into v_hits from public.rate_limits
    where bucket = v_bucket and expires_at > now();
    return coalesce(v_hits, 0) < p_limit;
  end if;

  insert into public.rate_limits (bucket, hits, expires_at)
  values (v_bucket, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (bucket) do update
  set hits = case
        when public.rate_limits.expires_at <= now() then 1
        else public.rate_limits.hits + 1
      end,
      expires_at = case
        when public.rate_limits.expires_at <= now() then now() + make_interval(secs => p_window_seconds)
        else public.rate_limits.expires_at
      end
  returning hits into v_hits;

  delete from public.rate_limits where expires_at < now() - interval '1 day';
  return v_hits <= p_limit;
end;
$$;
revoke all on function public.check_rate_limit(text, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, integer, integer, boolean) to service_role;

-- Rejected and failed actions, without names, tokens, or payloads (FR-086).
create table public.rejected_actions (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  game_night_id uuid references public.game_nights(id) on delete set null,
  route text not null check (char_length(route) <= 200),
  code text not null check (char_length(code) <= 64),
  actor_role text not null
    check (actor_role in ('organiser', 'library', 'admin', 'host', 'player', 'viewer', 'unknown'))
);
create index rejected_actions_at on public.rejected_actions (at);

create or replace function public.log_rejected_action(
  p_game_night_id uuid,
  p_route text,
  p_code text,
  p_actor_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.rejected_actions (game_night_id, route, code, actor_role)
  values (p_game_night_id, left(p_route, 200), left(p_code, 64), p_actor_role);
  delete from public.rejected_actions where at < now() - interval '30 days';
end;
$$;
revoke all on function public.log_rejected_action(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.log_rejected_action(uuid, text, text, text) to service_role;

alter table public.profiles enable row level security;
alter table public.admin_devices enable row level security;
alter table public.rejected_actions enable row level security;

revoke all on public.profiles, public.admin_devices, public.rejected_actions
  from anon, authenticated;
grant all on public.profiles, public.admin_devices, public.rejected_actions
  to service_role;
