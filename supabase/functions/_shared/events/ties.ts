// The tie-breaker step. When an event type that uses tie-breakers reports unresolved ties
// at finish, the event waits in `tiebreak` with the tied groups in `tie`; nothing is scored
// yet. For each group the host runs a tie-breaker (a child event with only the tied
// entrants' players) or lets the tie stand. A tie-breaker that leaves some entrants level
// makes a new group of just those. Once every group is settled, the event type's `results`
// is called again with the tie-breaks and the event finishes as usual. While no group is
// settled the host can go back to the event exactly as it was.
//
// A tie for the tournament's win is settled the same way by a tie-breaker with no parent,
// hosted by the admin; its outcome is kept on the tournament when it completes.
import type { Viewer } from '../auth.ts';
import { lockTournament, sendLiveUpdate, type Tx } from '../db.ts';
import { HttpError } from '../errors.ts';
import {
  activateEvent,
  asStored,
  contextFor,
  eventActor,
  hostDisplayName,
  type LockedEvent,
  loadEventPlayers,
  loadEventTeams,
  lockEvent,
  mayNotScore,
  pluginFailure,
  recordResults,
  requireHost,
  requirePlugin,
  rosterFrom,
} from './engine.ts';
import { eventPlugin, tiebreakerPlugins, tournamentTiebreakerPlugin } from './registry.ts';
import type { EventPlugin, EventResults, Roster, TieBreak } from './types.ts';

interface TieGroup {
  place: number;
  ids: string[];
  /** How the group was settled, first to last; null until then. */
  order: string[][] | null;
  /** For a group made from entrants a tie-breaker left level: the group it came from. */
  root: number | null;
}

interface TieRecord {
  groups: TieGroup[];
  /** The running tie-breaker and the group it settles. */
  running: string | null;
  runningGroup: number | null;
}

function readTie(value: unknown): TieRecord {
  const tie = (value ?? {}) as Partial<TieRecord>;
  return {
    groups: Array.isArray(tie.groups) ? tie.groups.map((group) => ({ ...group })) : [],
    running: tie.running ?? null,
    runningGroup: tie.runningGroup ?? null,
  };
}

/** The tie as every caller sees it. */
export function publicTie(value: unknown) {
  const tie = readTie(value);
  return {
    groups: tie.groups.map((group) => ({
      place: group.place,
      ids: group.ids,
      settled: group.order !== null,
      order: group.order,
    })),
    available: tiebreakerPlugins().map((plugin) => ({ key: plugin.key, name: plugin.name })),
    running: tie.running,
  };
}

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

/** The ids results talk about: teams in a team event, players otherwise. */
function entrantIds(roster: Roster, team: boolean): string[] {
  return team
    ? roster.teams.map((entry) => entry.id)
    : roster.players.map((player) => player.participantId);
}

/** Whether `order` puts exactly `ids` in places, each once. */
function isOrderOf(order: unknown, ids: string[]): order is string[][] {
  if (!Array.isArray(order) || order.length === 0) return false;
  if (!order.every((place) => Array.isArray(place) && place.length > 0)) return false;
  const flat = (order as unknown[][]).flat();
  return (
    flat.every((id) => typeof id === 'string') &&
    new Set(flat).size === flat.length &&
    sameSet(flat as string[], ids)
  );
}

async function saveTie(tx: Tx, event: LockedEvent, tie: TieRecord) {
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events set tie = ${tx.json(tie as never)}, version = version + 1
    where id = ${event.id} returning version`;
  event.tie = tie;
  event.version = version;
  await sendLiveUpdate(tx, event.share_code_hash, { scope: 'event', eventId: event.id, version });
  return version;
}

/** Called by finish when the results report ties: the event waits for tie-breakers. */
export async function enterTiebreak(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  roster: Roster,
  results: EventResults,
) {
  const entrants = entrantIds(roster, plugin.kind === 'team');
  const seen = new Set<string>();
  for (const group of results.unresolved ?? []) {
    if (
      !Array.isArray(group.ids) ||
      group.ids.length < 2 ||
      !group.ids.every((id) => entrants.includes(id) && !seen.has(id))
    ) {
      throw new Error(
        `Event type ${plugin.key} reported a tie among unknown or repeated entrants.`,
      );
    }
    group.ids.forEach((id) => seen.add(id));
  }
  const tie: TieRecord = {
    groups: (results.unresolved ?? []).map((group) => ({
      place: group.place,
      ids: [...group.ids],
      order: null,
      root: null,
    })),
    running: null,
    runningGroup: null,
  };
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set status = 'tiebreak', tie = ${tx.json(tie as never)}, wake_at = null, version = version + 1
    where id = ${event.id} returning version`;
  event.status = 'tiebreak';
  event.tie = tie;
  event.version = version;
  await sendLiveUpdate(tx, event.share_code_hash, { scope: 'event', eventId: event.id, version });
  return { version, tie: publicTie(tie) };
}

/** Records how one group was settled, making new groups of entrants still level. */
function settleGroup(tie: TieRecord, index: number, order: string[][]) {
  const group = tie.groups[index];
  group.order = order.map((place) => [...place]);
  const rootIndex = group.root ?? index;
  const root = tie.groups[rootIndex];
  if (group.root !== null && root.order) {
    const at = root.order.findIndex((place) => sameSet(place, group.ids));
    if (at !== -1) root.order.splice(at, 1, ...order.map((place) => [...place]));
  }
  // Every entrant still level: the tie stands. Otherwise each level place is asked again.
  if (order.length === 1) return;
  const rootOrder = root.order ?? [];
  for (const place of order) {
    if (place.length < 2) continue;
    const at = rootOrder.findIndex((entry) => sameSet(entry, place));
    const ahead = rootOrder.slice(0, Math.max(0, at)).reduce((sum, entry) => sum + entry.length, 0);
    tie.groups.push({ place: root.place + ahead, ids: [...place], order: null, root: rootIndex });
  }
}

/** Finishes the waiting event once every group is settled; otherwise saves the tie. */
async function settleOrSave(tx: Tx, event: LockedEvent, tie: TieRecord) {
  if (tie.running !== null || tie.groups.some((group) => group.order === null)) {
    return { version: await saveTie(tx, event, tie), finished: false };
  }
  const plugin = requirePlugin(event.type_key);
  const playerRows = await loadEventPlayers(tx, event.id);
  const roster = rosterFrom(playerRows, await loadEventTeams(tx, event.id));
  const tieBreaks: TieBreak[] = tie.groups
    .filter((group) => group.root === null)
    .map((group) => ({ ids: group.ids, order: group.order as string[][] }));
  let results: EventResults;
  try {
    results = plugin.results(event.state, roster, contextFor(event), tieBreaks);
  } catch (error) {
    pluginFailure(error);
  }
  if (results.unresolved?.length) {
    throw new Error(`Event type ${plugin.key} reported a tie again after its tie-breaks.`);
  }
  await tx`update public.events set tie = ${tx.json(tie as never)} where id = ${event.id}`;
  const outcome = await recordResults(tx, event, plugin, playerRows, results, { tieBreaks });
  return { version: outcome.version, finished: true };
}

async function lockWaitingEvent(tx: Tx, gameNightId: string, eventId: string, viewer: Viewer) {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  if (event.status !== 'tiebreak') {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event is not waiting on a tie.');
  }
  const roster = rosterFrom(await loadEventPlayers(tx, eventId), []);
  requireHost(eventActor(viewer, event, roster));
  return event;
}

/** Inserts a tie-breaker event and starts it with the given players. */
async function startTiebreakerEvent(
  tx: Tx,
  context: Pick<
    LockedEvent,
    'game_night_id' | 'share_code_hash' | 'admin_participant_id' | 'admin_sits_out' | 'night_status'
  >,
  plugin: EventPlugin,
  options: {
    title: string;
    parent: LockedEvent | null;
    members: { participantId: string; teamId: string | null; leftAt?: string | Date | null }[];
  },
) {
  let config: unknown;
  try {
    config = asStored(plugin.validateConfig(undefined));
  } catch (error) {
    pluginFailure(error);
  }
  const setup = plugin.setup ? asStored(plugin.setup.initial(config as never)) : null;
  const parent = options.parent;
  const [row] = await tx<LockedEvent[]>`
    insert into public.events (
      game_night_id, type_key, title, position, allow_late_join, config, setup,
      parent_event_id, role, host_participant_id, team_set_id)
    values (
      ${context.game_night_id}, ${plugin.key}, ${options.title.slice(0, 60).trim()},
      ${parent ? parent.position : tx`(select coalesce(max(position) + 1, 0) from public.events where game_night_id = ${context.game_night_id})`},
      false, ${JSON.stringify(config ?? null)}::jsonb, ${setup === null ? null : tx.json(setup as never)},
      ${parent?.id ?? null}, 'tiebreaker', ${parent?.host_participant_id ?? null},
      ${parent?.team_set_id ?? null})
    returning *`;
  const child: LockedEvent = {
    ...row,
    night_status: context.night_status,
    share_code_hash: context.share_code_hash,
    admin_participant_id: context.admin_participant_id,
    admin_sits_out: context.admin_sits_out,
  };
  const version = await activateEvent(
    tx,
    child,
    plugin,
    setup,
    options.members,
    parent?.team_set_id ?? null,
  );
  return { eventId: child.id, version };
}

function requireTiebreaker(typeKey: unknown): EventPlugin {
  const plugin = typeof typeKey === 'string' ? eventPlugin(typeKey) : null;
  if (!plugin || plugin.role !== 'tiebreaker') {
    throw new HttpError(400, 'UNKNOWN_EVENT_TYPE', 'That tie-breaker is not available.');
  }
  return plugin;
}

/**
 * POST …/events/{id}/tiebreak: `{ group, typeKey }` starts a tie-breaker for that group,
 * `{ group, stand: true }` lets it stand.
 */
export async function breakTie(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
  input: { group: number; typeKey?: unknown; stand: boolean },
) {
  const event = await lockWaitingEvent(tx, gameNightId, eventId, viewer);
  const tie = readTie(event.tie);
  const group = tie.groups[input.group];
  if (!group || group.order !== null) {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'That tie has already been settled.');
  }
  if (tie.running !== null) {
    throw new HttpError(409, 'TIEBREAK_RUNNING', 'Finish or cancel the running tie-breaker first.');
  }
  if (input.stand) {
    settleGroup(tie, input.group, [[...group.ids]]);
    const outcome = await settleOrSave(tx, event, tie);
    return { ...outcome, eventId: null };
  }
  const plugin = requireTiebreaker(input.typeKey);
  const parentPlugin = requirePlugin(event.type_key);
  const rows = await loadEventPlayers(tx, eventId);
  const team = parentPlugin.kind === 'team';
  const members = rows
    .filter(
      (row) =>
        !mayNotScore(parentPlugin, event, event, row) &&
        group.ids.includes(team ? (row.team_id ?? '') : row.participant_id),
    )
    .map((row) => ({
      participantId: row.participant_id,
      teamId: row.team_id,
      leftAt: row.left_at,
    }));
  const started = await startTiebreakerEvent(tx, event, plugin, {
    title: `Tie-breaker: ${event.title}`,
    parent: event,
    members,
  });
  tie.running = started.eventId;
  tie.runningGroup = input.group;
  await saveTie(tx, event, tie);
  return { version: event.version, finished: false, eventId: started.eventId };
}

/** POST …/events/{id}/tiebreak/back: the event runs again exactly as it was. */
export async function backFromTie(tx: Tx, gameNightId: string, eventId: string, viewer: Viewer) {
  const event = await lockWaitingEvent(tx, gameNightId, eventId, viewer);
  const tie = readTie(event.tie);
  if (tie.groups.some((group) => group.order !== null)) {
    throw new HttpError(
      409,
      'TIE_SETTLED',
      'Part of the tie has been settled, so the event cannot go back.',
    );
  }
  await cancelChildren(tx, event);
  const plugin = requirePlugin(event.type_key);
  const wakeAt = plugin.wakeAt?.(event.state) ?? null;
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set status = 'active', tie = null, wake_at = ${wakeAt}, version = version + 1
    where id = ${event.id} returning version`;
  await sendLiveUpdate(tx, event.share_code_hash, { scope: 'event', eventId: event.id, version });
  return { version };
}

async function cancelChildren(tx: Tx, event: LockedEvent) {
  const cancelled = await tx<{ id: string; version: number }[]>`
    update public.events
    set status = 'cancelled', wake_at = null, version = version + 1
    where parent_event_id = ${event.id} and status in ('pending', 'forming', 'active')
    returning id, version`;
  for (const child of cancelled) {
    await sendLiveUpdate(tx, event.share_code_hash, {
      scope: 'event',
      eventId: child.id,
      version: child.version,
    });
  }
}

/**
 * Before an event is cancelled: an event waiting on a tie takes its running tie-breaker
 * with it, and a cancelled tie-breaker returns its event to the tie screen.
 */
export async function cancelTiebreakers(tx: Tx, event: LockedEvent) {
  if (event.status === 'tiebreak') await cancelChildren(tx, event);
  if (event.parent_event_id) {
    const parent = await lockEvent(tx, event.game_night_id, event.parent_event_id);
    const tie = readTie(parent.tie);
    if (parent.status === 'tiebreak' && tie.running === event.id) {
      tie.running = null;
      tie.runningGroup = null;
      await saveTie(tx, parent, tie);
    }
  }
}

/**
 * Finishes a tie-breaker: its order is stored (no scores), then applied to the tie it
 * settles, or to the tournament's tie for the win.
 */
export async function finishTiebreaker(
  tx: Tx,
  event: LockedEvent,
  roster: Roster,
  results: EventResults,
) {
  const ids = entrantIds(roster, roster.teams.length > 0);
  if (!isOrderOf(results.order, ids)) {
    throw new Error(`Tie-breaker ${event.type_key} did not put every entrant in a place.`);
  }
  const order = results.order;
  const names = await tx<{ id: string; display_name: string }[]>`
    select id, display_name from public.participants where game_night_id = ${event.game_night_id}`;
  const stored = asStored({ players: {}, ids, order, host: hostDisplayName(event, names) });
  const [finished] = await tx<{ version: number }[]>`
    select version from public.finish_event(${event.id}, ${tx.json(stored as never)}, '[]'::jsonb)`;
  await sendLiveUpdate(tx, event.share_code_hash, {
    scope: 'event',
    eventId: event.id,
    version: finished.version,
  });
  if (event.parent_event_id) {
    const parent = await lockEvent(tx, event.game_night_id, event.parent_event_id);
    const tie = readTie(parent.tie);
    if (parent.status === 'tiebreak' && tie.running === event.id && tie.runningGroup !== null) {
      settleGroup(tie, tie.runningGroup, order);
      tie.running = null;
      tie.runningGroup = null;
      await settleOrSave(tx, parent, tie);
    }
  } else {
    await settleTournamentTie(tx, event.game_night_id);
  }
  return { version: finished.version, results: stored };
}

// ---------------------------------------------------------------------------------------
// The tournament's tie for the win.

interface TournamentTie {
  /** Players still level for first place (fewer than two: no tie). */
  tied: { id: string; displayName: string }[];
  /** How earlier tournament tie-breakers ordered the players level on the top score. */
  order: string[][] | null;
  /** Whether the tie is settled: one player first, or the tie was let stand. */
  decided: boolean;
}

async function tournamentTie(tx: Tx, gameNightId: string): Promise<TournamentTie> {
  const players = await tx<{ id: string; display_name: string; score: number }[]>`
    select id, display_name, score from public.participants
    where game_night_id = ${gameNightId} and removed_at is null
    order by created_at, id`;
  const top = Math.max(0, ...players.map((player) => player.score));
  const leaders = top > 0 ? players.filter((player) => player.score === top) : [];
  if (leaders.length < 2) return { tied: [], order: null, decided: true };
  // Tie-breakers already played for this tie, applied in turn. One that no longer matches
  // the players level (scores changed since) is ignored.
  const breakers = await tx<{ results: { ids?: string[]; order?: string[][] } }[]>`
    select results from public.events
    where game_night_id = ${gameNightId} and role = 'tiebreaker'
      and parent_event_id is null and status = 'finished'
    order by finished_at, created_at`;
  let order: string[][] = [leaders.map((player) => player.id)];
  let applied = false;
  const stood: string[][] = [];
  for (const { results } of breakers) {
    if (!Array.isArray(results?.ids) || !isOrderOf(results.order, results.ids)) continue;
    const at = order.findIndex((place) => sameSet(place, results.ids as string[]));
    if (at === -1) continue;
    order = [...order.slice(0, at), ...(results.order as string[][]), ...order.slice(at + 1)];
    applied = true;
    if ((results.order as string[][]).length === 1) stood.push(results.ids);
  }
  const first = order[0];
  const names = new Map(players.map((player) => [player.id, player.display_name]));
  return {
    tied: first.length > 1 ? first.map((id) => ({ id, displayName: names.get(id) ?? '' })) : [],
    order: applied ? order : null,
    decided: first.length === 1 || stood.some((place) => sameSet(place, first)),
  };
}

async function completeWith(tx: Tx, gameNightId: string, winnerTiebreak: unknown) {
  await tx`
    select 1 from public.complete_game_night(
      ${gameNightId}::uuid, ${winnerTiebreak === null ? null : tx.json(winnerTiebreak as never)}::jsonb)`;
}

/** After a tournament tie-breaker: completes the tournament if the win is now settled. */
async function settleTournamentTie(tx: Tx, gameNightId: string) {
  const [night] = await tx<{ status: string }[]>`
    select status from public.game_nights where id = ${gameNightId}`;
  if (night?.status !== 'active') return;
  const [live] = await tx`
    select 1 from public.events
    where game_night_id = ${gameNightId} and status in ('forming', 'active', 'tiebreak')`;
  if (live) return;
  const tie = await tournamentTie(tx, gameNightId);
  if (!tie.decided) return;
  await completeWith(tx, gameNightId, tie.order ? { order: tie.order } : null);
}

/**
 * Completes the tournament. Players level on the top score need a choice first: joint
 * winners, or the registry's tournament tie-breaker among them, hosted by the admin.
 */
export async function completeTournament(
  tx: Tx,
  gameNightId: string,
  ties: 'joint' | 'tiebreak' | null,
): Promise<{ status: 'completed' | 'tiebreak'; eventId?: string }> {
  await lockTournament(tx, gameNightId);
  const [night] = await tx<
    {
      id: string;
      status: string;
      share_code_hash: string;
      admin_participant_id: string | null;
      admin_sits_out: boolean;
    }[]
  >`
    select id, status, share_code_hash, admin_participant_id, admin_sits_out
    from public.game_nights where id = ${gameNightId}`;
  if (!night) throw new HttpError(404, 'NOT_FOUND', 'This tournament could not be found.');
  const [{ players }] = await tx<{ players: number }[]>`
    select count(*)::int as players from public.participants where game_night_id = ${gameNightId}`;
  if (players === 0) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Add at least one participant before ending the game.',
    );
  }
  const [live] = await tx`
    select 1 from public.events
    where game_night_id = ${night.id} and status in ('forming', 'active', 'tiebreak')`;
  if (live) {
    throw new HttpError(
      409,
      'EVENT_ACTIVE',
      'Finish or cancel the running event before ending the tournament.',
    );
  }
  const tie = await tournamentTie(tx, night.id);
  if (night.status === 'active' && !tie.decided) {
    if (ties === null) {
      const names = tie.tied.map((player) => player.displayName);
      const listed = `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      throw new HttpError(409, 'TIE_UNDECIDED', `${listed} are level on the top score.`, {
        tied: tie.tied.map((player) => ({
          participantId: player.id,
          displayName: player.displayName,
        })),
      });
    }
    if (ties === 'tiebreak') {
      const plugin = tournamentTiebreakerPlugin();
      const started = await startTiebreakerEvent(
        tx,
        { ...night, game_night_id: night.id, night_status: night.status },
        plugin,
        {
          title: 'Tournament tie-breaker',
          parent: null,
          members: tie.tied.map((player) => ({ participantId: player.id, teamId: null })),
        },
      );
      return { status: 'tiebreak', eventId: started.eventId };
    }
    await completeWith(tx, night.id, {
      joint: true,
      order: tie.order ?? [tie.tied.map((player) => player.id)],
    });
    return { status: 'completed' };
  }
  await completeWith(tx, night.id, tie.order ? { order: tie.order } : null);
  return { status: 'completed' };
}
