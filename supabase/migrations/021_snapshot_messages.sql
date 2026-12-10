-- Increment 17: fewer snapshot refetches. Additive only: no table or data changes.
--
-- A `{ scope: 'all' }` message makes every screen in the room fetch the whole snapshot.
-- Two things sent more of them than the changes called for:
--   1. An event row's change was announced unless only the engine's state, version and wake
--      time changed. The engine also records, on the same row, what each audience was last
--      sent and when (view_hashes, live_sent_*), so every live message about a running
--      event was followed by a snapshot refetch on every screen.
--   2. Each row changed announced itself, so a change touching many rows (an event starting
--      puts every player in it and marks them as having played; results update every
--      player's score) sent one message per row, though the screens refetch once.
--
-- Now an event row's change is announced only when a column the snapshot shows changed,
-- named in event_snapshot_columns(); an integration test requires every events column to be
-- either listed there or named as the engine's own, so a new column cannot be missed. And
-- a transaction announces a tournament at most once: the messages are delivered when it
-- commits, after every change it made.

create or replace function public.event_snapshot_columns()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'id', 'game_night_id', 'type_key', 'title', 'position', 'status', 'allow_late_join',
    'config', 'setup', 'results', 'team_set_id', 'excluded_participant_ids',
    'barred_participant_ids', 'host_participant_id', 'host_offer_participant_id',
    'created_at', 'started_at', 'finished_at', 'parent_event_id', 'role', 'tie'
  ]::text[]
$$;
revoke all on function public.event_snapshot_columns() from public, anon, authenticated;

create or replace function public.notify_tournament(p_game_night_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share_code_hash text;
  v_sent text := coalesce(current_setting('game_nights.notified', true), '');
begin
  if position(p_game_night_id::text in v_sent) > 0 then
    return;
  end if;
  perform set_config('game_nights.notified', v_sent || p_game_night_id::text || ',', true);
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

create or replace function public.broadcast_event_list_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shown text[] := public.event_snapshot_columns();
begin
  if tg_op = 'UPDATE'
    and (select jsonb_object_agg(key, value) from jsonb_each(to_jsonb(new)) where key = any(v_shown))
      = (select jsonb_object_agg(key, value) from jsonb_each(to_jsonb(old)) where key = any(v_shown))
  then
    return null;
  end if;
  perform public.notify_tournament(
    case when tg_op = 'DELETE' then old.game_night_id else new.game_night_id end
  );
  return null;
end;
$$;
revoke all on function public.broadcast_event_list_change() from public, anon, authenticated;
