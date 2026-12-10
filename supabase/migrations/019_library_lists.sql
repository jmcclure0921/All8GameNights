-- Name lists kept beside an event type's library items, such as the equipment a challenge
-- needs. Items refer to names by spelling; a name's key is its spelling lower-cased with
-- all spacing removed, and is unique within its list.

create table public.library_list_names (
  type_key text not null check (type_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  list_key text not null check (list_key ~ '^[a-z][a-z0-9-]{0,39}$'),
  name text not null check (char_length(name) between 1 and 100),
  name_key text not null check (char_length(name_key) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (type_key, list_key, name_key)
);

alter table public.library_list_names enable row level security;
revoke all on public.library_list_names from anon, authenticated, public;
grant all on public.library_list_names to service_role;
