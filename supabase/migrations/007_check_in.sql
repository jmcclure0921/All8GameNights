-- Increment 2: check-in by device token, move requests, away, removal, restore, profile
-- switch, and profile statistics for the check-in picker. Additive only.

-- Statistics shown beside each profile at check-in so same-named profiles can be told
-- apart. Only completed tournaments count; a tournament nobody scored in has no winner.
create or replace view public.profile_stats
with (security_invoker = true)
as
with completed as (
  select participant.profile_id, participant.game_night_id, participant.score,
    max(participant.score) over (partition by participant.game_night_id) as top_score
  from public.participants as participant
  join public.game_nights as night on night.id = participant.game_night_id
  where night.status = 'completed' and participant.removed_at is null
)
select profile.id as profile_id,
  count(distinct completed.game_night_id)::integer as tournaments_attended,
  count(distinct completed.game_night_id) filter (
    where completed.top_score > 0 and completed.score = completed.top_score
  )::integer as wins
from public.profiles as profile
left join completed on completed.profile_id = profile.id
group by profile.id;

revoke all on public.profile_stats from anon, authenticated;
grant select on public.profile_stats to service_role;

-- Profile search for the check-in screen: at most ten, never anonymised profiles.
create or replace function public.search_profiles(p_game_night_id uuid, p_query text)
returns table (
  id uuid,
  display_name text,
  tournaments_attended integer,
  wins integer,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  with matches as (
    select profile.id, profile.display_name, stats.tournaments_attended, stats.wins,
      case
        when participant.removed_at is not null then 'removed'
        when participant.id is not null then 'checked_in'
        else 'available'
      end as status,
      lower(profile.display_name) like replace(replace(replace(lower(btrim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') || '%' as prefix
    from public.profiles as profile
    join public.profile_stats as stats on stats.profile_id = profile.id
    left join public.participants as participant
      on participant.profile_id = profile.id and participant.game_night_id = p_game_night_id
    where profile.anonymised_at is null
      and lower(profile.display_name) like '%' || replace(replace(replace(lower(btrim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  )
  select matches.id, matches.display_name, matches.tournaments_attended, matches.wins, matches.status
  from matches
  order by matches.prefix desc, matches.tournaments_attended desc, lower(matches.display_name), matches.id
  limit 10;
$$;
revoke all on function public.search_profiles(uuid, text) from public, anon, authenticated;
grant execute on function public.search_profiles(uuid, text) to service_role;

-- Atomic, idempotent check-in. The device's token hash identifies the request: a retry
-- after a lost reply finds the participant by token first and returns it unchanged, so a
-- retried new-profile check-in never creates a second profile. The tournament row lock
-- serialises simultaneous check-ins, so exactly one of two devices claiming one profile
-- succeeds.
create or replace function public.check_in_player(
  p_game_night_id uuid,
  p_profile_id uuid,
  p_display_name text,
  p_token_hash text
)
returns public.participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
  v_profile public.profiles;
begin
  perform 1 from public.game_nights where id = p_game_night_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NIGHT_NOT_FOUND';
  end if;

  select * into v_participant from public.participants
  where game_night_id = p_game_night_id and player_token_hash = p_token_hash;
  if found then
    if v_participant.removed_at is not null then
      raise exception using errcode = '22023', message = 'PROFILE_REMOVED';
    end if;
    if (p_profile_id is not null and v_participant.profile_id <> p_profile_id)
      or (p_profile_id is null and lower(v_participant.display_name) <> lower(btrim(p_display_name))) then
      raise exception using errcode = '22023', message = 'DEVICE_ALREADY_CHECKED_IN';
    end if;
    return v_participant;
  end if;

  if exists (
    select 1 from public.game_nights where id = p_game_night_id and status = 'completed'
  ) then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;

  if p_profile_id is not null then
    select * into v_profile from public.profiles
    where id = p_profile_id and anonymised_at is null;
    if not found then
      raise exception using errcode = 'P0002', message = 'PROFILE_NOT_FOUND';
    end if;

    select * into v_participant from public.participants
    where game_night_id = p_game_night_id and profile_id = p_profile_id
    for update;
    if found then
      if v_participant.removed_at is not null then
        raise exception using errcode = '22023', message = 'PROFILE_REMOVED';
      end if;
      if v_participant.player_token_hash is not null then
        raise exception using errcode = '22023', message = 'PROFILE_ALREADY_CHECKED_IN';
      end if;
      -- A player added without a device, or released: this device takes them over.
      update public.participants
      set player_token_hash = p_token_hash,
          pending_token_hash = null,
          checked_in_at = coalesce(checked_in_at, now())
      where id = v_participant.id
      returning * into v_participant;
      return v_participant;
    end if;
  else
    insert into public.profiles (display_name) values (btrim(p_display_name))
    returning * into v_profile;
  end if;

  insert into public.participants (
    game_night_id, profile_id, display_name, player_token_hash, checked_in_at
  )
  values (p_game_night_id, v_profile.id, v_profile.display_name, p_token_hash, now())
  returning * into v_participant;
  return v_participant;
end;
$$;
revoke all on function public.check_in_player(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.check_in_player(uuid, uuid, text, text) to service_role;

-- A device asks to take over a player who is checked in on another device.
create or replace function public.request_player_move(
  p_game_night_id uuid,
  p_profile_id uuid,
  p_token_hash text
)
returns public.participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
begin
  perform 1 from public.game_nights
  where id = p_game_night_id and status in ('setup', 'active')
  for update;
  if not found then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;

  select * into v_participant from public.participants
  where game_night_id = p_game_night_id and profile_id = p_profile_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PARTICIPANT_NOT_FOUND';
  end if;
  if v_participant.removed_at is not null then
    raise exception using errcode = '22023', message = 'PROFILE_REMOVED';
  end if;
  if v_participant.player_token_hash = p_token_hash then
    return v_participant;
  end if;
  if exists (
    select 1 from public.participants
    where game_night_id = p_game_night_id and player_token_hash = p_token_hash
  ) then
    raise exception using errcode = '22023', message = 'DEVICE_ALREADY_CHECKED_IN';
  end if;

  update public.participants set pending_token_hash = p_token_hash
  where id = v_participant.id
  returning * into v_participant;
  return v_participant;
end;
$$;
revoke all on function public.request_player_move(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_player_move(uuid, uuid, text) to service_role;

-- The admin approves or denies a pending move. Approving keeps the player row, so points,
-- team, and event place stay with the player; the old device's token stops working.
create or replace function public.resolve_player_move(
  p_game_night_id uuid,
  p_participant_id uuid,
  p_approve boolean
)
returns public.participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
begin
  perform 1 from public.game_nights where id = p_game_night_id for update;
  select * into v_participant from public.participants
  where id = p_participant_id and game_night_id = p_game_night_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PARTICIPANT_NOT_FOUND';
  end if;
  if v_participant.pending_token_hash is null then
    raise exception using errcode = '22023', message = 'NO_MOVE_REQUEST';
  end if;
  if p_approve then
    if exists (
      select 1 from public.participants
      where game_night_id = p_game_night_id
        and player_token_hash = v_participant.pending_token_hash
        and id <> p_participant_id
    ) then
      update public.participants set pending_token_hash = null where id = p_participant_id;
      raise exception using errcode = '22023', message = 'DEVICE_ALREADY_CHECKED_IN';
    end if;
    update public.participants
    set player_token_hash = pending_token_hash, pending_token_hash = null
    where id = p_participant_id
    returning * into v_participant;
  else
    update public.participants set pending_token_hash = null
    where id = p_participant_id
    returning * into v_participant;
  end if;
  return v_participant;
end;
$$;
revoke all on function public.resolve_player_move(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.resolve_player_move(uuid, uuid, boolean) to service_role;

-- "Not me": a player undoes their own check-in until they have played. The player row is
-- removed; a profile left with no participation anywhere is removed too, since it was
-- only just created by mistake.
create or replace function public.undo_check_in(p_game_night_id uuid, p_participant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
begin
  perform 1 from public.game_nights
  where id = p_game_night_id and status in ('setup', 'active')
  for update;
  if not found then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;
  select * into v_participant from public.participants
  where id = p_participant_id and game_night_id = p_game_night_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PARTICIPANT_NOT_FOUND';
  end if;
  if v_participant.has_played or v_participant.score <> 0 then
    raise exception using errcode = '22023', message = 'ALREADY_PLAYED';
  end if;
  delete from public.participants where id = p_participant_id;
  delete from public.profiles as profile
  where profile.id = v_participant.profile_id
    and not exists (select 1 from public.participants where profile_id = profile.id);
end;
$$;
revoke all on function public.undo_check_in(uuid, uuid) from public, anon, authenticated;
grant execute on function public.undo_check_in(uuid, uuid) to service_role;

-- Roster changes by the admin (and away by the player themselves).
create or replace function public.update_roster_player(
  p_game_night_id uuid,
  p_participant_id uuid,
  p_action text,
  p_profile_id uuid default null
)
returns public.participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant public.participants;
  v_profile public.profiles;
begin
  perform 1 from public.game_nights
  where id = p_game_night_id and status in ('setup', 'active')
  for update;
  if not found then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;
  select * into v_participant from public.participants
  where id = p_participant_id and game_night_id = p_game_night_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PARTICIPANT_NOT_FOUND';
  end if;

  if p_action = 'away' then
    update public.participants set away_at = coalesce(away_at, now())
    where id = p_participant_id returning * into v_participant;
  elsif p_action = 'back' then
    update public.participants set away_at = null
    where id = p_participant_id returning * into v_participant;
  elsif p_action = 'release' then
    update public.participants set player_token_hash = null, pending_token_hash = null
    where id = p_participant_id returning * into v_participant;
  elsif p_action = 'remove' then
    update public.participants
    set removed_at = coalesce(removed_at, now()), pending_token_hash = null
    where id = p_participant_id returning * into v_participant;
  elsif p_action = 'restore' then
    update public.participants set removed_at = null
    where id = p_participant_id returning * into v_participant;
  elsif p_action = 'profile' then
    select * into v_profile from public.profiles
    where id = p_profile_id and anonymised_at is null;
    if not found then
      raise exception using errcode = 'P0002', message = 'PROFILE_NOT_FOUND';
    end if;
    if exists (
      select 1 from public.participants
      where game_night_id = p_game_night_id and profile_id = p_profile_id
        and id <> p_participant_id
    ) then
      raise exception using errcode = '22023', message = 'PROFILE_ALREADY_CHECKED_IN';
    end if;
    update public.participants
    set profile_id = v_profile.id, display_name = v_profile.display_name
    where id = p_participant_id returning * into v_participant;
  else
    raise exception using errcode = '22023', message = 'INVALID_ROSTER_ACTION';
  end if;
  return v_participant;
end;
$$;
revoke all on function public.update_roster_player(uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.update_roster_player(uuid, uuid, text, uuid) to service_role;

-- Removing or anonymising profiles (organiser and admin tools).
create or replace function public.delete_unused_profile(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PROFILE_NOT_FOUND';
  end if;
  if exists (select 1 from public.participants where profile_id = p_profile_id) then
    raise exception using errcode = '22023', message = 'PROFILE_HAS_HISTORY';
  end if;
  delete from public.profiles where id = p_profile_id;
end;
$$;
revoke all on function public.delete_unused_profile(uuid) from public, anon, authenticated;
grant execute on function public.delete_unused_profile(uuid) to service_role;
