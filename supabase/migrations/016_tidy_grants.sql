-- Increment 13: tidy privileges the earlier migrations left behind. Additive only; nothing
-- here was reachable through the API (sequences and trigger functions are not exposed),
-- but no role other than the service role should hold them.

-- The rejected-action log's id sequence kept the platform's default grants when its table
-- was locked down in 006: anon and authenticated could read and set the counter.
revoke all on sequence public.rejected_actions_id_seq from public, anon, authenticated;
grant usage, select on sequence public.rejected_actions_id_seq to service_role;

-- Trigger functions run only as triggers, but nobody needs to be able to name them.
revoke execute on function public.protect_tournament_modes() from public, anon, authenticated;
revoke execute on function public.refuse_barred_event_player() from public, anon, authenticated;

-- 012 revoked the library tables from anon and authenticated but did not name public.
-- Postgres never grants table privileges to public by default, so nothing was open; this
-- makes the intent explicit, as the later migrations do.
revoke all on public.library_items, public.library_usage, public.library_pins,
  public.library_sessions from public;
