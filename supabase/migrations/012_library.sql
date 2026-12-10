-- Libraries (US10): each event type's items, which carry across tournaments; which
-- tournaments used each item; an optional PIN per event type; and library area sessions.
-- Items are keyed by the event type's stable key, so a library survives the type being
-- withdrawn and offered again. Usage goes with its tournament: deleting a tournament
-- clears the marks it made. An item that has been used cannot be deleted, only archived.

create table public.library_items (
  id uuid primary key default gen_random_uuid(),
  type_key text not null check (type_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  data jsonb not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index library_items_type on public.library_items (type_key, created_at);

create table public.library_usage (
  item_id uuid not null references public.library_items (id) on delete restrict,
  event_id uuid not null references public.events (id) on delete cascade,
  game_night_id uuid not null references public.game_nights (id) on delete cascade,
  used_at timestamptz not null default now(),
  primary key (item_id, event_id)
);

create index library_usage_item on public.library_usage (item_id);
create index library_usage_night on public.library_usage (game_night_id);

create table public.library_pins (
  type_key text primary key check (type_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  pin_hash text not null,
  updated_at timestamptz not null default now()
);

create table public.library_sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  scope text not null check (scope = '*' or scope ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index library_sessions_expiry on public.library_sessions (expires_at);

alter table public.library_items enable row level security;
alter table public.library_usage enable row level security;
alter table public.library_pins enable row level security;
alter table public.library_sessions enable row level security;
revoke all on public.library_items, public.library_usage, public.library_pins,
  public.library_sessions from anon, authenticated;
grant all on public.library_items, public.library_usage, public.library_pins,
  public.library_sessions to service_role;
