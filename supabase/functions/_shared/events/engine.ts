// The event engine: the only code that runs an event type's rules against stored state.
//
// Every change to a started event happens inside one transaction holding the event's row
// lock (and the tournament's row lock first when players or the live event change), so
// actions are applied one at a time in arrival order. A change that leaves the state equal
// by value changes no version and sends nothing; any other change increases the version
// and sends one live-update message carrying the public view, the event type's public
// `broadcast` value, and which audiences' private views changed (see live.ts).
import { recordUsage, setupLibrary } from '../library.ts';
import { resolveEventActor, type Viewer } from '../auth.ts';
import { lockTournament, sendLiveUpdate, type Tx } from '../db.ts';
import { HttpError } from '../errors.ts';
import {
  audienceKey,
  audienceTag,
  fingerprint,
  MAX_PUBLIC_VIEW_CHARS,
  PUBLIC_VIEWER,
  privatePart,
  type PrivatePart,
} from './live.ts';
import { eventPlugin } from './registry.ts';
import { cancelTiebreakers, enterTiebreak, finishTiebreaker } from './ties.ts';
import {
  type Actor,
  type EventContext,
  EventError,
  type EventPlugin,
  type EventResults,
  type Roster,
  type RosterPlayer,
} from './types.ts';

export type EventStatus = 'pending' | 'forming' | 'active' | 'tiebreak' | 'finished' | 'cancelled';

/** An event row as stored, from either database client. */
export interface EventRow {
  id: string;
  game_night_id: string;
  type_key: string;
  title: string;
  position: number;
  version: number;
  status: EventStatus;
  allow_late_join: boolean;
  config: unknown;
  setup: unknown;
  state: unknown;
  results: unknown;
  team_set_id: string | null;
  excluded_participant_ids: string[];
  barred_participant_ids: string[];
  host_participant_id: string | null;
  host_offer_participant_id: string | null;
  wake_at: string | Date | null;
  started_at: string | Date | null;
  finished_at: string | Date | null;
  /** Tie-breakers: the event whose tie this settles; null for a tournament tie. */
  parent_event_id?: string | null;
  role?: 'event' | 'tiebreaker';
  /** While waiting on tie-breakers: the tied groups and how each was settled. */
  tie?: unknown;
  /** Fingerprints of each audience's private view as last sent (see live.ts). */
  view_hashes?: Record<string, string> | null;
  /** When the last live message with a public view was sent, and for which version. */
  live_sent_at?: string | Date | null;
  live_sent_version?: number;
  /** The size of that message, which sets the pace of the next. */
  live_sent_bytes?: number | null;
}

/** An event_players row joined with the player's name and device. */
export interface EventPlayerRow {
  event_id: string;
  participant_id: string;
  team_id: string | null;
  joined_late: boolean;
  left_at: string | Date | null;
  barred: boolean;
  display_name: string;
  has_device: boolean;
  /** Whether the participant is removed from the tournament now. */
  removed?: boolean;
}

/** The tournament fields the engine needs. */
export interface NightRow {
  id: string;
  status: string;
  share_code_hash: string;
  admin_participant_id: string | null;
  admin_sits_out: boolean;
}

/** A tournament player, for the implicit roster of a pending event. */
export interface ParticipantRow {
  id: string;
  display_name: string;
  player_token_hash?: string | null;
  has_device?: boolean;
  checked_in_at: string | Date | null;
  away_at: string | Date | null;
  removed_at: string | Date | null;
}

export type RosterReason =
  'excluded' | 'away' | 'removed' | 'no_phone' | 'barred' | 'admin_sitting_out';

const STARTED: EventStatus[] = ['forming', 'active'];

export function toIso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function hasDevice(row: ParticipantRow): boolean {
  return row.has_device ?? Boolean(row.player_token_hash);
}

// ---------------------------------------------------------------------------------------
// Pure helpers, shared with the snapshot.

export function requirePlugin(typeKey: string): EventPlugin {
  const plugin = eventPlugin(typeKey);
  if (!plugin) {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event type is not available.');
  }
  return plugin;
}

/**
 * Why a player left. Becoming a host who may not play bars them; otherwise a player who is
 * removed from the tournament left as removed, and anyone else left as away.
 */
function leftReason(row: EventPlayerRow): 'away' | 'removed' | 'host' {
  if (row.barred) return 'host';
  return row.removed ? 'removed' : 'away';
}

export function rosterFrom(
  rows: EventPlayerRow[],
  teams: { id: string; name: string }[] = [],
): Roster {
  return {
    players: rows.map((row): RosterPlayer => ({
      participantId: row.participant_id,
      displayName: row.display_name,
      teamId: row.team_id,
      joinedLate: row.joined_late,
      hasDevice: row.has_device,
      left: Boolean(row.left_at) || row.barred,
      ...(row.left_at || row.barred ? { leftReason: leftReason(row) } : {}),
    })),
    // The teams taking part: those with at least one player in the event.
    teams: teams.filter((team) => rows.some((row) => row.team_id === team.id)),
  };
}

/** An event_players row read through the data API, with its participant embedded. */
export function eventPlayerRow(row: Record<string, unknown>): EventPlayerRow {
  const participant = (row.participants ?? {}) as {
    display_name?: string;
    player_token_hash?: string | null;
    removed_at?: string | null;
  };
  return {
    event_id: row.event_id as string,
    participant_id: row.participant_id as string,
    team_id: (row.team_id as string | null) ?? null,
    joined_late: Boolean(row.joined_late),
    left_at: (row.left_at as string | null) ?? null,
    barred: Boolean(row.barred),
    display_name: participant.display_name ?? '',
    has_device: Boolean(participant.player_token_hash),
    removed: Boolean(participant.removed_at),
  };
}

export function contextFor(event: EventRow, now = new Date()): EventContext<unknown, unknown> {
  return { config: event.config, setup: event.setup, now, random: Math.random };
}

/** The event fields the play rule reads. */
export type PlayRuleEvent = Pick<
  EventRow,
  'excluded_participant_ids' | 'barred_participant_ids' | 'host_participant_id'
>;
/** The tournament fields the play rule reads. */
export type PlayRuleNight = Pick<NightRow, 'admin_participant_id' | 'admin_sits_out'>;

/**
 * Whether this participant hosts the event now (the admin hosts when nobody else does) and
 * the event type does not let its host play.
 */
export function hostsWithoutPlaying(
  plugin: EventPlugin,
  event: PlayRuleEvent,
  night: PlayRuleNight,
  participantId: string,
): boolean {
  if (plugin.hostCanPlay) return false;
  return (event.host_participant_id ?? night.admin_participant_id) === participantId;
}

/**
 * The one rule for who may play in an event, and so score in it: why this participant may
 * not play right now, or null when they may. Every way into an event applies it: the roster
 * at the start, the team draft and its arrivals, beginning after naming, late arrivals and
 * returns from away. Those who may play: checked in, present and not removed; not left out
 * of this event or barred from it (a host who stopped playing by confirmation); not the
 * admin while the admin sits out; not the current host where the type's host cannot play
 * (this lapses when hosting moves on, unlike a confirmed bar); with a phone where an
 * individual event needs one.
 */
export function playBlock(
  plugin: EventPlugin,
  event: PlayRuleEvent,
  participant: ParticipantRow,
  night: PlayRuleNight,
): RosterReason | null {
  const id = participant.id;
  if (participant.removed_at) return 'removed';
  if (!participant.checked_in_at || participant.away_at) return 'away';
  if (event.excluded_participant_ids.includes(id)) return 'excluded';
  if (event.barred_participant_ids.includes(id)) return 'barred';
  if (id === night.admin_participant_id && night.admin_sits_out) return 'admin_sitting_out';
  if (hostsWithoutPlaying(plugin, event, night, id)) return 'barred';
  if (plugin.kind === 'individual' && plugin.needsPhones && !hasDevice(participant)) {
    return 'no_phone';
  }
  return null;
}

/**
 * The last line of defence when results are recorded: a player row that must not score
 * whatever the event type's results say. Barred rows and ids, players left out, and the
 * current host where the type's host cannot play. (Presence and the admin's sit-out choice
 * are decided when players enter the event: a player who leaves keeps their results, and
 * sitting out applies to events that start afterwards.)
 */
export function mayNotScore(
  plugin: EventPlugin,
  event: PlayRuleEvent,
  night: PlayRuleNight,
  row: Pick<EventPlayerRow, 'participant_id' | 'barred'>,
): boolean {
  return (
    row.barred ||
    event.barred_participant_ids.includes(row.participant_id) ||
    event.excluded_participant_ids.includes(row.participant_id) ||
    hostsWithoutPlaying(plugin, event, night, row.participant_id)
  );
}

/** Why each tournament player would or would not play a pending event (see `playBlock`). */
export function implicitRoster(
  plugin: EventPlugin,
  event: PlayRuleEvent,
  participants: ParticipantRow[],
  night: PlayRuleNight,
): { participantId: string; displayName: string; playing: boolean; reason: RosterReason | null }[] {
  return participants
    .filter((row) => row.checked_in_at)
    .map((row) => {
      const reason = playBlock(plugin, event, row, night);
      return { participantId: row.id, displayName: row.display_name, playing: !reason, reason };
    });
}

/** The caller as an actor of this event. */
export function eventActor(
  viewer: Pick<Viewer, 'isAdmin' | 'participantId'>,
  event: Pick<EventRow, 'host_participant_id' | 'status'>,
  roster: Roster,
): Exclude<Actor, { role: 'system' }> {
  const present = roster.players
    .filter((player) => !player.left)
    .map((player) => player.participantId);
  const role = resolveEventActor(viewer, event, present);
  const ownId = event.host_participant_id ?? viewer.participantId;
  if (role === 'host') {
    return { role, participantId: ownId && present.includes(ownId) ? ownId : null };
  }
  if (role === 'player' && viewer.participantId) {
    return { role, participantId: viewer.participantId };
  }
  return { role: 'viewer', participantId: viewer.participantId };
}

/** What a started event looks like to one caller. Never returns state unprojected. */
export function projectEvent(
  event: EventRow,
  playerRows: EventPlayerRow[],
  viewer: Pick<Viewer, 'isAdmin' | 'participantId'>,
  teams: { id: string; name: string }[] = [],
) {
  const plugin = eventPlugin(event.type_key);
  const roster = rosterFrom(playerRows, teams);
  const actor = eventActor(viewer, event, roster);
  const live = STARTED.includes(event.status) && event.state !== null && plugin;
  const ctx = contextFor(event);
  const running = live && event.status === 'active';
  const own = running && live ? ownView(live, event.state, actor, roster, ctx) : null;
  return {
    actor,
    view: own ? own.view : null,
    audience: own ? own.audience : null,
    privateView: own ? own.privateView : null,
    attention: running && live ? publicAttention(live, event.state, roster) : null,
  };
}

/** An actor's view, with the audience it belongs to and how it differs from the public view. */
export function ownView(
  plugin: EventPlugin,
  state: unknown,
  actor: Actor,
  roster: Roster,
  ctx: EventContext<unknown, unknown>,
): { view: unknown; audience: string | null; privateView: PrivatePart | null } {
  const view = plugin.view(state, actor, roster, ctx);
  const audience = audienceKey(actor);
  if (!audience) return { view, audience, privateView: null };
  const publicView = plugin.view(state, PUBLIC_VIEWER, roster, ctx);
  return { view, audience, privateView: privatePart(asStored(view), asStored(publicView)) };
}

/** The event type's attention banner in the shape screens receive. */
export function publicAttention(plugin: EventPlugin, state: unknown, roster: Roster) {
  const attention = plugin.attention?.(state, roster);
  return attention
    ? {
        message: attention.message,
        participantIds: attention.participantIds,
        ...(attention.teamIds ? { teamIds: attention.teamIds } : {}),
        deadline: attention.deadline ? attention.deadline.toISOString() : null,
      }
    : null;
}

/** Everyone with a private view of a running event: the host, then each present player. */
function audienceActors(event: LockedEvent, roster: Roster): Actor[] {
  const actors: Actor[] = [
    eventActor(
      {
        isAdmin: event.host_participant_id === null,
        participantId: event.host_participant_id ?? event.admin_participant_id,
      },
      event,
      roster,
    ),
  ];
  for (const player of roster.players) {
    if (player.left) continue;
    actors.push(eventActor({ isAdmin: false, participantId: player.participantId }, event, roster));
  }
  return actors;
}

/**
 * The public view of a state, and a fingerprint of each audience's private part. A view
 * the event type cannot make for an audience gets a fresh fingerprint, so it reloads.
 */
async function liveViews(event: LockedEvent, plugin: EventPlugin, state: unknown, roster: Roster) {
  const ctx = contextFor(event);
  const publicView = asStored(plugin.view(state, PUBLIC_VIEWER, roster, ctx));
  const hashes: Record<string, string> = {};
  for (const actor of audienceActors(event, roster)) {
    const key = audienceKey(actor);
    if (!key || key in hashes) continue;
    try {
      const own = asStored(plugin.view(state, actor, roster, ctx));
      hashes[key] = fingerprint(privatePart(own, publicView));
    } catch {
      hashes[key] = crypto.randomUUID();
    }
  }
  return { publicView, hashes };
}

function budget(name: string, fallback: number): number {
  const raw = Number(Deno.env.get(name) ?? '');
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/** Live messages use at most this share of the service's budget, leaving the rest spare. */
const LIVE_BUDGET_SHARE = 0.6;
const MIN_LIVE_INTERVAL_MS = 200;
const MAX_LIVE_INTERVAL_MS = 5000;

/**
 * The least time between two live messages for one event. The live-update service counts
 * every delivery to every device, and its bytes, against per-second budgets (100 messages
 * and 100,000 bytes on the local stack: LIVE_BUDGET_MESSAGES and LIVE_BUDGET_BYTES), and
 * stops delivering once one is exceeded. So the pace follows the number of devices (the
 * event's players plus a few screens) and the size of the last message. Each message
 * carries the latest public view, so a change held back is not lost.
 */
export function liveIntervalMs(devices: number, lastBytes: number): number {
  const messages = budget('LIVE_BUDGET_MESSAGES', 100) * LIVE_BUDGET_SHARE;
  const bytes = budget('LIVE_BUDGET_BYTES', 100_000) * LIVE_BUDGET_SHARE;
  const wanted = Math.max((1000 * devices) / messages, (1000 * devices * lastBytes) / bytes);
  return Math.round(Math.min(MAX_LIVE_INTERVAL_MS, Math.max(MIN_LIVE_INTERVAL_MS, wanted)));
}

/** The devices likely to receive an event's messages: its players and a few screens. */
function likelyDevices(roster: Roster): number {
  return roster.players.length + 3;
}

/** How long until the next live message may be sent for this event (0: now). */
function liveWaitMs(event: LockedEvent, roster: Roster, now = Date.now()): number {
  if (!event.live_sent_at) return 0;
  const interval = liveIntervalMs(likelyDevices(roster), event.live_sent_bytes ?? 0);
  return Math.max(0, new Date(event.live_sent_at).getTime() + interval - now);
}

/** The live message for a running event's new state, and the fingerprints to keep. */
async function liveMessage(
  event: LockedEvent,
  plugin: EventPlugin,
  state: unknown,
  roster: Roster,
  version: number,
  wakeAt: Date | null,
) {
  const { publicView, hashes } = await liveViews(event, plugin, state, roster);
  const previous = event.view_hashes ?? {};
  const changed = Object.keys(hashes).filter((key) => previous[key] !== hashes[key]);
  const live = plugin.broadcast ? asStored(plugin.broadcast(state, roster)) : undefined;
  const shown = {
    view: publicView,
    attention: publicAttention(plugin, state, roster),
    wakeAt: wakeAt ? wakeAt.toISOString() : null,
  };
  const fits = JSON.stringify(shown).length <= MAX_PUBLIC_VIEW_CHARS;
  const payload = {
    scope: 'event',
    eventId: event.id,
    version,
    // The version the previous message carried: a device holding less missed one.
    since: event.live_sent_version ?? 0,
    // The public view supersedes the type's `broadcast` value; it is sent only without one.
    ...(fits ? { public: shown } : { reload: true }),
    ...(!fits && live !== undefined && live !== null ? { live } : {}),
    // Audiences by tag (see audienceTag) to keep messages small: the pace depends on size.
    changed: changed.map(audienceTag),
  };
  return { hashes, payload, bytes: JSON.stringify(payload).length };
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left)) {
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]))
    );
  }
  if (typeof left === 'object') {
    if (Array.isArray(right)) return false;
    const a = left as Record<string, unknown>;
    const b = right as Record<string, unknown>;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameValue(a[key], b[key]))
    );
  }
  return false;
}

/** JSON round trip: what would be stored, so comparisons ignore undefined fields. */
export function asStored<T>(value: T): T {
  return value === undefined ? (null as T) : JSON.parse(JSON.stringify(value));
}

export function pluginFailure(error: unknown): never {
  if (error instanceof EventError) {
    const status =
      error.code === 'ACTION_NOT_ALLOWED'
        ? 403
        : error.code === 'INVALID_ACTION' || error.code === 'VALIDATION_ERROR'
          ? 400
          : 409;
    throw new HttpError(status, error.code, error.message);
  }
  throw error;
}

// ---------------------------------------------------------------------------------------
// Locked reads and the one write path for state.

export interface LockedEvent extends EventRow {
  night_status: string;
  share_code_hash: string;
  admin_participant_id: string | null;
  admin_sits_out: boolean;
}

export async function lockEvent(
  tx: Tx,
  gameNightId: string,
  eventId: string,
): Promise<LockedEvent> {
  const [row] = await tx<LockedEvent[]>`
    select event.*, night.status as night_status, night.share_code_hash,
           night.admin_participant_id, night.admin_sits_out
    from public.events as event
    join public.game_nights as night on night.id = event.game_night_id
    where event.id = ${eventId} and event.game_night_id = ${gameNightId}
    for update of event`;
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'That event could not be found.');
  return row;
}

/** The named teams of an event's players, in team order. */
export async function loadEventTeams(tx: Tx, eventId: string) {
  return await tx<{ id: string; name: string }[]>`
    select team.id, coalesce(team.name, 'Team ' || (team.position + 1)) as name
    from public.set_teams as team
    where team.id in (
      select team_id from public.event_players where event_id = ${eventId} and team_id is not null)
    order by team.position`;
}

/** The roster an event type sees: its players and the teams taking part. */
export async function loadRoster(tx: Tx, eventId: string): Promise<Roster> {
  const [rows, teams] = await Promise.all([
    loadEventPlayers(tx, eventId),
    loadEventTeams(tx, eventId),
  ]);
  return rosterFrom(rows, teams);
}

export async function loadEventPlayers(tx: Tx, eventId: string): Promise<EventPlayerRow[]> {
  return await tx<EventPlayerRow[]>`
    select player.event_id, player.participant_id, player.team_id, player.joined_late,
           player.left_at, player.barred, participant.display_name,
           participant.player_token_hash is not null as has_device,
           participant.removed_at is not null as removed
    from public.event_players as player
    join public.participants as participant on participant.id = player.participant_id
    where player.event_id = ${eventId}
    order by player.joined_at, participant.created_at, participant.id`;
}

/**
 * Stores a new state if it differs by value: increases the version, records the next
 * wake time, and sends one live update with the event type's broadcast value.
 */
export async function commitState(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  next: unknown,
  roster: Roster,
  wakeOverride?: { wakeAt: Date | null },
  /** Actions and ticks keep to the live-message pace; see liveIntervalMs. */
  paced = false,
): Promise<{ changed: boolean; version: number; state: unknown; deferred?: boolean }> {
  const stored = asStored(next);
  const wakeAt = wakeOverride ? wakeOverride.wakeAt : (plugin.wakeAt?.(stored) ?? null);
  if (sameValue(stored, event.state)) {
    const previousWake = event.wake_at ? new Date(event.wake_at).getTime() : null;
    if ((wakeAt?.getTime() ?? null) !== previousWake) {
      await tx`update public.events set wake_at = ${wakeAt} where id = ${event.id}`;
      event.wake_at = wakeAt;
    }
    return { changed: false, version: event.version, state: event.state };
  }
  await recordNewlyUsed(tx, event, plugin, event.state, stored);
  // Too soon after the last message: store the change and let a later message (or a
  // flush, see flushLive) carry it. Audiences are compared with what was last sent.
  if (event.status === 'active' && paced && liveWaitMs(event, roster) > 0) {
    const [{ version }] = await tx<{ version: number }[]>`
      update public.events
      set state = ${tx.json(stored as never)}, version = version + 1, wake_at = ${wakeAt}
      where id = ${event.id}
      returning version`;
    event.state = stored;
    event.version = version;
    event.wake_at = wakeAt;
    return { changed: true, version, state: stored, deferred: true };
  }
  // Views are only worked out for a running event; other statuses reload as before.
  const message =
    event.status === 'active'
      ? await liveMessage(event, plugin, stored, roster, event.version + 1, wakeAt)
      : null;
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set state = ${tx.json(stored as never)}, version = version + 1, wake_at = ${wakeAt},
        view_hashes = coalesce(${message ? tx.json(message.hashes) : null}::jsonb, view_hashes),
        live_sent_at = case when ${message !== null} then now() else live_sent_at end,
        live_sent_bytes = coalesce(${message ? message.bytes : null}::integer, live_sent_bytes),
        live_sent_version = case when ${message !== null} then version + 1
                                 else live_sent_version end
    where id = ${event.id}
    returning version`;
  event.state = stored;
  event.version = version;
  event.wake_at = wakeAt;
  if (message) {
    event.view_hashes = message.hashes;
    event.live_sent_at = new Date();
    event.live_sent_version = version;
    event.live_sent_bytes = message.bytes;
    await sendLiveUpdate(tx, event.share_code_hash, { ...message.payload, version });
  } else {
    const live = plugin.broadcast ? asStored(plugin.broadcast(stored, roster)) : undefined;
    await sendLiveUpdate(tx, event.share_code_hash, {
      scope: 'event',
      eventId: event.id,
      version,
      ...(live !== undefined && live !== null ? { live } : {}),
    });
  }
  return { changed: true, version, state: stored };
}

/**
 * Records at once the library items a running event's new state uses and its previous
 * state did not (the type's `usedItemIds`), so an item counts as used the moment a room has
 * seen it. They are recorded against the tournament, so deleting it frees them again.
 */
async function recordNewlyUsed(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  previous: unknown,
  next: unknown,
) {
  if (!plugin.usedItemIds || event.status !== 'active') return;
  let added: string[];
  try {
    const before = new Set(previous === null ? [] : plugin.usedItemIds(previous));
    added = plugin.usedItemIds(next).filter((id) => !before.has(id));
  } catch (error) {
    // Finishing or cancelling records them again; a faulty type must not stop play.
    console.error('usedItemIds failed', error);
    return;
  }
  await recordUsage(tx, event, added);
}

/**
 * Sends the live message a paced change held back, once the pace allows. Anyone viewing
 * may ask; a device whose action was held back asks shortly after.
 */
export async function flushLive(
  tx: Tx,
  gameNightId: string,
  eventId: string,
): Promise<{ sent: boolean; retryInMs: number | null }> {
  const event = await lockEvent(tx, gameNightId, eventId);
  if (event.status !== 'active' || (event.live_sent_version ?? 0) >= event.version) {
    return { sent: false, retryInMs: null };
  }
  const roster = await loadRoster(tx, eventId);
  const wait = liveWaitMs(event, roster);
  if (wait > 0) return { sent: false, retryInMs: wait };
  const plugin = requirePlugin(event.type_key);
  const wakeAt = event.wake_at ? new Date(event.wake_at) : null;
  const message = await liveMessage(event, plugin, event.state, roster, event.version, wakeAt);
  await tx`
    update public.events
    set view_hashes = ${tx.json(message.hashes)}, live_sent_at = now(),
        live_sent_version = ${event.version}, live_sent_bytes = ${message.bytes}
    where id = ${event.id}`;
  await sendLiveUpdate(tx, event.share_code_hash, message.payload);
  return { sent: true, retryInMs: null };
}

export function requireHost(actor: Actor) {
  if (actor.role !== 'host') {
    throw new HttpError(403, 'ACTION_NOT_ALLOWED', "Only the event's host can do this.");
  }
}

// ---------------------------------------------------------------------------------------
// Lifecycle.

export interface StartOutcome {
  version: number;
  setupChanges: string[];
}

/** A pending event checked and ready to start: its players and validated setup. */
export interface PreparedStart {
  event: LockedEvent;
  plugin: EventPlugin;
  participants: ParticipantRow[];
  playing: { participantId: string; displayName: string }[];
  setup: unknown;
  setupChanges: string[];
}

/**
 * Locks and checks a pending event its host wants to start: the tournament is running, no
 * other event is, the players are within the type's limits, and setup is complete (setup
 * never saved starts from the type's initial setup).
 */
export async function prepareStart(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
): Promise<PreparedStart> {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  requireHost(eventActor(viewer, event, { players: [], teams: [] }));
  if (event.night_status !== 'active') {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'Start the tournament first.');
  }
  if (event.status !== 'pending') {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event has already started.');
  }
  const plugin = requirePlugin(event.type_key);
  const [running] = await tx`
    select id from public.events
    where game_night_id = ${gameNightId} and status in ('forming', 'active', 'tiebreak')`;
  if (running) throw new HttpError(409, 'EVENT_ACTIVE', 'Another event is still running.');

  const participants = await tx<ParticipantRow[]>`
    select id, display_name, player_token_hash is not null as has_device,
           checked_in_at, away_at, removed_at
    from public.participants
    where game_night_id = ${gameNightId}
    order by created_at, id`;
  const playing = implicitRoster(plugin, event, participants, event).filter((row) => row.playing);
  if (playing.length < plugin.minPlayers || playing.length > plugin.maxPlayers) {
    throw new HttpError(
      409,
      'PLAYER_LIMIT',
      `This event needs ${plugin.minPlayers} to ${plugin.maxPlayers} players; ${playing.length} would play.`,
    );
  }

  let setup = event.setup;
  let setupChanges: string[] = [];
  if (plugin.setup) {
    try {
      // Setup that was never saved starts from the event type's initial setup.
      const saved = event.setup ?? plugin.setup.initial(event.config);
      const validated = await plugin.setup.validate(saved, {
        phase: 'start',
        random: Math.random,
        library: setupLibrary(tx, event.type_key),
      });
      setup = asStored(validated.setup);
      setupChanges = validated.changes;
    } catch (error) {
      if (error instanceof EventError) {
        throw new HttpError(409, 'SETUP_INCOMPLETE', error.message, { setupChanges });
      }
      throw error;
    }
    const reason = plugin.setup.incomplete(setup);
    if (reason) throw new HttpError(409, 'SETUP_INCOMPLETE', reason, { setupChanges });
  }
  return { event, plugin, participants, playing, setup, setupChanges };
}

/**
 * Puts the players (with their teams, for a team event) on the event, runs the type's
 * `init`, and makes the event active. Works from `pending` or from `forming`.
 */
export async function activateEvent(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  setup: unknown,
  members: { participantId: string; teamId: string | null; leftAt?: string | Date | null }[],
  teamSetId: string | null,
): Promise<number> {
  const ids = members.map((member) => member.participantId);
  const teamIds = members.map((member) => member.teamId);
  const leftAts = members.map((member) => toIso(member.leftAt));
  await tx`
    insert into public.event_players (event_id, game_night_id, participant_id, team_id, left_at)
    select ${event.id}, ${event.game_night_id}, member.participant_id, member.team_id, member.left_at
    from unnest(${ids}::uuid[], ${teamIds}::uuid[], ${leftAts}::timestamptz[])
      as member(participant_id, team_id, left_at)`;
  await tx`update public.participants set has_played = true where id = any(${ids}::uuid[])`;
  const roster = await loadRoster(tx, event.id);
  event.setup = setup;
  let state: unknown;
  try {
    state = await plugin.init(roster, contextFor(event));
  } catch (error) {
    pluginFailure(error);
  }
  const stored = asStored(state);
  const wakeAt = plugin.wakeAt?.(stored) ?? null;
  event.status = 'active';
  await recordNewlyUsed(tx, event, plugin, null, stored);
  // Every device reloads when an event starts; keep what each audience was given.
  const { hashes } = await liveViews(event, plugin, stored, roster);
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set status = 'active', started_at = coalesce(started_at, now()),
        setup = ${tx.json((setup ?? null) as never)}, state = ${tx.json(stored as never)},
        version = version + 1, wake_at = ${wakeAt}, team_set_id = ${teamSetId},
        view_hashes = ${tx.json(hashes)}, live_sent_at = now(), live_sent_version = version + 1
    where id = ${event.id}
    returning version`;
  event.view_hashes = hashes;
  event.state = stored;
  event.version = version;
  const live = plugin.broadcast ? asStored(plugin.broadcast(stored, roster)) : undefined;
  await sendLiveUpdate(tx, event.share_code_hash, {
    scope: 'event',
    eventId: event.id,
    version,
    ...(live !== undefined && live !== null ? { live } : {}),
  });
  return version;
}

/** Starts a pending individual event as its host. Team events start through team forming. */
export async function startEvent(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
): Promise<StartOutcome> {
  const prepared = await prepareStart(tx, gameNightId, eventId, viewer);
  if (prepared.plugin.kind === 'team') {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'Team events start by forming teams.');
  }
  const version = await activateEvent(
    tx,
    prepared.event,
    prepared.plugin,
    prepared.setup,
    prepared.playing.map((row) => ({ participantId: row.participantId, teamId: null })),
    null,
  );
  return { version, setupChanges: prepared.setupChanges };
}

export interface ActionInput {
  type: string;
  payload: unknown;
  idempotencyKey: string;
}

/** Applies one action from the host or a player, in arrival order under the lock. */
export async function applyAction(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
  input: ActionInput,
): Promise<{
  version: number;
  view: unknown;
  audience: string | null;
  privateView: PrivatePart | null;
  /** The live message for this change was held back: ask for it with flushLive. */
  deferred: boolean;
}> {
  const event = await lockEvent(tx, gameNightId, eventId);
  if (event.status !== 'active') {
    throw new HttpError(409, 'EVENT_NOT_ACTIVE', 'This event is not running.');
  }
  const plugin = requirePlugin(event.type_key);
  const roster = await loadRoster(tx, eventId);
  const actor = eventActor(viewer, event, roster);
  const key = `event:${eventId}:${input.idempotencyKey}`;
  let deferred = false;
  const [seen] = await tx`
    select 1 from public.mutation_requests
    where game_night_id = ${gameNightId} and idempotency_key = ${key}`;
  const ctx = contextFor(event);
  if (!seen) {
    if (actor.role === 'viewer') {
      throw new HttpError(403, 'ACTION_NOT_ALLOWED', 'You are not playing in this event.');
    }
    let next: unknown;
    try {
      next = await plugin.reduce(
        event.state,
        { type: input.type, payload: input.payload },
        actor,
        roster,
        ctx,
      );
    } catch (error) {
      pluginFailure(error);
    }
    const outcome = await commitState(tx, event, plugin, next, roster, undefined, true);
    deferred = Boolean(outcome.deferred);
    await tx`
      insert into public.mutation_requests (game_night_id, idempotency_key, operation, response)
      values (${gameNightId}, ${key}, 'event_action',
              ${tx.json({ eventId, version: outcome.version })})`;
  }
  const own = ownView(plugin, event.state, actor, roster, ctx);
  return { version: event.version, ...own, deferred };
}

/**
 * Applies anything due by the server's clock: delivers `@wake` once the event's wake time
 * has passed, at most once per returned time. Early and repeated calls change nothing.
 */
export async function tickEvent(
  tx: Tx,
  gameNightId: string,
  eventId: string,
): Promise<{ applied: boolean; version: number; deferred?: boolean }> {
  const event = await lockEvent(tx, gameNightId, eventId);
  const now = new Date();
  const due = event.wake_at !== null && new Date(event.wake_at).getTime() <= now.getTime();
  if (event.status !== 'active' || !due) return { applied: false, version: event.version };
  const plugin = requirePlugin(event.type_key);
  const roster = await loadRoster(tx, eventId);
  let next: unknown;
  try {
    next = await plugin.reduce(
      event.state,
      { type: '@wake', payload: null },
      { role: 'system' },
      roster,
      contextFor(event, now),
    );
  } catch (error) {
    pluginFailure(error);
  }
  const previousWake = new Date(event.wake_at as string | Date).getTime();
  const nextWake = plugin.wakeAt?.(asStored(next)) ?? null;
  const wakeAt = nextWake && nextWake.getTime() !== previousWake ? nextWake : null;
  const outcome = await commitState(tx, event, plugin, next, roster, { wakeAt }, true);
  return { applied: outcome.changed, version: outcome.version, deferred: outcome.deferred };
}

export function hostDisplayName(
  event: LockedEvent,
  participants: { id: string; display_name: string }[],
) {
  const hostId = event.host_participant_id ?? event.admin_participant_id;
  const host = participants.find((row) => row.id === hostId);
  return host?.display_name ?? null;
}

/** Finishes an active event: results to the ledger with their possible points. */
export async function finishEvent(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
  confirm = false,
): Promise<{ status: 'finished' | 'tiebreak'; version: number; results?: unknown; tie?: unknown }> {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  const playerRows = await loadEventPlayers(tx, eventId);
  const roster = rosterFrom(playerRows, await loadEventTeams(tx, eventId));
  if (event.status !== 'active') {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'Only a running event can be finished.');
  }
  requireHost(eventActor(viewer, event, roster));
  const plugin = requirePlugin(event.type_key);
  if (!confirm && plugin.finishWarning) {
    let warning: string | null;
    try {
      warning = plugin.finishWarning(event.state, roster);
    } catch (error) {
      pluginFailure(error);
    }
    if (warning) throw new HttpError(409, 'FINISH_WARNING', warning);
  }
  let results: EventResults;
  try {
    results = plugin.results(event.state, roster, contextFor(event));
  } catch (error) {
    pluginFailure(error);
  }
  if (event.role === 'tiebreaker') {
    return { status: 'finished', ...(await finishTiebreaker(tx, event, roster, results)) };
  }
  if (results.unresolved?.length) {
    if (plugin.ties !== 'tiebreaker') {
      throw new Error(`Event type ${plugin.key} reported a tie without using tie-breakers.`);
    }
    return { status: 'tiebreak', ...(await enterTiebreak(tx, event, plugin, roster, results)) };
  }
  return { status: 'finished', ...(await recordResults(tx, event, plugin, playerRows, results)) };
}

/**
 * Writes final results: each scored player's points and possible points to the ledger, the
 * stored results with the host's name, and the library items used. `extra` is stored with
 * the results (the tie-breaks that settled the event).
 */
export async function recordResults(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  playerRows: EventPlayerRow[],
  results: EventResults,
  extra: Record<string, unknown> = {},
) {
  // A player the results leave out gets no entry, and anyone who may not score gets nothing,
  // whatever the results say.
  const scored = playerRows.filter(
    (row) =>
      !mayNotScore(plugin, event, event, row) && Object.hasOwn(results.players, row.participant_id),
  );
  const points = (id: string) => results.players[id]?.points ?? 0;
  for (const row of scored) {
    if (!Number.isInteger(points(row.participant_id))) {
      throw new Error(`Event type ${plugin.key} returned non-integer points.`);
    }
  }
  const highest = Math.max(0, ...scored.map((row) => points(row.participant_id)));
  const players: Record<string, { points: number; possible: number }> = {};
  for (const row of scored) {
    const possible = results.players[row.participant_id]?.possible ?? null;
    players[row.participant_id] = {
      points: points(row.participant_id),
      possible: possible ?? highest,
    };
  }
  const names = await tx<{ id: string; display_name: string }[]>`
    select id, display_name from public.participants where game_night_id = ${event.game_night_id}`;
  const stored = asStored({
    players,
    ...(results.teams ? { teams: results.teams } : {}),
    ...(results.teamLabels ? { teamLabels: results.teamLabels } : {}),
    host: hostDisplayName(event, names),
    ...(results.recap !== undefined ? { recap: results.recap } : {}),
    ...extra,
  });
  const entries = Object.entries(players).map(([participantId, value]) => ({
    participantId,
    points: value.points,
    possible: value.possible,
  }));
  await recordUsage(tx, event, results.usedItemIds);
  const [finished] = await tx<{ version: number }[]>`
    select version from public.finish_event(${event.id}, ${tx.json(stored as never)}, ${tx.json(entries)})`;
  await sendLiveUpdate(tx, event.share_code_hash, {
    scope: 'event',
    eventId: event.id,
    version: finished.version,
  });
  return { version: finished.version, results: stored };
}

/**
 * Cancels a pending, forming, or active event, or one waiting on tie-breakers: no scores.
 * Cancelling a running tie-breaker returns its event to the tie screen.
 */
export async function cancelEvent(tx: Tx, gameNightId: string, eventId: string, viewer: Viewer) {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  const roster = await loadRoster(tx, eventId);
  if (!['pending', 'forming', 'active', 'tiebreak'].includes(event.status)) {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event has already ended.');
  }
  requireHost(eventActor(viewer, event, roster));
  await cancelTiebreakers(tx, event);
  // Items the event used so far are recorded as used even though nobody scores.
  const plugin = eventPlugin(event.type_key);
  if (plugin?.usedItemIds && event.state !== null && event.status === 'active') {
    let used: unknown = [];
    try {
      used = plugin.usedItemIds(event.state);
    } catch (error) {
      // A faulty event type must not stop the host from cancelling.
      console.error('usedItemIds failed', error);
    }
    await recordUsage(tx, event, used);
  }
  const [row] = await tx<{ version: number }[]>`
    update public.events
    set status = 'cancelled', wake_at = null, host_participant_id = null,
        host_offer_participant_id = null, version = version + 1
    where id = ${eventId}
    returning version`;
  await sendLiveUpdate(tx, event.share_code_hash, {
    scope: 'event',
    eventId,
    version: row.version,
  });
  return { version: row.version };
}

// ---------------------------------------------------------------------------------------
// Players joining and leaving a running event.

async function lockLiveEvent(tx: Tx, gameNightId: string): Promise<LockedEvent | null> {
  const [live] = await tx<{ id: string }[]>`
    select id from public.events
    where game_night_id = ${gameNightId} and status = 'active' and role = 'event'`;
  return live ? await lockEvent(tx, gameNightId, live.id) : null;
}

async function addToEvent(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  participantId: string,
  teamId: string | null,
) {
  await tx`
    insert into public.event_players (event_id, game_night_id, participant_id, team_id, joined_late)
    values (${event.id}, ${event.game_night_id}, ${participantId}, ${teamId}, true)`;
  await tx`update public.participants set has_played = true where id = ${participantId}`;
  const roster = await loadRoster(tx, event.id);
  const player = roster.players.find(
    (entry) => entry.participantId === participantId,
  ) as RosterPlayer;
  let next: unknown;
  try {
    next = plugin.addPlayer(event.state, player, roster, contextFor(event));
  } catch (error) {
    pluginFailure(error);
  }
  return commitState(tx, event, plugin, next, roster);
}

/**
 * A player who has just checked in (or come back, or been restored) joins the running
 * individual event when it allows late joining and they would have been on its roster.
 * Team events instead list them as late arrivals for the host to place. Call with the
 * tournament's row already locked.
 */
export async function joinRunningEvent(
  tx: Tx,
  gameNightId: string,
  participantId: string,
  cameBack = false,
) {
  const event = await lockLiveEvent(tx, gameNightId);
  if (!event) return;
  const plugin = eventPlugin(event.type_key);
  if (!plugin) return;
  const [already] = await tx<{ left_at: string | null; barred: boolean }[]>`
    select left_at, barred from public.event_players
    where event_id = ${event.id} and participant_id = ${participantId}`;
  const [participant] = await tx<ParticipantRow[]>`
    select id, display_name, player_token_hash is not null as has_device,
           checked_in_at, away_at, removed_at
    from public.participants where id = ${participantId} and game_night_id = ${gameNightId}`;
  if (!participant) return;
  const mayPlay = playBlock(plugin, event, participant, event) === null;
  if (already) {
    // A player who left as away and has come back returns, if the event type allows it and
    // they may still play in it.
    if (cameBack && already.left_at && !already.barred && mayPlay && plugin.returnPlayer) {
      await returnToEvent(tx, event, plugin, participantId);
    }
    return;
  }
  if (!event.allow_late_join || plugin.kind !== 'individual') return;
  if (!mayPlay) return;
  const [{ count }] = await tx<{ count: number }[]>`
    select count(*)::int as count from public.event_players where event_id = ${event.id}`;
  if (count >= plugin.maxPlayers) return;
  await addToEvent(tx, event, plugin, participantId, null);
}

async function returnToEvent(
  tx: Tx,
  event: LockedEvent,
  plugin: EventPlugin,
  participantId: string,
) {
  await tx`
    update public.event_players set left_at = null
    where event_id = ${event.id} and participant_id = ${participantId}`;
  const roster = await loadRoster(tx, event.id);
  let next: unknown;
  try {
    next = plugin.returnPlayer!(event.state, participantId, roster, contextFor(event));
  } catch (error) {
    pluginFailure(error);
  }
  return commitState(tx, event, plugin, next, roster);
}

/** The host places a late arrival on a team of the running team event. */
export async function placeLatePlayer(
  tx: Tx,
  gameNightId: string,
  eventId: string,
  viewer: Viewer,
  participantId: string,
  teamId: string,
) {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  const roster = await loadRoster(tx, eventId);
  requireHost(eventActor(viewer, event, roster));
  if (event.status !== 'active')
    throw new HttpError(409, 'EVENT_NOT_ACTIVE', 'This event is not running.');
  const plugin = requirePlugin(event.type_key);
  if (plugin.kind !== 'team') {
    throw new HttpError(
      409,
      'INVALID_STATE_TRANSITION',
      'Players join individual events by themselves.',
    );
  }
  if (!event.allow_late_join) {
    throw new HttpError(409, 'LATE_JOIN_DISABLED', 'This event does not take late arrivals.');
  }
  if (!roster.teams.some((team) => team.id === teamId)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose one of the event’s teams.');
  }
  if (roster.players.some((player) => player.participantId === participantId)) {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'That player is already in this event.');
  }
  const [participant] = await tx<ParticipantRow[]>`
    select id, display_name, player_token_hash is not null as has_device,
           checked_in_at, away_at, removed_at
    from public.participants where id = ${participantId} and game_night_id = ${gameNightId}`;
  if (!participant) throw new HttpError(404, 'NOT_FOUND', 'That player is not in this tournament.');
  const [eligible] = implicitRoster(plugin, event, [participant], event);
  if (!eligible?.playing) {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'That player cannot join this event.');
  }
  if (roster.players.length >= plugin.maxPlayers) {
    throw new HttpError(409, 'PLAYER_LIMIT', 'This event is full.');
  }
  // The arrival also joins the team itself, so fixed teams keep them for later events.
  if (event.team_set_id) {
    await tx`
      insert into public.set_team_members (team_set_id, game_night_id, participant_id, team_id)
      values (${event.team_set_id}, ${gameNightId}, ${participantId}, ${teamId})
      on conflict (team_set_id, participant_id) do update set team_id = excluded.team_id`;
  }
  return addToEvent(tx, event, plugin, participantId, teamId);
}

/**
 * A player who went away or was removed leaves the running event; they keep whatever the
 * event's results give them. Call with the tournament's row already locked.
 */
export async function leaveRunningEvent(tx: Tx, gameNightId: string, participantId: string) {
  const event = await lockLiveEvent(tx, gameNightId);
  if (!event) return;
  const [player] = await tx`
    update public.event_players set left_at = now()
    where event_id = ${event.id} and participant_id = ${participantId} and left_at is null
    returning participant_id`;
  if (!player) return;
  const plugin = eventPlugin(event.type_key);
  if (!plugin) return;
  const roster = await loadRoster(tx, event.id);
  let next: unknown;
  try {
    next = plugin.removePlayer(event.state, participantId, roster, contextFor(event));
  } catch (error) {
    pluginFailure(error);
  }
  await commitState(tx, event, plugin, next, roster);
}

/**
 * Takes a new host out of a running event as a player, for an event type whose host may not
 * play: they leave, are marked barred (no points for it), and cannot rejoin it.
 * Returns whether the event's state changed.
 */
export async function barFromRunningEvent(tx: Tx, event: LockedEvent, participantId: string) {
  const [player] = await tx<{ was_playing: boolean }[]>`
    update public.event_players as player
    set barred = true, left_at = coalesce(player.left_at, now())
    from (select left_at is null as was_playing from public.event_players
          where event_id = ${event.id} and participant_id = ${participantId}) as before
    where player.event_id = ${event.id} and player.participant_id = ${participantId}
    returning before.was_playing`;
  if (!player?.was_playing || event.status !== 'active') return false;
  const plugin = requirePlugin(event.type_key);
  const roster = await loadRoster(tx, event.id);
  let next: unknown;
  try {
    next = plugin.removePlayer(event.state, participantId, roster, contextFor(event));
  } catch (error) {
    pluginFailure(error);
  }
  return (await commitState(tx, event, plugin, next, roster)).changed;
}

/**
 * Players who checked in after a running team event started and are waiting for its host
 * to place them on a team.
 */
export function lateArrivals(
  event: Pick<
    EventRow,
    | 'status'
    | 'allow_late_join'
    | 'type_key'
    | 'excluded_participant_ids'
    | 'barred_participant_ids'
    | 'host_participant_id'
  > | null,
  playerRows: Pick<EventPlayerRow, 'participant_id'>[],
  participants: ParticipantRow[],
  night: Pick<NightRow, 'admin_participant_id' | 'admin_sits_out'>,
): string[] {
  if (!event || event.status !== 'active' || !event.allow_late_join) return [];
  const plugin = eventPlugin(event.type_key);
  if (!plugin || plugin.kind !== 'team') return [];
  const inEvent = new Set(playerRows.map((row) => row.participant_id));
  return implicitRoster(plugin, event, participants, night)
    .filter((row) => row.playing && !inEvent.has(row.participantId))
    .map((row) => row.participantId);
}
