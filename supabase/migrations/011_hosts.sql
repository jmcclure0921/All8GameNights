-- Hosts (US9). The host and pending-offer columns were created with the events table in
-- 009; this adds the rules around them: an offer never names the current host, and a
-- player barred from an event (because they host it and its type does not let the host
-- play) cannot take part in it again.

alter table public.events
  add constraint events_offer_not_host
    check (host_offer_participant_id is null or host_offer_participant_id <> host_participant_id
           or host_participant_id is null);

create or replace function public.refuse_barred_event_player()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.left_at is null and exists (
    select 1 from public.events
    where id = new.event_id and new.participant_id = any(barred_participant_ids)
  ) then
    raise exception using message = 'BARRED_FROM_EVENT',
      detail = 'A player barred from an event cannot take part in it.';
  end if;
  return new;
end;
$$;

create trigger event_players_refuse_barred
  before insert or update of left_at on public.event_players
  for each row execute function public.refuse_barred_event_player();
