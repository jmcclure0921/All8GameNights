// Event endpoints. Creating, configuring, reordering, duplicating, and deleting events are
// admin only and allowed while the event is pending. Everything else needs the event's
// current host, except actions (host or player), tick (anyone viewing), and the view.
import { type Viewer } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/client.ts';
import { lockTournament, transaction, type Tx } from '../_shared/db.ts';
import {
  applyAction,
  cancelEvent,
  eventActor,
  finishEvent,
  lockEvent,
  placeLatePlayer,
  projectEvent,
  rosterFrom,
  startEvent,
  tickEvent,
  flushLive,
  toIso,
  eventPlayerRow,
  type EventPlayerRow,
  type EventRow,
} from '../_shared/events/engine.ts';
import { addableEventPlugins, eventPlugin } from '../_shared/events/registry.ts';
import { backFromTie, breakTie } from '../_shared/events/ties.ts';
import { fileAddressesFor, withFileAddresses } from '../_shared/files.ts';
import { EventError } from '../_shared/events/types.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import {
  addItem,
  describeEntry,
  loadEntries,
  loadLists,
  setupLibrary,
} from '../_shared/library.ts';
import { requireTournamentAdmin, resolveNightViewer } from './shared.ts';
import { tickNaming } from './naming.ts';
import {
  discardUnreadySet,
  presentWithPhone,
  readTeamSets,
  startTeamEvent,
  teamNames,
  teamSetFor,
} from './teams.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{8,80}$/;
const MAX_PAYLOAD_BYTES = 8 * 1024;

function invalid(message: string): never {
  throw new HttpError(400, 'VALIDATION_ERROR', message);
}

function requireEventId(eventId: string) {
  if (!UUID.test(eventId)) throw new HttpError(404, 'NOT_FOUND', 'That event could not be found.');
}

function readTitle(value: unknown): string {
  if (typeof value !== 'string') invalid('Give the event a title.');
  const title = value.trim();
  if (title.length < 1 || title.length > 60) invalid('Titles are 1 to 60 characters.');
  return title;
}

function validateConfig(typeKey: string, input: unknown): unknown {
  const plugin = eventPlugin(typeKey);
  if (!plugin)
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event type is not available.');
  try {
    return JSON.parse(JSON.stringify(plugin.validateConfig(input) ?? null));
  } catch (error) {
    if (error instanceof EventError) invalid(error.message);
    throw error;
  }
}

function mapPendingEvent(row: EventRow) {
  return {
    id: row.id,
    typeKey: row.type_key,
    title: row.title,
    position: row.position,
    status: row.status,
    allowLateJoin: row.allow_late_join,
    version: row.version,
  };
}

async function lockPendingForAdmin(tx: Tx, gameNightId: string, eventId: string) {
  const event = await lockEvent(tx, gameNightId, eventId);
  if (event.status !== 'pending') {
    throw new HttpError(
      409,
      'INVALID_STATE_TRANSITION',
      'Only an event that has not started can be changed.',
    );
  }
  return event;
}

/** POST /game-nights/{code}/events (admin) */
export async function createEvent(request: Request, spectatorCode: string) {
  const { night } = await requireTournamentAdmin(request, spectatorCode);
  const body = await readJson<Record<string, unknown>>(request);
  const plugin = addableEventPlugins().find((entry) => entry.key === body.typeKey);
  if (!plugin) throw new HttpError(400, 'UNKNOWN_EVENT_TYPE', 'That event type is not available.');
  const title = readTitle(body.title ?? plugin.name);
  if (body.allowLateJoin !== undefined && typeof body.allowLateJoin !== 'boolean') {
    invalid('Late joining is on or off.');
  }
  const allowLateJoin = (body.allowLateJoin as boolean | undefined) ?? plugin.defaultAllowLateJoin;
  const config = validateConfig(plugin.key, body.config);
  const setup = plugin.setup
    ? JSON.parse(JSON.stringify(plugin.setup.initial(config as never)))
    : null;
  const event = await transaction(async (tx) => {
    await lockTournament(tx, night.id);
    const [row] = await tx<EventRow[]>`
      insert into public.events (game_night_id, type_key, title, position, allow_late_join, config, setup)
      values (
        ${night.id}, ${plugin.key}, ${title},
        (select coalesce(max(position) + 1, 0) from public.events where game_night_id = ${night.id}),
        ${allowLateJoin}, ${tx.json(config as never)}, ${setup === null ? null : tx.json(setup)}
      )
      returning *`;
    return row;
  });
  return jsonResponse({ event: mapPendingEvent(event) }, 201);
}

/** POST …/events/{eventId} (admin): title, late join, config, position while pending. */
export async function updateEvent(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const body = await readJson<Record<string, unknown>>(request);
  const event = await transaction(async (tx) => {
    await lockTournament(tx, night.id);
    const current = await lockPendingForAdmin(tx, night.id, eventId);
    // The event's own settings belong to its host; its place in the list to the admin.
    if (body.title !== undefined || body.allowLateJoin !== undefined || body.config !== undefined) {
      requireHostOf(viewer, current, []);
    }
    if (body.position !== undefined && !viewer.isAdmin) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Only the tournament admin can reorder events.');
    }
    const title = body.title === undefined ? current.title : readTitle(body.title);
    if (body.allowLateJoin !== undefined && typeof body.allowLateJoin !== 'boolean') {
      invalid('Late joining is on or off.');
    }
    const allowLateJoin = (body.allowLateJoin as boolean | undefined) ?? current.allow_late_join;
    const config =
      body.config === undefined ? current.config : validateConfig(current.type_key, body.config);
    if (
      body.position !== undefined &&
      (!Number.isInteger(body.position) ||
        (body.position as number) < 0 ||
        (body.position as number) > 10000)
    ) {
      invalid('Position must be a whole number from 0.');
    }
    const position = (body.position as number | undefined) ?? current.position;
    const [row] = await tx<EventRow[]>`
      update public.events
      set title = ${title}, allow_late_join = ${allowLateJoin},
          config = ${tx.json(config as never)}, position = ${position}
      where id = ${eventId}
      returning *`;
    return row;
  });
  return jsonResponse({ event: mapPendingEvent(event) });
}

/** POST …/events/{eventId}/duplicate (admin): a pending copy with the same type, config, setup. */
export async function duplicateEvent(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night } = await requireTournamentAdmin(request, spectatorCode);
  const event = await transaction(async (tx) => {
    await lockTournament(tx, night.id);
    const source = await lockEvent(tx, night.id, eventId);
    // A copy would show the admin the hosted event's settings, which are its host's alone.
    if (source.host_participant_id !== null) {
      throw new HttpError(
        403,
        'ACTION_NOT_ALLOWED',
        'A player is hosting this event. Take the host role back first.',
      );
    }
    if (!addableEventPlugins().some((plugin) => plugin.key === source.type_key)) {
      throw new HttpError(400, 'UNKNOWN_EVENT_TYPE', 'That event type is not available.');
    }
    const [row] = await tx<EventRow[]>`
      insert into public.events (game_night_id, type_key, title, position, allow_late_join, config, setup)
      select game_night_id, type_key, title,
             (select max(position) + 1 from public.events where game_night_id = ${night.id}),
             allow_late_join, config, setup
      from public.events where id = ${eventId}
      returning *`;
    return row;
  });
  return jsonResponse({ event: mapPendingEvent(event) }, 201);
}

/** POST …/events/{eventId}/delete (admin): removes a pending event. */
export async function deleteEvent(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night } = await requireTournamentAdmin(request, spectatorCode);
  await transaction(async (tx) => {
    const event = await lockPendingForAdmin(tx, night.id, eventId);
    if (event.host_participant_id !== null) {
      throw new HttpError(
        403,
        'ACTION_NOT_ALLOWED',
        'A player is hosting this event. Take the host role back first.',
      );
    }
    await tx`delete from public.events where id = ${eventId}`;
  });
  return jsonResponse({ deleted: true });
}

async function resolveForEvent(request: Request, spectatorCode: string) {
  const { night, viewer } = await resolveNightViewer(request, spectatorCode);
  if (night.status === 'completed') {
    throw new HttpError(409, 'NIGHT_COMPLETED', 'This tournament has already ended.');
  }
  return { night, viewer };
}

function requireHostOf(viewer: Viewer, event: EventRow, players: EventPlayerRow[]) {
  if (eventActor(viewer, event, rosterFrom(players)).role !== 'host') {
    throw new HttpError(403, 'ACTION_NOT_ALLOWED', "Only the event's host can do this.");
  }
}

/** POST …/events/{eventId}/excluded (host) with `{ participantIds }` while pending. */
export async function setExcluded(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const body = await readJson<{ participantIds?: unknown }>(request);
  const ids = body.participantIds;
  if (
    !Array.isArray(ids) ||
    ids.length > 500 ||
    !ids.every((id) => typeof id === 'string' && UUID.test(id))
  ) {
    invalid('List the players to leave out.');
  }
  const unique = [...new Set(ids as string[])];
  await transaction(async (tx) => {
    const event = await lockEvent(tx, night.id, eventId);
    requireHostOf(viewer, event, []);
    if (event.status !== 'pending') {
      throw new HttpError(
        409,
        'INVALID_STATE_TRANSITION',
        'Players can be left out only before the start.',
      );
    }
    const [{ count }] = await tx<{ count: number }[]>`
      select count(*)::int as count from public.participants
      where game_night_id = ${night.id} and id = any(${unique}::uuid[])`;
    if (count !== unique.length) invalid('Some of those players are not in this tournament.');
    await tx`update public.events set excluded_participant_ids = ${unique}::uuid[] where id = ${eventId}`;
  });
  return jsonResponse({ excludedParticipantIds: unique });
}

/** Locks a pending event for its host, with its event type, which must define a setup. */
async function lockSetupForHost(tx: Tx, gameNightId: string, eventId: string, viewer: Viewer) {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  requireHostOf(viewer, event, []);
  const plugin = eventPlugin(event.type_key);
  if (!plugin) throw new HttpError(400, 'UNKNOWN_EVENT_TYPE', 'That event type is not available.');
  return { event, plugin };
}

/**
 * POST …/events/{eventId}/setup (host) with `{ setup }` while pending: the event type
 * checks it against its library; what it returns is saved.
 */
export async function saveSetup(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const body = await readJson<{ setup?: unknown }>(request);
  const text = JSON.stringify(body.setup ?? null);
  if (new TextEncoder().encode(text).length > MAX_PAYLOAD_BYTES * 4) {
    invalid('That setup is too large.');
  }
  const outcome = await transaction(async (tx) => {
    const { event, plugin } = await lockSetupForHost(tx, night.id, eventId, viewer);
    if (!plugin.setup) invalid('This event type has no setup.');
    if (event.status !== 'pending') {
      throw new HttpError(
        409,
        'INVALID_STATE_TRANSITION',
        'Setup can be changed only before the event starts.',
      );
    }
    let validated: { setup: unknown; changes: string[] };
    try {
      validated = await plugin.setup.validate(body.setup, {
        phase: 'save',
        random: Math.random,
        library: setupLibrary(tx, event.type_key),
      });
    } catch (error) {
      if (error instanceof EventError) invalid(error.message);
      throw error;
    }
    const setup = JSON.parse(JSON.stringify(validated.setup ?? null));
    await tx`update public.events set setup = ${tx.json(setup)} where id = ${eventId}`;
    return { setup, changes: validated.changes, incomplete: plugin.setup.incomplete(setup) };
  });
  return jsonResponse(outcome);
}

/** GET …/events/{eventId}/library (host): the event type's library, with usage. */
export async function eventLibrary(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const { items, lists } = await transaction(async (tx) => {
    const { event, plugin } = await lockSetupForHost(tx, night.id, eventId, viewer);
    if (!plugin.library) return { items: [], lists: {} };
    return {
      items: (await loadEntries(tx, event.type_key)).map((entry) => describeEntry(plugin, entry)),
      lists: await loadLists(tx, event.type_key, plugin),
    };
  });
  return jsonResponse({
    items,
    lists,
    files: await fileAddressesFor(
      serviceClient(),
      items.map((item) => item.data),
    ),
  });
}

/** POST …/events/{eventId}/library (host) with `{ data }`: adds an item to the library. */
export async function addEventLibraryItem(
  request: Request,
  spectatorCode: string,
  eventId: string,
) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const body = await readJson<{ data?: unknown }>(request);
  const item = await transaction(async (tx) => {
    const { event, plugin } = await lockSetupForHost(tx, night.id, eventId, viewer);
    if (event.status !== 'pending') {
      throw new HttpError(
        409,
        'INVALID_STATE_TRANSITION',
        'Items can be added from setup only before the event starts.',
      );
    }
    return addItem(tx, plugin, body.data);
  });
  return jsonResponse({ item }, 201);
}

/** POST …/events/{eventId}/start (host) */
export async function startEventRoute(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  // A team event takes the number of teams and how to place players, unless fixed teams exist.
  const text = await request.text();
  let body: Record<string, unknown> = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text) ?? {};
    } catch {
      invalid('A valid JSON request body is required.');
    }
  }
  const { data: row } = await serviceClient()
    .from('events')
    .select('type_key')
    .eq('id', eventId)
    .eq('game_night_id', night.id)
    .maybeSingle();
  if (row && eventPlugin(row.type_key)?.kind === 'team') {
    const outcome = await transaction((tx) => startTeamEvent(tx, night.id, eventId, viewer, body));
    return jsonResponse(outcome);
  }
  const outcome = await transaction((tx) => startEvent(tx, night.id, eventId, viewer));
  return jsonResponse({ status: 'active', ...outcome });
}

/** POST …/events/{eventId}/players (host) with `{ participantId, teamId }`. */
export async function placePlayer(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const body = await readJson<{ participantId?: unknown; teamId?: unknown }>(request);
  if (typeof body.participantId !== 'string' || !UUID.test(body.participantId))
    invalid('Choose a player.');
  if (typeof body.teamId !== 'string' || !UUID.test(body.teamId)) invalid('Choose a team.');
  const outcome = await transaction((tx) =>
    placeLatePlayer(
      tx,
      night.id,
      eventId,
      viewer,
      body.participantId as string,
      body.teamId as string,
    ),
  );
  return jsonResponse({ version: outcome.version });
}

/** POST …/events/{eventId}/actions (host or player) */
export async function eventAction(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_PAYLOAD_BYTES)
    invalid('That action is too large.');
  let body: { type?: unknown; payload?: unknown; idempotencyKey?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    invalid('A valid JSON request body is required.');
  }
  if (!body || typeof body !== 'object') invalid('A valid JSON request body is required.');
  if (typeof body.type !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/i.test(body.type)) {
    throw new HttpError(400, 'INVALID_ACTION', 'Unknown action.');
  }
  if (typeof body.idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(body.idempotencyKey)) {
    invalid('Each action needs an idempotency key of 8 to 80 characters.');
  }
  const outcome = await transaction((tx) =>
    applyAction(tx, night.id, eventId, viewer, {
      type: body.type as string,
      payload: body.payload ?? null,
      idempotencyKey: body.idempotencyKey as string,
    }),
  );
  const [view, privateView] = await withFileAddresses(serviceClient(), [
    outcome.view,
    outcome.privateView,
  ]);
  return jsonResponse({ ...outcome, view, privateView });
}

/** POST …/events/{eventId}/tick (anyone viewing; no body) */
export async function tick(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { client, night } = await resolveNightViewer(request, spectatorCode);
  // Cheap check without the lock: most ticks arrive early or after another device's.
  const { data, error } = await client
    .from('events')
    .select('status, wake_at, version')
    .eq('id', eventId)
    .eq('game_night_id', night.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'That event could not be found.');
  if (
    !['active', 'forming'].includes(data.status) ||
    !data.wake_at ||
    Date.parse(data.wake_at) > Date.now()
  ) {
    return jsonResponse({ applied: false, version: data.version });
  }
  // A forming event's wake time is its naming deadline.
  if (data.status === 'forming') return jsonResponse(await tickNaming(night.id, eventId));
  return jsonResponse(await transaction((tx) => tickEvent(tx, night.id, eventId)));
}

/**
 * POST …/events/{eventId}/flush (anyone viewing; no body): sends the live message a paced
 * change held back. Answers `{ sent, retryInMs }`; ask again after `retryInMs` if given.
 */
export async function flush(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { client, night } = await resolveNightViewer(request, spectatorCode);
  // Cheap check without the lock: usually another device's flush or a later change sent it.
  const { data, error } = await client
    .from('events')
    .select('status, version, live_sent_version')
    .eq('id', eventId)
    .eq('game_night_id', night.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'That event could not be found.');
  if (data.status !== 'active' || data.live_sent_version >= data.version) {
    return jsonResponse({ sent: false, retryInMs: null });
  }
  return jsonResponse(await transaction((tx) => flushLive(tx, night.id, eventId)));
}

/** POST …/events/{eventId}/finish (host) */
export async function finishEventRoute(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  // The body is optional: `{ "confirm": true }` finishes despite the event type's warning.
  const text = await request.text();
  let confirm = false;
  if (text.trim()) {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A valid JSON request body is required.');
    }
    confirm = (body as { confirm?: unknown } | null)?.confirm === true;
  }
  const outcome = await transaction((tx) => finishEvent(tx, night.id, eventId, viewer, confirm));
  return jsonResponse(outcome);
}

/**
 * POST …/events/{eventId}/tiebreak (host) with `{ group, typeKey }` to start a tie-breaker
 * for that tied group, or `{ group, stand: true }` to let the tie stand.
 */
export async function tiebreakRoute(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const body = await readJson<{ group?: unknown; typeKey?: unknown; stand?: unknown }>(request);
  if (typeof body.group !== 'number' || !Number.isInteger(body.group) || body.group < 0) {
    invalid('Choose a tied group.');
  }
  const stand = body.stand === true;
  if (!stand && typeof body.typeKey !== 'string') invalid('Choose a tie-breaker or let it stand.');
  const outcome = await transaction((tx) =>
    breakTie(tx, night.id, eventId, viewer, {
      group: body.group as number,
      typeKey: body.typeKey,
      stand,
    }),
  );
  return jsonResponse({
    status: outcome.finished ? 'finished' : 'tiebreak',
    version: outcome.version,
    tiebreakEventId: outcome.eventId,
  });
}

/** POST …/events/{eventId}/tiebreak/back (host): back to the event while nothing is settled. */
export async function tiebreakBackRoute(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const outcome = await transaction((tx) => backFromTie(tx, night.id, eventId, viewer));
  return jsonResponse({ status: 'active', ...outcome });
}

/** POST …/events/{eventId}/cancel (host) */
export async function cancelEventRoute(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveForEvent(request, spectatorCode);
  const outcome = await transaction(async (tx) => {
    const cancelled = await cancelEvent(tx, night.id, eventId, viewer);
    // Teams that were never confirmed and named are discarded with their event.
    const [row] = await tx<{ team_set_id: string | null }[]>`
      select team_set_id from public.events where id = ${eventId}`;
    await discardUnreadySet(tx, row?.team_set_id ?? null);
    return cancelled;
  });
  return jsonResponse({ status: 'cancelled', ...outcome });
}

/**
 * GET …/events/{eventId}/view: `{ status, version, wakeAt, attention, teamSet, view,
 * audience, privateView }`.
 */
export async function eventView(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { client, night, viewer } = await resolveNightViewer(request, spectatorCode);
  const [
    { data: event, error },
    { data: players, error: playerError },
    { data: participants, error: participantError },
  ] = await Promise.all([
    client.from('events').select('*').eq('id', eventId).eq('game_night_id', night.id).maybeSingle(),
    client
      .from('event_players')
      .select('*, participants(display_name, player_token_hash, removed_at)')
      .eq('event_id', eventId)
      .order('joined_at'),
    client
      .from('participants')
      .select('id, player_token_hash, checked_in_at, away_at, removed_at')
      .eq('game_night_id', night.id),
  ]);
  if (error) throw error;
  if (playerError) throw playerError;
  if (participantError) throw participantError;
  if (!event) throw new HttpError(404, 'NOT_FOUND', 'That event could not be found.');
  const sets = await readTeamSets(client, event.team_set_id ? [event.team_set_id] : []);
  const teamData = event.team_set_id ? sets.get(event.team_set_id) : undefined;
  const projection = projectEvent(
    event as EventRow,
    (players ?? []).map(eventPlayerRow),
    viewer,
    teamNames(teamData),
  );
  const present = presentWithPhone(participants ?? []);
  return jsonResponse({
    status: event.status,
    version: event.version,
    wakeAt: toIso(event.wake_at),
    attention: projection.attention,
    teamSet:
      event.status === 'forming'
        ? teamSetFor(teamData, projection.actor.role === 'host', viewer.participantId, present)
        : null,
    ...(await viewWithAddresses(client, projection)),
  });
}

/** The caller's view and private part, with signed addresses for the files they show. */
async function viewWithAddresses(
  client: Parameters<typeof withFileAddresses>[0],
  projection: { view: unknown; audience: string | null; privateView: unknown },
) {
  const [view, privateView] = await withFileAddresses(client, [
    projection.view,
    projection.privateView,
  ]);
  return { view, audience: projection.audience, privateView };
}
