-- Increment 16: live messages keep to a pace. Additive only.
-- The local live-update service counts every delivery to every device, and its bytes,
-- against per-second budgets and stops delivering once one is exceeded, so each running
-- event sends its messages at a pace that fits. These record when the last one was sent,
-- for which version, and how large it was; a change made sooner is stored and carried by
-- the next message.
alter table public.events
  add column if not exists live_sent_at timestamptz,
  add column if not exists live_sent_version integer not null default 0,
  add column if not exists live_sent_bytes integer;
