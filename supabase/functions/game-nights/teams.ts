// Team forming: starting a team event, the host's private draft, confirming it, fixed teams
// reused between events, players arriving or leaving while teams are formed, and what each
// caller may see of a team set. Naming and the reveal are in naming.ts.
//
// Every change happens in one transaction holding the tournament's row lock and then the
// event's, increases the event's version, and sends a live update for it.
import { type Viewer } from '../_shared/auth.ts';
import { lockTournament, sendLiveUpdate, transaction, type Tx } from '../_shared/db.ts';
import {
  activateEvent,
  eventActor,
  lockEvent,
  type LockedEvent,
  type ParticipantRow,
  playBlock,
  prepareStart,
  requireHost,
} from '../_shared/events/engine.ts';
import { eventPlugin } from '../_shared/events/registry.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import type { serviceClient } from '../_shared/client.ts';
import {
  balancedDraw,
  generateTeamName,
  projectTeamSet,
  type BallotRow,
  type MemberRow,
  type OptionRow,
  type SetTeamRow,
  type TeamSetData,
  type TeamSetRow,
} from '../_shared/teams.ts';
import { requireTournamentAdmin, resolveNightViewer } from './shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function invalid(message: string): never {
  throw new HttpError(400, 'VALIDATION_ERROR', message);
}

export function requireUuid(value: unknown, message: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) invalid(message);
  return value;
}

export async function resolveForTeams(request: Request, spectatorCode: string) {
  const { night, viewer } = await resolveNightViewer(request, spectatorCode);
  if (night.status === 'completed') {
    throw new HttpError(409, 'NIGHT_COMPLETED', 'This tournament has already ended.');
  }
  return { night, viewer };
}

export interface TeamSettings {
  team_mode: 'fixed' | 'random';
  team_name_mode: 'manual' | 'random';
  team_naming_seconds: number;
}

export async function teamSettings(tx: Tx, gameNightId: string): Promise<TeamSettings> {
  const [row] = await tx<TeamSettings[]>`
    select coalesce(team_mode, 'random') as team_mode,
           coalesce(team_name_mode, 'random') as team_name_mode,
           team_naming_seconds
    from public.game_nights where id = ${gameNightId}`;
  return row;
}

/** Players who can take part now: checked in, not away, not removed. */
export async function presentPlayers(tx: Tx, gameNightId: string) {
  return await tx<{ id: string; display_name: string; has_device: boolean }[]>`
    select id, display_name, player_token_hash is not null as has_device
    from public.participants
    where game_night_id = ${gameNightId} and checked_in_at is not null
      and away_at is null and removed_at is null
    order by created_at, id`;
}

export async function loadTeamSet(tx: Tx, setId: string): Promise<TeamSetData> {
  const [[set], teams, members, options, ballots] = await Promise.all([
    tx<
      TeamSetRow[]
    >`select id, game_night_id, stage, naming_deadline from public.team_sets where id = ${setId}`,
    tx<SetTeamRow[]>`
      select id, team_set_id, position, name from public.set_teams
      where team_set_id = ${setId} order by position`,
    tx<MemberRow[]>`
      select team_set_id, participant_id, team_id from public.set_team_members
      where team_set_id = ${setId}`,
    tx<OptionRow[]>`
      select option.id, option.team_id, option.name, option.submitted_by
      from public.team_name_options as option
      join public.set_teams as team on team.id = option.team_id
      where team.team_set_id = ${setId}
      order by option.created_at, option.id`,
    tx<BallotRow[]>`
      select ballot.team_id, ballot.participant_id, ballot.ranking::text[] as ranking,
             ballot.locked_in_at
      from public.team_name_ballots as ballot
      join public.set_teams as team on team.id = ballot.team_id
      where team.team_set_id = ${setId}`,
  ]);
  if (!set) throw new HttpError(404, 'NOT_FOUND', 'Those teams could not be found.');
  return { set, teams, members, options, ballots };
}

/** The tournament's fixed teams, once confirmed and named. */
export async function readyFixedSet(tx: Tx, gameNightId: string): Promise<TeamSetRow | null> {
  const [set] = await tx<TeamSetRow[]>`
    select id, game_night_id, stage, naming_deadline from public.team_sets
    where game_night_id = ${gameNightId} and stage = 'ready'
    order by created_at desc limit 1`;
  return set ?? null;
}

/** Records a change to a forming event: a new version and one live update. */
export async function bumpEvent(tx: Tx, event: LockedEvent, wakeAt?: Date | null) {
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set version = version + 1,
        wake_at = ${wakeAt === undefined ? (event.wake_at as Date | null) : wakeAt}
    where id = ${event.id}
    returning version`;
  event.version = version;
  await sendLiveUpdate(tx, event.share_code_hash, { scope: 'event', eventId: event.id, version });
  return version;
}

/** Locks a forming event for its host and returns it with its team set. */
export async function lockFormingForHost(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
) {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  requireHost(eventActor(viewer, event, { players: [], teams: [] }));
  if (event.status !== 'forming' || !event.team_set_id) {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event is not forming teams.');
  }
  return { event, data: await loadTeamSet(tx, event.team_set_id) };
}

// ---------------------------------------------------------------------------------------
// Starting a team event.

interface StartBody {
  teamCount?: unknown;
  placement?: unknown;
  assignments?: unknown;
}

/**
 * Starts a team event. With fixed teams that exist, the teams that have a player present
 * take part and the event becomes active. Otherwise the host's draft is created (`forming`,
 * stage `draft`) from a random balanced draw or the host's own assignments.
 */
export async function startTeamEvent(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
  body: StartBody,
) {
  const prepared = await prepareStart(tx, gameNightId, eventId, viewer);
  const { event, plugin, playing } = prepared;
  const settings = await teamSettings(tx, gameNightId);
  const fixed = settings.team_mode === 'fixed' ? await readyFixedSet(tx, gameNightId) : null;

  if (fixed) {
    const data = await loadTeamSet(tx, fixed.id);
    const teamOf = new Map(data.members.map((member) => [member.participant_id, member.team_id]));
    const unplaced = playing.filter((row) => !teamOf.has(row.participantId));
    if (unplaced.length > 0) {
      throw new HttpError(
        409,
        'UNPLACED_PLAYERS',
        `Put ${unplaced.map((row) => row.displayName).join(', ')} on a team first.`,
        { participantIds: unplaced.map((row) => row.participantId) },
      );
    }
    // A fixed team with nobody present sits this event out.
    const taking = new Set(playing.map((row) => teamOf.get(row.participantId)));
    if (taking.size < plugin.minTeams || taking.size > plugin.maxTeams) {
      throw new HttpError(
        409,
        'TEAM_LIMIT',
        `This event needs ${plugin.minTeams} to ${plugin.maxTeams} teams; ${taking.size} would take part.`,
      );
    }
    const version = await activateEvent(
      tx,
      event,
      plugin,
      prepared.setup,
      playing.map((row) => ({
        participantId: row.participantId,
        teamId: teamOf.get(row.participantId)!,
      })),
      fixed.id,
    );
    return { status: 'active', version, setupChanges: prepared.setupChanges };
  }

  const teamCount = body.teamCount;
  if (typeof teamCount !== 'number' || !Number.isInteger(teamCount)) {
    invalid('Choose how many teams to form.');
  }
  const most = Math.min(plugin.maxTeams, playing.length);
  if (teamCount < plugin.minTeams || teamCount > most) {
    throw new HttpError(
      409,
      'TEAM_LIMIT',
      `Choose ${plugin.minTeams} to ${most} teams for ${playing.length} players.`,
    );
  }
  const ids = playing.map((row) => row.participantId);
  let placement: number[][];
  if (body.placement === 'random') {
    placement = balancedDraw(ids, teamCount, Math.random);
  } else if (body.placement === 'assigned') {
    const assignments = body.assignments;
    if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) {
      invalid('Put every player on a team.');
    }
    placement = Array.from({ length: teamCount }, () => []);
    ids.forEach((id, index) => {
      const team = (assignments as Record<string, unknown>)[id];
      if (typeof team !== 'number' || !Number.isInteger(team) || team < 0 || team >= teamCount) {
        invalid('Put every player on one of the teams.');
      }
      placement[team].push(index);
    });
  } else {
    invalid('Choose a random draw or assign the players yourself.');
  }

  const [set] = await tx<{ id: string }[]>`
    insert into public.team_sets (game_night_id) values (${gameNightId}) returning id`;
  const positions = Array.from({ length: teamCount }, (_, index) => index);
  const teams = await tx<{ id: string; position: number }[]>`
    insert into public.set_teams (team_set_id, game_night_id, position)
    select ${set.id}, ${gameNightId}, unnest(${positions}::int[])
    returning id, position`;
  const teamAt = new Map(teams.map((team) => [team.position, team.id]));
  const memberIds: string[] = [];
  const memberTeams: string[] = [];
  placement.forEach((indexes, position) => {
    for (const index of indexes) {
      memberIds.push(ids[index]);
      memberTeams.push(teamAt.get(position)!);
    }
  });
  await tx`
    insert into public.set_team_members (team_set_id, game_night_id, participant_id, team_id)
    select ${set.id}, ${gameNightId}, member.participant_id, member.team_id
    from unnest(${memberIds}::uuid[], ${memberTeams}::uuid[]) as member(participant_id, team_id)`;
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set status = 'forming', started_at = now(), team_set_id = ${set.id},
        setup = ${tx.json((prepared.setup ?? null) as never)}, version = version + 1
    where id = ${eventId}
    returning version`;
  await sendLiveUpdate(tx, event.share_code_hash, { scope: 'event', eventId, version });
  return { status: 'forming', version, setupChanges: prepared.setupChanges };
}

// ---------------------------------------------------------------------------------------
// The host's draft.

/** POST …/events/{eventId}/teams/move (host) with `{ participantId, teamId }` at `draft`. */
export async function moveInDraft(request: Request, spectatorCode: string, eventId: string) {
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const body = await readJson<{ participantId?: unknown; teamId?: unknown }>(request);
  const participantId = requireUuid(body.participantId, 'Choose a player.');
  const teamId = requireUuid(body.teamId, 'Choose a team.');
  const version = await transaction(async (tx) => {
    const { event, data } = await lockFormingForHost(tx, night.id, eventId, viewer);
    if (data.set.stage !== 'draft') {
      throw new HttpError(409, 'TEAMS_LOCKED', 'The teams are already confirmed.');
    }
    if (!data.teams.some((team) => team.id === teamId)) invalid('Choose one of these teams.');
    const [moved] = await tx`
      update public.set_team_members set team_id = ${teamId}
      where team_set_id = ${data.set.id} and participant_id = ${participantId}
      returning participant_id`;
    if (!moved) invalid('That player is not in this draft.');
    return bumpEvent(tx, event);
  });
  return jsonResponse({ version });
}

/**
 * POST …/events/{eventId}/teams/confirm (host): locks membership. With manual names the
 * vote starts; with random names every team gets a generated name and the reveal follows.
 */
export async function confirmDraft(request: Request, spectatorCode: string, eventId: string) {
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const outcome = await transaction(async (tx) => {
    const { event, data } = await lockFormingForHost(tx, night.id, eventId, viewer);
    if (data.set.stage !== 'draft') {
      throw new HttpError(409, 'TEAMS_LOCKED', 'The teams are already confirmed.');
    }
    const empty = data.teams.filter(
      (team) => !data.members.some((member) => member.team_id === team.id),
    );
    if (empty.length > 0) {
      throw new HttpError(409, 'EMPTY_TEAM', 'Every team needs at least one player.');
    }
    const settings = await teamSettings(tx, night.id);
    const taken = await namesInUse(tx, night.id, data.set.id);
    if (settings.team_name_mode === 'random') {
      for (const team of data.teams) {
        const name = generateTeamName(taken, Math.random);
        taken.push(name);
        await tx`update public.set_teams set name = ${name} where id = ${team.id}`;
      }
      await tx`update public.team_sets set stage = 'reveal' where id = ${data.set.id}`;
      return { stage: 'reveal', version: await bumpEvent(tx, event, null) };
    }
    // A team where nobody has a phone cannot vote: it is named now.
    const present = await presentPlayers(tx, night.id);
    const withPhone = new Set(present.filter((row) => row.has_device).map((row) => row.id));
    for (const team of data.teams) {
      const voters = data.members.filter(
        (member) => member.team_id === team.id && withPhone.has(member.participant_id),
      );
      if (voters.length === 0) {
        const name = generateTeamName(taken, Math.random);
        taken.push(name);
        await tx`update public.set_teams set name = ${name} where id = ${team.id}`;
      }
    }
    const [{ deadline }] = await tx<{ deadline: Date }[]>`
      update public.team_sets
      set stage = 'naming', naming_deadline = now() + make_interval(secs => ${settings.team_naming_seconds})
      where id = ${data.set.id}
      returning naming_deadline as deadline`;
    return { stage: 'naming', version: await bumpEvent(tx, event, deadline) };
  });
  return jsonResponse(outcome);
}

/** Names already used by teams in use in the tournament, other than in `exceptSetId`. */
export async function namesInUse(tx: Tx, gameNightId: string, exceptSetId: string) {
  const rows = await tx<{ name: string }[]>`
    select team.name from public.set_teams as team
    join public.team_sets as teamSet on teamSet.id = team.team_set_id
    where team.game_night_id = ${gameNightId} and team.name is not null
      and (team.team_set_id = ${exceptSetId}
        or teamSet.id in (
          select team_set_id from public.events
          where game_night_id = ${gameNightId} and status in ('forming', 'active', 'tiebreak')
            and team_set_id is not null)
        or (teamSet.stage = 'ready' and (
          select team_mode from public.game_nights where id = ${gameNightId}) = 'fixed'))`;
  return rows.map((row) => row.name);
}

// ---------------------------------------------------------------------------------------
// Fixed teams between events, and players arriving or leaving while teams are formed.

/**
 * POST /game-nights/{code}/teams/move (admin) with `{ participantId, teamId }`: fixed mode,
 * while no event is forming or running. Moves a player or places a new arrival.
 */
export async function moveFixedTeams(request: Request, spectatorCode: string) {
  const { night } = await requireTournamentAdmin(request, spectatorCode);
  const body = await readJson<{ participantId?: unknown; teamId?: unknown }>(request);
  const participantId = requireUuid(body.participantId, 'Choose a player.');
  const teamId = requireUuid(body.teamId, 'Choose a team.');
  await transaction(async (tx) => {
    await lockTournament(tx, night.id);
    const settings = await teamSettings(tx, night.id);
    const fixed = settings.team_mode === 'fixed' ? await readyFixedSet(tx, night.id) : null;
    if (!fixed) {
      throw new HttpError(
        409,
        'INVALID_STATE_TRANSITION',
        'This tournament has no fixed teams yet.',
      );
    }
    const [live] = await tx`
      select 1 from public.events
      where game_night_id = ${night.id} and status in ('forming', 'active', 'tiebreak')`;
    if (live) {
      throw new HttpError(409, 'TEAMS_LOCKED', 'Teams can change only between events.');
    }
    const [team] = await tx`
      select 1 from public.set_teams where id = ${teamId} and team_set_id = ${fixed.id}`;
    if (!team) invalid('Choose one of the tournament’s teams.');
    const [player] = await tx`
      select 1 from public.participants
      where id = ${participantId} and game_night_id = ${night.id} and removed_at is null`;
    if (!player) invalid('That player is not in this tournament.');
    await tx`
      insert into public.set_team_members (team_set_id, game_night_id, participant_id, team_id)
      values (${fixed.id}, ${night.id}, ${participantId}, ${teamId})
      on conflict (team_set_id, participant_id) do update set team_id = excluded.team_id`;
    // Fixed teams are part of the snapshot: everyone refetches it.
    const [{ share_code_hash }] = await tx<{ share_code_hash: string }[]>`
      select share_code_hash from public.game_nights where id = ${night.id}`;
    await sendLiveUpdate(tx, share_code_hash, { scope: 'all' });
  });
  return jsonResponse({ moved: true });
}

/**
 * A player who checked in, came back, or was restored while a team event's draft is open
 * joins the pool the host is arranging, on the smallest team. Call with the tournament's
 * row already locked.
 */
export async function joinFormingDraft(tx: Tx, gameNightId: string, participantId: string) {
  const [forming] = await tx<{ id: string; team_set_id: string }[]>`
    select event.id, event.team_set_id from public.events as event
    join public.team_sets as teamSet on teamSet.id = event.team_set_id
    where event.game_night_id = ${gameNightId} and event.status = 'forming'
      and teamSet.stage = 'draft'`;
  if (!forming) return;
  const event = await lockEvent(tx, gameNightId, forming.id);
  const plugin = eventPlugin(event.type_key);
  if (!plugin) return;
  const [participant] = await tx<ParticipantRow[]>`
    select id, display_name, player_token_hash is not null as has_device,
           checked_in_at, away_at, removed_at
    from public.participants where id = ${participantId} and game_night_id = ${gameNightId}`;
  if (!participant || playBlock(plugin, event, participant, event) !== null) return;
  const [smallest] = await tx<{ id: string }[]>`
    select team.id from public.set_teams as team
    left join public.set_team_members as member on member.team_id = team.id
    where team.team_set_id = ${forming.team_set_id}
    group by team.id, team.position
    order by count(member.participant_id), team.position
    limit 1`;
  const [added] = await tx`
    insert into public.set_team_members (team_set_id, game_night_id, participant_id, team_id)
    values (${forming.team_set_id}, ${gameNightId}, ${participantId}, ${smallest.id})
    on conflict do nothing
    returning participant_id`;
  if (added) await bumpEvent(tx, event);
}

/**
 * A player who went away or was removed while a draft is open leaves the pool. After the
 * draft they stay on their team; they simply do not play if they are absent at the start.
 */
export async function leaveFormingDraft(tx: Tx, gameNightId: string, participantId: string) {
  const [forming] = await tx<{ id: string; team_set_id: string }[]>`
    select event.id, event.team_set_id from public.events as event
    join public.team_sets as teamSet on teamSet.id = event.team_set_id
    where event.game_night_id = ${gameNightId} and event.status = 'forming'
      and teamSet.stage = 'draft'`;
  if (!forming) return;
  const event = await lockEvent(tx, gameNightId, forming.id);
  const [removed] = await tx`
    delete from public.set_team_members
    where team_set_id = ${forming.team_set_id} and participant_id = ${participantId}
    returning participant_id`;
  if (removed) await bumpEvent(tx, event);
}

/** Deletes a team set that never reached `ready` (its event was cancelled). */
export async function discardUnreadySet(tx: Tx, teamSetId: string | null) {
  if (!teamSetId) return;
  await tx`delete from public.team_sets where id = ${teamSetId} and stage <> 'ready'`;
}

// ---------------------------------------------------------------------------------------
// Reading team sets without locks, for the snapshot and the event view.

type Client = ReturnType<typeof serviceClient>;

export async function readTeamSets(client: Client, setIds: string[]) {
  const sets = new Map<string, TeamSetData>();
  if (setIds.length === 0) return sets;
  const [setRows, teamRows] = await Promise.all([
    client.from('team_sets').select('id, game_night_id, stage, naming_deadline').in('id', setIds),
    client
      .from('set_teams')
      .select('id, team_set_id, position, name')
      .in('team_set_id', setIds)
      .order('position'),
  ]);
  if (setRows.error) throw setRows.error;
  if (teamRows.error) throw teamRows.error;
  const teamIds = (teamRows.data ?? []).map((team) => team.id as string);
  const [memberRows, optionRows, ballotRows] = await Promise.all([
    client
      .from('set_team_members')
      .select('team_set_id, participant_id, team_id')
      .in('team_set_id', setIds),
    teamIds.length
      ? client
          .from('team_name_options')
          .select('id, team_id, name, submitted_by')
          .in('team_id', teamIds)
          .order('created_at')
      : Promise.resolve({ data: [], error: null }),
    teamIds.length
      ? client
          .from('team_name_ballots')
          .select('team_id, participant_id, ranking, locked_in_at')
          .in('team_id', teamIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (memberRows.error) throw memberRows.error;
  if (optionRows.error) throw optionRows.error;
  if (ballotRows.error) throw ballotRows.error;
  for (const set of (setRows.data ?? []) as TeamSetRow[]) {
    const teams = ((teamRows.data ?? []) as SetTeamRow[]).filter(
      (team) => team.team_set_id === set.id,
    );
    const ids = new Set(teams.map((team) => team.id));
    sets.set(set.id, {
      set,
      teams,
      members: ((memberRows.data ?? []) as MemberRow[]).filter(
        (member) => member.team_set_id === set.id,
      ),
      options: ((optionRows.data ?? []) as OptionRow[]).filter((option) => ids.has(option.team_id)),
      ballots: ((ballotRows.data ?? []) as BallotRow[]).filter((ballot) => ids.has(ballot.team_id)),
    });
  }
  return sets;
}

/** Team names for an event's teams, falling back to "Team N" before they are named. */
export function teamNames(data: TeamSetData | undefined) {
  return (data?.teams ?? [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((team) => ({ id: team.id, name: team.name ?? `Team ${team.position + 1}` }));
}

/** The team set of a forming event, as this caller may see it. */
export function teamSetFor(
  data: TeamSetData | undefined,
  isHost: boolean,
  participantId: string | null,
  present: (participantId: string) => boolean,
) {
  if (!data) return null;
  return projectTeamSet(data, { isHost, participantId }, present);
}

export function knownEventType(typeKey: string) {
  return eventPlugin(typeKey);
}

/** Whether a player is present with a phone (checked in, not away, not removed). */
export function presentWithPhone(rows: Record<string, unknown>[]) {
  const ids = new Set(
    rows
      .filter(
        (row) => row.player_token_hash && row.checked_in_at && !row.away_at && !row.removed_at,
      )
      .map((row) => row.id as string),
  );
  return (participantId: string) => ids.has(participantId);
}
