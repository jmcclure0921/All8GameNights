-- Increment 16: live messages carry the public view. Additive only.
-- For each running event the engine keeps a fingerprint of what each audience (the host,
-- and each player) was last sent privately, so a change tells only the devices whose own
-- view changed to reload. Fingerprints reveal nothing; the table stays service-role only.
alter table public.events
  add column if not exists view_hashes jsonb not null default '{}'::jsonb;
