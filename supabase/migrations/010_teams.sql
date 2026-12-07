-- Increment 6 of the modular tournament platform: teams that name themselves. A team set
-- is formed for a team event (random teams) or once for the tournament (fixed teams). It
-- moves through a private draft, a ranked-choice naming vote, and a reveal, to ready.
-- Every change is made by the Edge Functions under the event's row lock. Additive only.

create table public.team_sets (
  id uuid primary key default gen_random_uuid(),
  game_night_id uuid not null references public.game_nights (id) on delete cascade,
  stage text not null default 'draft' check (stage in ('draft', 'naming', 'reveal', 'ready')),
  naming_deadline timestamptz,
  created_at timestamptz not null default now(),
  unique (game_night_id, id),
  constraint team_sets_deadline check (stage <> 'naming' or naming_deadline is not null)
);
create index team_sets_by_tournament on public.team_sets (game_night_id, created_at);

create table public.set_teams (
  id uuid primary key default gen_random_uuid(),
  team_set_id uuid not null,
  game_night_id uuid not null,
  position integer not null check (position >= 0),
  name text check (name is null or (name = btrim(name) and char_length(name) between 1 and 40)),
  unique (team_set_id, position),
  unique (team_set_id, id),
  constraint set_teams_set
    foreign key (game_night_id, team_set_id)
    references public.team_sets (game_night_id, id)
    on delete cascade
);
-- Names are unique within a set without regard to case; across sets in use the functions
-- check, since which sets are in use depends on the tournament's team mode.
create unique index set_teams_unique_name
  on public.set_teams (team_set_id, lower(name))
  where name is not null;

create table public.set_team_members (
  team_set_id uuid not null,
  participant_id uuid not null,
  game_night_id uuid not null,
  team_id uuid not null,
  primary key (team_set_id, participant_id),
  constraint set_team_members_team
    foreign key (team_set_id, team_id)
    references public.set_teams (team_set_id, id)
    on delete cascade,
  constraint set_team_members_participant
    foreign key (game_night_id, participant_id)
    references public.participants (game_night_id, id)
    on delete cascade
);
create index set_team_members_by_team on public.set_team_members (team_id);

create table public.team_name_options (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.set_teams (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  submitted_by uuid references public.participants (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index team_name_options_unique on public.team_name_options (team_id, lower(name));

create table public.team_name_ballots (
  team_id uuid not null references public.set_teams (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete cascade,
  ranking uuid[] not null check (cardinality(ranking) >= 1),
  locked_in_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (team_id, participant_id)
);

-- A locked-in ballot never changes.
create function public.keep_locked_ballots()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.locked_in_at is not null then
    raise exception 'BALLOT_LOCKED';
  end if;
  return new;
end;
$$;
create trigger team_name_ballots_locked
  before update on public.team_name_ballots
  for each row execute function public.keep_locked_ballots();

-- An event's team set; a draft set is deleted when its event is cancelled.
alter table public.events
  add constraint events_team_set
    foreign key (team_set_id) references public.team_sets (id) on delete set null;
alter table public.event_players
  add constraint event_players_team
    foreign key (team_id) references public.set_teams (id) on delete set null;

alter table public.team_sets enable row level security;
alter table public.set_teams enable row level security;
alter table public.set_team_members enable row level security;
alter table public.team_name_options enable row level security;
alter table public.team_name_ballots enable row level security;
revoke all on public.team_sets, public.set_teams, public.set_team_members,
  public.team_name_options, public.team_name_ballots from public, anon, authenticated;
grant all on public.team_sets, public.set_teams, public.set_team_members,
  public.team_name_options, public.team_name_ballots to service_role;
revoke all on function public.keep_locked_ballots() from public, anon, authenticated;
