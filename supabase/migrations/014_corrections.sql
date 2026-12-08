-- Increment 11: fixing mistakes. Corrections to a finished event's results, reopening a
-- completed tournament, and deleting a tournament with everything it owns. Additive only.

-- A correction adds `delta` to each listed player's total for a finished event, as one
-- `correction` ledger entry each. The tournament must be active (a completed tournament is
-- reopened first) and every player must have taken part in the event. Points possible are
-- never changed, and neither is the event's own stored result.
create or replace function public.add_event_correction(
  p_game_night_id uuid,
  p_event_id uuid,
  p_participant_ids uuid[],
  p_delta integer,
  p_reason text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_event_status text;
  v_count integer;
begin
  select status into v_status from public.game_nights where id = p_game_night_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NIGHT_NOT_FOUND';
  end if;
  if v_status <> 'active' then
    raise exception using errcode = '55000', message = 'NIGHT_NOT_ACTIVE';
  end if;
  select status into v_event_status from public.events
  where id = p_event_id and game_night_id = p_game_night_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'EVENT_NOT_FOUND';
  end if;
  if v_event_status <> 'finished' then
    raise exception using errcode = '55000', message = 'EVENT_NOT_FINISHED';
  end if;
  if p_delta = 0 or p_delta not between -10000 and 10000 then
    raise exception using errcode = '22023', message = 'INVALID_DELTA';
  end if;
  if coalesce(array_length(p_participant_ids, 1), 0) = 0 then
    raise exception using errcode = '22023', message = 'NOBODY_TO_CORRECT';
  end if;
  -- Only players who received a result from the event can have it corrected.
  if exists (
    select 1 from unnest(p_participant_ids) as wanted(id)
    where not exists (
      select 1 from public.score_entries as entry
      where entry.event_id = p_event_id and entry.source = 'event'
        and entry.participant_id = wanted.id
    )
  ) then
    raise exception using errcode = '22023', message = 'NOT_IN_EVENT';
  end if;
  insert into public.score_entries (game_night_id, participant_id, source, event_id, delta, reason)
  select p_game_night_id, wanted.id, 'correction', p_event_id, p_delta, nullif(btrim(p_reason), '')
  from (select distinct unnest(p_participant_ids) as id) as wanted;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.add_event_correction(uuid, uuid, uuid[], integer, text)
  from public, anon, authenticated;
grant execute on function public.add_event_correction(uuid, uuid, uuid[], integer, text)
  to service_role;

-- completed -> active. Scores, events, and players are kept; the Hall of Fame stops
-- listing the tournament until it is completed again.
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
  set status = 'active', started_at = coalesce(started_at, completed_at), completed_at = null
  where id = p_game_night_id returning * into v_night;
  return v_night;
end;
$$;
revoke all on function public.reopen_game_night(uuid) from public, anon, authenticated;
grant execute on function public.reopen_game_night(uuid) to service_role;

-- Deletes a tournament and, through its cascading foreign keys, everything it owns:
-- players, events, team sets, score entries, admin devices, idempotency records, and the
-- library usage it created. Profiles stay. Rejected-action log rows lose the link only.
create or replace function public.delete_game_night(p_game_night_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.game_nights where id = p_game_night_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NIGHT_NOT_FOUND';
  end if;
  update public.game_nights set admin_participant_id = null where id = p_game_night_id;
  delete from public.game_nights where id = p_game_night_id;
end;
$$;
revoke all on function public.delete_game_night(uuid) from public, anon, authenticated;
grant execute on function public.delete_game_night(uuid) to service_role;
