// Team names: members submit options and rank them, the vote closes (everyone eligible
// locked in, the deadline passed, or the host ended it), names are decided by instant-runoff
// counting, and the reveal waits for the host to begin play.
import { type Viewer } from '../_shared/auth.ts';
import { lockTournament, transaction, type Tx } from '../_shared/db.ts';
import {
  activateEvent,
  lockEvent,
  type LockedEvent,
  type ParticipantRow,
  playBlock,
  requirePlugin,
} from '../_shared/events/engine.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { preferenceOrder } from '../_shared/ranked-choice.ts';
import {
  generateTeamName,
  MAX_NAME_OPTIONS,
  NAMING_EXTENSION_SECONDS,
  type TeamSetData,
} from '../_shared/teams.ts';
import {
  bumpEvent,
  invalid,
  loadTeamSet,
  lockFormingForHost,
  namesInUse,
  presentPlayers,
  requireUuid,
  resolveForTeams,
} from './teams.ts';

/** Locks the forming event a team belongs to, for one of the team's members. */
async function lockForMember(tx: Tx, gameNightId: string, teamId: string, viewer: Viewer) {
  await lockTournament(tx, gameNightId);
  const [found] = await tx<{ event_id: string; team_set_id: string }[]>`
    select event.id as event_id, team.team_set_id
    from public.set_teams as team
    join public.events as event on event.team_set_id = team.team_set_id
    where team.id = ${teamId} and team.game_night_id = ${gameNightId}
      and event.status = 'forming'`;
  if (!found) throw new HttpError(409, 'NAMING_CLOSED', 'This team is not choosing a name.');
  const event = await lockEvent(tx, gameNightId, found.event_id);
  const data = await loadTeamSet(tx, found.team_set_id);
  if (data.set.stage !== 'naming') {
    throw new HttpError(409, 'NAMING_CLOSED', 'The vote on team names has ended.');
  }
  const member =
    viewer.participantId !== null &&
    data.members.some(
      (row) => row.team_id === teamId && row.participant_id === viewer.participantId,
    );
  if (!member) throw new HttpError(403, 'NOT_ON_TEAM', 'Only members of this team can do this.');
  return { event, data, participantId: viewer.participantId as string };
}

function readName(value: unknown): string {
  if (typeof value !== 'string') invalid('Type a team name.');
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 40) invalid('Team names are 1 to 40 characters.');
  return name;
}

/** POST /game-nights/{code}/teams/{teamId}/names (member) with `{ name }` or `{ generate: true }`. */
export async function addNameOption(request: Request, spectatorCode: string, teamId: string) {
  requireUuid(teamId, 'Choose a team.');
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const body = await readJson<{ name?: unknown; generate?: unknown }>(request);
  const generate = body.generate === true;
  const typed = generate ? null : readName(body.name);
  const option = await transaction(async (tx) => {
    const { event, data, participantId } = await lockForMember(tx, night.id, teamId, viewer);
    const own = data.options.filter((row) => row.team_id === teamId);
    if (own.length >= MAX_NAME_OPTIONS) {
      throw new HttpError(
        409,
        'NAME_OPTION_LIMIT',
        `A team can have up to ${MAX_NAME_OPTIONS} names to choose from.`,
      );
    }
    const taken = [...own.map((row) => row.name), ...(await namesInUse(tx, night.id, data.set.id))];
    const name = typed ?? generateTeamName(taken, Math.random);
    if (own.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      throw new HttpError(409, 'DUPLICATE_TEAM_NAME', 'Your team already has that name.');
    }
    const [row] = await tx<{ id: string; name: string }[]>`
      insert into public.team_name_options (team_id, name, submitted_by)
      values (${teamId}, ${name}, ${generate ? null : participantId})
      returning id, name`;
    await bumpEvent(tx, event);
    return row;
  });
  return jsonResponse({ option }, 201);
}

/** POST /game-nights/{code}/teams/{teamId}/ballot (member) with `{ ranking, lockIn }`. */
export async function saveBallot(request: Request, spectatorCode: string, teamId: string) {
  requireUuid(teamId, 'Choose a team.');
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const body = await readJson<{ ranking?: unknown; lockIn?: unknown }>(request);
  const ranking = body.ranking;
  if (
    !Array.isArray(ranking) ||
    ranking.length < 1 ||
    ranking.length > MAX_NAME_OPTIONS ||
    new Set(ranking).size !== ranking.length
  ) {
    invalid('Rank at least one name, each once.');
  }
  const lockIn = body.lockIn === true;
  const outcome = await transaction(async (tx) => {
    const { event, data, participantId } = await lockForMember(tx, night.id, teamId, viewer);
    const options = new Set(
      data.options.filter((row) => row.team_id === teamId).map((row) => row.id),
    );
    if (!(ranking as unknown[]).every((id) => typeof id === 'string' && options.has(id))) {
      invalid('Rank only your team’s names.');
    }
    const existing = data.ballots.find(
      (row) => row.team_id === teamId && row.participant_id === participantId,
    );
    if (existing?.locked_in_at) {
      throw new HttpError(409, 'BALLOT_LOCKED', 'You have locked in your ranking.');
    }
    await tx`
      insert into public.team_name_ballots (team_id, participant_id, ranking, locked_in_at, updated_at)
      values (${teamId}, ${participantId}, ${ranking as string[]}::uuid[],
              ${lockIn ? new Date() : null}, now())
      on conflict (team_id, participant_id) do update
      set ranking = excluded.ranking, locked_in_at = excluded.locked_in_at, updated_at = now()`;
    if (lockIn && (await everyoneLockedIn(tx, night.id, data.set.id))) {
      await closeNaming(tx, event, await loadTeamSet(tx, data.set.id));
      return { lockedIn: true, closed: true };
    }
    await bumpEvent(tx, event);
    return { lockedIn: lockIn, closed: false };
  });
  return jsonResponse(outcome);
}

/** Whether every eligible member of every unnamed team has locked in. */
async function everyoneLockedIn(tx: Tx, gameNightId: string, setId: string) {
  const data = await loadTeamSet(tx, setId);
  const present = await presentPlayers(tx, gameNightId);
  const withPhone = new Set(present.filter((row) => row.has_device).map((row) => row.id));
  return data.teams
    .filter((team) => team.name === null)
    .every((team) =>
      data.members
        .filter((member) => member.team_id === team.id && withPhone.has(member.participant_id))
        .every((member) =>
          data.ballots.some(
            (ballot) =>
              ballot.team_id === team.id &&
              ballot.participant_id === member.participant_id &&
              ballot.locked_in_at,
          ),
        ),
    );
}

/**
 * Decides every unnamed team's name by instant-runoff over every ranking submitted, locked
 * in or not, with ties at random. A winner that clashes with a name in use gives way to
 * the team's next preference; a team with no result gets a generated name. Then the reveal.
 */
export async function closeNaming(tx: Tx, event: LockedEvent, data: TeamSetData) {
  const taken = await namesInUse(tx, event.game_night_id, data.set.id);
  for (const team of [...data.teams].sort((a, b) => a.position - b.position)) {
    if (team.name !== null) continue;
    const options = data.options.filter((row) => row.team_id === team.id);
    const ballots = data.ballots.filter((row) => row.team_id === team.id).map((row) => row.ranking);
    const order = preferenceOrder(
      options.map((row) => row.id),
      ballots,
      Math.random,
    );
    const used = new Set(taken.map((name) => name.toLowerCase()));
    const chosen = order
      .map((id) => options.find((row) => row.id === id)!.name)
      .find((name) => !used.has(name.toLowerCase()));
    const name = chosen ?? generateTeamName(taken, Math.random);
    taken.push(name);
    await tx`update public.set_teams set name = ${name} where id = ${team.id}`;
  }
  await tx`update public.team_sets set stage = 'reveal', naming_deadline = null where id = ${data.set.id}`;
  return bumpEvent(tx, event, null);
}

/** POST …/events/{eventId}/naming/extend (host): thirty more seconds. */
export async function extendNaming(request: Request, spectatorCode: string, eventId: string) {
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const outcome = await transaction(async (tx) => {
    const { event, data } = await lockFormingForHost(tx, night.id, eventId, viewer);
    if (data.set.stage !== 'naming') {
      throw new HttpError(409, 'NAMING_CLOSED', 'The vote on team names has ended.');
    }
    const [{ deadline }] = await tx<{ deadline: Date }[]>`
      update public.team_sets
      set naming_deadline = greatest(naming_deadline, now())
        + make_interval(secs => ${NAMING_EXTENSION_SECONDS})
      where id = ${data.set.id}
      returning naming_deadline as deadline`;
    return {
      namingDeadline: deadline.toISOString(),
      version: await bumpEvent(tx, event, deadline),
    };
  });
  return jsonResponse(outcome);
}

/** POST …/events/{eventId}/naming/close (host): ends the vote now. */
export async function closeNamingRoute(request: Request, spectatorCode: string, eventId: string) {
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const version = await transaction(async (tx) => {
    const { event, data } = await lockFormingForHost(tx, night.id, eventId, viewer);
    if (data.set.stage !== 'naming') {
      throw new HttpError(409, 'NAMING_CLOSED', 'The vote on team names has ended.');
    }
    return closeNaming(tx, event, data);
  });
  return jsonResponse({ stage: 'reveal', version });
}

/** Applies a passed naming deadline. Called by tick with the tournament unlocked. */
export async function tickNaming(gameNightId: string, eventId: string) {
  return await transaction(async (tx) => {
    await lockTournament(tx, gameNightId);
    const event = await lockEvent(tx, gameNightId, eventId);
    if (event.status !== 'forming' || !event.team_set_id) {
      return { applied: false, version: event.version };
    }
    const data = await loadTeamSet(tx, event.team_set_id);
    const deadline = data.set.naming_deadline ? new Date(data.set.naming_deadline).getTime() : null;
    if (data.set.stage !== 'naming' || deadline === null || deadline > Date.now()) {
      return { applied: false, version: event.version };
    }
    return { applied: true, version: await closeNaming(tx, event, data) };
  });
}

/**
 * POST …/events/{eventId}/begin (host) at stage `reveal`: the teams are ready, the members
 * present play, and the event type's `init` runs.
 */
export async function beginEvent(request: Request, spectatorCode: string, eventId: string) {
  const { night, viewer } = await resolveForTeams(request, spectatorCode);
  const version = await transaction(async (tx) => {
    const { event, data } = await lockFormingForHost(tx, night.id, eventId, viewer);
    if (data.set.stage !== 'reveal') {
      throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'The teams are not named yet.');
    }
    const plugin = requirePlugin(event.type_key);
    // The members who may play now (see `playBlock`): present, not left out or barred, not
    // the admin sitting out, and not a host who may not play.
    const participants = await tx<ParticipantRow[]>`
      select id, display_name, player_token_hash is not null as has_device,
             checked_in_at, away_at, removed_at
      from public.participants where game_night_id = ${night.id}`;
    const mayPlay = new Set(
      participants
        .filter((row) => playBlock(plugin, event, row, event) === null)
        .map((row) => row.id),
    );
    const playing = data.members.filter((member) => mayPlay.has(member.participant_id));
    const taking = new Set(playing.map((member) => member.team_id));
    if (taking.size < plugin.minTeams) {
      throw new HttpError(
        409,
        'TEAM_LIMIT',
        `This event needs at least ${plugin.minTeams} teams with a player present.`,
      );
    }
    await tx`update public.team_sets set stage = 'ready' where id = ${data.set.id}`;
    return activateEvent(
      tx,
      event,
      plugin,
      event.setup,
      playing.map((member) => ({ participantId: member.participant_id, teamId: member.team_id })),
      data.set.id,
    );
  });
  return jsonResponse({ status: 'active', version });
}
