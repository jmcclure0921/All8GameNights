-- The score ledger: every point a player has comes from an append-only score entry
-- (an event result, a correction to one, an admin adjustment, or a pre-ledger total), and
-- `participants.score` is a cached sum kept by a trigger. The open score endpoint and its
-- functions are retired.

create table public.score_entries (
  id uuid primary key default gen_random_uuid(),
  game_night_id uuid not null references public.game_nights (id) on delete cascade,
  participant_id uuid not null,
  source text not null check (source in ('event', 'correction', 'admin', 'legacy')),
  -- Events arrive in a later migration, which adds the foreign key.
  event_id uuid,
  delta integer not null check (delta between -1000000 and 1000000),
  possible integer check (possible >= 0),
  reason text,
  created_at timestamptz not null default now(),
  constraint score_entries_participant
    foreign key (game_night_id, participant_id)
    references public.participants (game_night_id, id)
    on delete cascade,
  constraint score_entries_event_link
    check ((source in ('event', 'correction')) = (event_id is not null)),
  constraint score_entries_non_zero
    check (source = 'event' or delta <> 0),
  constraint score_entries_possible
    check (possible is null or source = 'event'),
  constraint score_entries_reason
    check (
      case source
        when 'admin' then reason is not null and char_length(btrim(reason)) between 1 and 120
        when 'correction' then reason is null or char_length(btrim(reason)) between 1 and 120
        else reason is null
      end
    )
);

create unique index score_entries_one_result_per_event
  on public.score_entries (event_id, participant_id)
  where source = 'event';
create index score_entries_by_tournament
  on public.score_entries (game_night_id, created_at, id);
create index score_entries_by_participant
  on public.score_entries (participant_id);

alter table public.score_entries enable row level security;
revoke all on public.score_entries from public, anon, authenticated;
grant select, insert, delete on public.score_entries to service_role;

-- Backfill before the triggers exist, so existing totals are not counted twice and
-- completed tournaments (which refuse new entries) keep their results.
insert into public.score_entries (game_night_id, participant_id, source, delta, created_at)
select participant.game_night_id, participant.id, 'legacy', participant.score,
       coalesce(night.completed_at, night.started_at, participant.created_at)
from public.participants as participant
join public.game_nights as night on night.id = participant.game_night_id
where participant.score <> 0;

-- No entries are added once a tournament is completed.
create or replace function public.guard_score_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.game_nights
  where id = new.game_night_id and status <> 'completed';
  if not found then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_score_entry() from public, anon, authenticated;

create trigger score_entries_guard
  before insert on public.score_entries
  for each row execute function public.guard_score_entry();

-- Entries are append-only. Deleting one only happens with its participant or tournament
-- (a cascade, which runs inside the foreign key's own trigger).
create or replace function public.protect_score_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' or pg_trigger_depth() <= 1 then
    raise exception using errcode = '42501', message = 'SCORE_ENTRIES_APPEND_ONLY';
  end if;
  return old;
end;
$$;
revoke all on function public.protect_score_entry() from public, anon, authenticated;

create trigger score_entries_append_only
  before update or delete on public.score_entries
  for each row execute function public.protect_score_entry();

-- The cached total follows the ledger. The participant update is what notifies live
-- screens, through the existing participants broadcast trigger.
create or replace function public.apply_score_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('agn.ledger_write', 'on', true);
  update public.participants
  set score = score + new.delta,
      has_played = has_played or new.source = 'event'
  where id = new.participant_id and game_night_id = new.game_night_id;
  perform set_config('agn.ledger_write', 'off', true);
  return null;
end;
$$;
revoke all on function public.apply_score_entry() from public, anon, authenticated;

create trigger score_entries_apply
  after insert on public.score_entries
  for each row execute function public.apply_score_entry();

-- Totals change only through the ledger.
create or replace function public.protect_participant_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.score is distinct from old.score
    and coalesce(current_setting('agn.ledger_write', true), 'off') <> 'on' then
    raise exception using errcode = '42501', message = 'SCORE_LEDGER_ONLY';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_participant_score() from public, anon, authenticated;

create trigger participants_score_from_ledger
  before update of score on public.participants
  for each row execute function public.protect_participant_score();

-- An admin adjustment, with an idempotency key so a retried request is applied once.
create or replace function public.adjust_score(
  p_game_night_id uuid,
  p_participant_id uuid,
  p_delta integer,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_saved public.mutation_requests;
  v_status text;
  v_entry public.score_entries;
  v_response jsonb;
begin
  select status into v_status from public.game_nights
  where id = p_game_night_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NIGHT_NOT_FOUND';
  end if;

  select * into v_saved from public.mutation_requests
  where game_night_id = p_game_night_id and idempotency_key = p_idempotency_key;
  if found then
    if v_saved.operation <> 'adjustment' then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_KEY_REUSED';
    end if;
    return v_saved.response;
  end if;

  if v_status = 'completed' then
    raise exception using errcode = '22023', message = 'NIGHT_COMPLETED';
  end if;
  if v_status <> 'active' then
    raise exception using errcode = '22023', message = 'NIGHT_NOT_ACTIVE';
  end if;
  if p_delta is null or p_delta = 0 or p_delta < -10000 or p_delta > 10000 then
    raise exception using errcode = '22023', message = 'INVALID_DELTA';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 120 then
    raise exception using errcode = '22023', message = 'INVALID_REASON';
  end if;
  perform 1 from public.participants
  where id = p_participant_id and game_night_id = p_game_night_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'PARTICIPANT_NOT_FOUND';
  end if;

  insert into public.score_entries (game_night_id, participant_id, source, delta, reason)
  values (p_game_night_id, p_participant_id, 'admin', p_delta, btrim(p_reason))
  returning * into v_entry;

  v_response := jsonb_build_object(
    'entryId', v_entry.id,
    'participantId', v_entry.participant_id
  );
  insert into public.mutation_requests (game_night_id, idempotency_key, operation, response)
  values (p_game_night_id, p_idempotency_key, 'adjustment', v_response);
  return v_response;
end;
$$;
revoke all on function public.adjust_score(uuid, uuid, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.adjust_score(uuid, uuid, integer, text, text) to service_role;

-- "Not me" is refused once any points have been recorded for the player, even if they
-- add up to zero, so no ledger entry is ever lost with an undone check-in.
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
  if v_participant.has_played or v_participant.score <> 0
    or exists (select 1 from public.score_entries where participant_id = p_participant_id) then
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

-- The open score endpoint is gone; so are its functions.
drop function if exists public.apply_score_delta(uuid, uuid, integer, text);
drop function if exists public.check_player_score_rate(text, uuid);
