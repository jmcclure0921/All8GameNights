import { hashCapability } from '../_shared/capabilities.ts';
import { presentWithPhone, readTeamSets, teamNames, teamSetFor } from './teams.ts';
import { requireAdmin, resolveViewer, type Viewer } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/client.ts';
import {
  eventPlayerRow,
  type EventRow,
  implicitRoster,
  lateArrivals,
  projectEvent,
  toIso,
} from '../_shared/events/engine.ts';
import { addableEventPlugins, eventPlugin } from '../_shared/events/registry.ts';
import { publicTie } from '../_shared/events/ties.ts';
import { fileIdsIn, replaceFileMarkers, signFiles } from '../_shared/files.ts';
import { describeEventType, type EventPlugin } from '../_shared/events/types.ts';
import { noteTournament } from '../_shared/errors.ts';
import { HttpError } from '../_shared/http.ts';

const NIGHT_COLUMNS =
  'id, status, created_at, started_at, completed_at, team_mode, team_name_mode, host_token_hash, admin_participant_id, admin_sits_out, wifi_ssid, wifi_password, wifi_security, winner_tiebreak';

/** The setup the host works on: as saved, or the event type's initial setup before that. */
function hostSetup(plugin: EventPlugin | null, event: EventRow): unknown {
  if (event.setup !== null || !plugin?.setup || event.status !== 'pending') return event.setup;
  try {
    return plugin.setup.initial(event.config as never);
  } catch {
    return null;
  }
}

/** Why a pending event's setup is not ready, by the event type's own check. */
function setupIncomplete(plugin: EventPlugin, event: EventRow): string | null {
  try {
    return plugin.setup!.incomplete(event.setup ?? plugin.setup!.initial(event.config as never));
  } catch {
    return 'The setup could not be checked.';
  }
}

export async function resolveNight(request: Request, spectatorCode: string) {
  const client = serviceClient();
  const isJoinCode = /^\d{6}$/.test(spectatorCode);
  const isLegacyCode = /^[a-f0-9]{64}$/i.test(spectatorCode);
  const codeHash = isJoinCode || isLegacyCode ? await hashCapability(spectatorCode) : '';
  const { data, error } = await client
    .from('game_nights')
    .select(NIGHT_COLUMNS)
    .eq('share_code_hash', codeHash)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const { data: allowed, error: rateError } = await client.rpc('check_join_code_failure_rate', {
      p_ip: ip,
    });
    if (rateError) throw rateError;
    if (!allowed) {
      throw new HttpError(
        429,
        'RATE_LIMITED',
        'Too many invalid join-code attempts. Try again later.',
      );
    }
    throw new HttpError(404, 'NOT_FOUND', 'This tournament could not be found.');
  }
  noteTournament(request, data.id);
  return { client, night: data };
}

/** Resolves the tournament and requires an admin device (or a legacy host token). */
export async function requireTournamentAdmin(
  request: Request,
  spectatorCode: string,
  allowCompleted = false,
) {
  const { client, night } = await resolveNight(request, spectatorCode);
  const viewer = await requireAdmin(client, request, night, { allowCompleted });
  return {
    client,
    night,
    viewer,
    authorized: night as { id: string; status: 'setup' | 'active' | 'completed' },
  };
}

/** Resolves the tournament and the caller's role in it. */
export async function resolveNightViewer(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  const viewer = await resolveViewer(client, request, night);
  return { client, night, viewer };
}

/**
 * Turns an error raised by a database function (`raise exception using message = 'CODE'`)
 * into the matching API error; anything unmapped is rethrown as an internal error.
 */
export function throwMappedDbError(
  error: { message: string },
  map: Record<string, [number, string]>,
): never {
  for (const [code, [status, message]] of Object.entries(map)) {
    if (error.message.includes(code)) {
      throw new HttpError(status, code.endsWith('_NOT_FOUND') ? 'NOT_FOUND' : code, message);
    }
  }
  throw error;
}

/**
 * Runs a database function call returning a participant row, mapping its error
 * codes as throwMappedDbError does.
 */
export async function participantFunction(
  call: Promise<Record<string, unknown>[]>,
  errors: Record<string, [number, string]>,
): Promise<Record<string, unknown>> {
  try {
    const [row] = await call;
    return row;
  } catch (error) {
    if (
      !(error instanceof HttpError) &&
      typeof (error as { message?: unknown })?.message === 'string'
    ) {
      throwMappedDbError(error as { message: string }, errors);
    }
    throw error;
  }
}

export function mapParticipant(row: Record<string, unknown>) {
  return {
    id: row.id,
    gameNightId: row.game_night_id,
    profileId: row.profile_id,
    displayName: row.display_name,
    score: row.score as number,
    hasDevice: Boolean(row.player_token_hash),
    away: Boolean(row.away_at),
    removed: Boolean(row.removed_at),
    hasPlayed: Boolean(row.has_played),
    createdAt: row.created_at,
  };
}

/** The Wi-Fi details as the snapshot gives them, or null when none are saved. */
export function wifiOf(row: {
  wifi_ssid?: unknown;
  wifi_password?: unknown;
  wifi_security?: unknown;
}): { ssid: string; password: string | null; security: string } | null {
  if (typeof row.wifi_ssid !== 'string') return null;
  return {
    ssid: row.wifi_ssid,
    password: typeof row.wifi_password === 'string' ? row.wifi_password : null,
    security: typeof row.wifi_security === 'string' ? row.wifi_security : 'WPA',
  };
}

type NightForSnapshot = Record<string, unknown> & {
  id: string;
  admin_participant_id?: string | null;
  admin_sits_out?: boolean;
  wifi_ssid?: string | null;
  wifi_password?: string | null;
  wifi_security?: string | null;
};

export async function getSnapshot(
  client: ReturnType<typeof serviceClient>,
  night: NightForSnapshot,
  viewer: Viewer | null = null,
) {
  const [
    { data: participants, error: participantError },
    { data: events, error: eventError },
    { data: eventPlayers, error: eventPlayerError },
  ] = await Promise.all([
    client.from('participants').select('*').eq('game_night_id', night.id).order('created_at'),
    client
      .from('events')
      .select('*')
      .eq('game_night_id', night.id)
      .order('position')
      .order('created_at'),
    client
      .from('event_players')
      .select('*, participants(display_name, player_token_hash, removed_at)')
      .eq('game_night_id', night.id)
      .order('joined_at'),
  ]);
  if (participantError) throw participantError;
  if (eventError) throw eventError;
  if (eventPlayerError) throw eventPlayerError;
  const caller = viewer ?? { isAdmin: false, participantId: null };
  const nightFlags = {
    admin_participant_id: night.admin_participant_id ?? null,
    admin_sits_out: Boolean(night.admin_sits_out),
  };
  const participantRows = participants ?? [];
  const names = new Map(
    participantRows.map((row) => [row.id as string, row.display_name as string]),
  );
  // Team sets of this tournament's events, and its fixed teams once confirmed and named.
  const { data: setRows, error: setError } = await client
    .from('team_sets')
    .select('id, stage, created_at')
    .eq('game_night_id', night.id)
    .order('created_at', { ascending: false });
  if (setError) throw setError;
  const fixedSetId =
    night.team_mode === 'fixed'
      ? ((setRows ?? []).find((row) => row.stage === 'ready')?.id as string | undefined)
      : undefined;
  const setIds = [
    ...new Set(
      [...((events ?? []) as EventRow[]).map((event) => event.team_set_id), fixedSetId].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
  const teamSets = await readTeamSets(client, setIds);
  const present = presentWithPhone(participants ?? []);
  const playersByEvent = new Map<string, ReturnType<typeof eventPlayerRow>[]>();
  for (const row of eventPlayers ?? []) {
    const mapped = eventPlayerRow(row);
    playersByEvent.set(mapped.event_id, [...(playersByEvent.get(mapped.event_id) ?? []), mapped]);
  }
  let viewerHostsLiveEvent = false;
  let liveEvent: EventRow | null = null;
  const mappedEvents = ((events ?? []) as EventRow[]).map((event) => {
    const plugin = eventPlugin(event.type_key);
    const rows = playersByEvent.get(event.id) ?? [];
    const teamData = event.team_set_id ? teamSets.get(event.team_set_id) : undefined;
    const projection = projectEvent(event, rows, caller, teamNames(teamData));
    const isHost = projection.actor.role === 'host';
    // The live event is the one top-level event forming, running, or waiting on a tie; a
    // running tie-breaker belongs to it.
    if (['forming', 'active', 'tiebreak'].includes(event.status) && !event.parent_event_id) {
      liveEvent = event;
    }
    if (['forming', 'active', 'tiebreak'].includes(event.status) && isHost) {
      viewerHostsLiveEvent = true;
    }
    const hostId = event.host_participant_id ?? nightFlags.admin_participant_id;
    return {
      id: event.id,
      typeKey: event.type_key,
      name: plugin?.name ?? event.type_key,
      title: event.title,
      position: event.position,
      kind: plugin?.kind ?? null,
      role: event.role ?? 'event',
      parentEventId: event.parent_event_id ?? null,
      status: event.status,
      allowLateJoin: event.allow_late_join,
      version: event.version,
      host: {
        participantId: event.host_participant_id,
        displayName: hostId ? (names.get(hostId) ?? null) : null,
        pendingOfferTo: event.host_offer_participant_id,
      },
      viewerIsHost: isHost,
      wakeAt: toIso(event.wake_at),
      players: rows.map((row) => ({
        participantId: row.participant_id,
        teamId: row.team_id,
        joinedLate: row.joined_late,
        left: Boolean(row.left_at) || row.barred,
      })),
      teams: teamNames(teamData).filter((team) => rows.some((row) => row.team_id === team.id)),
      teamSet:
        event.status === 'forming'
          ? teamSetFor(teamData, isHost, caller.participantId, present)
          : null,
      attention: projection.attention,
      view: projection.view,
      // Which audience this caller is (`host`, their participant id, or null), and how their
      // view differs from the public one carried in live messages.
      audience: projection.audience,
      privateView: projection.privateView as unknown,
      results: event.status === 'finished' ? event.results : null,
      tie: event.status === 'tiebreak' ? publicTie(event.tie) : null,
      ...(isHost ? { config: event.config, setup: hostSetup(plugin, event) } : {}),
      ...(isHost && event.status === 'pending' && plugin?.setup
        ? { setupIncomplete: setupIncomplete(plugin, event) }
        : {}),
      ...(isHost && event.status === 'pending' && plugin
        ? { roster: implicitRoster(plugin, event, participantRows as never, nightFlags) }
        : {}),
    };
  });
  // Files an event view refers to get signed addresses for this caller only.
  const viewFiles = await signFiles(
    client,
    fileIdsIn(mappedEvents.map((event) => [event.view, event.privateView])),
  );
  for (const event of mappedEvents) {
    if (event.view !== null) event.view = replaceFileMarkers(event.view, viewFiles) as never;
    if (event.privateView) event.privateView = replaceFileMarkers(event.privateView, viewFiles);
  }
  const live = liveEvent as EventRow | null;
  const arrivals = lateArrivals(
    live,
    live ? (playersByEvent.get(live.id) ?? []) : [],
    participantRows as never,
    nightFlags,
  );
  const mappedParticipants = participantRows.map(mapParticipant);
  const highScore = Math.max(
    0,
    ...mappedParticipants
      .filter((participant) => !participant.removed)
      .map((participant) => participant.score),
  );
  // A tie for the win settled by a tie-breaker: only its first place wins.
  const tiebreak = night.winner_tiebreak as { order?: string[][]; joint?: boolean } | null;
  const firstPlace = Array.isArray(tiebreak?.order?.[0]) ? tiebreak.order[0] : null;
  return {
    gameNight: {
      id: night.id,
      status: night.status,
      teamMode: night.team_mode ?? null,
      teamNameMode: night.team_name_mode ?? null,
      serverNow: new Date().toISOString(),
      wifi: wifiOf(night),
      viewer: {
        role: viewer?.role ?? 'viewer',
        participantId: viewer?.participantId ?? null,
      },
      createdAt: night.created_at,
      startedAt: night.started_at,
      completedAt: night.completed_at,
      jointWinners: Boolean(tiebreak?.joint),
      adminParticipantId: nightFlags.admin_participant_id,
      ...(viewer?.isAdmin ? { adminSitsOut: nightFlags.admin_sits_out } : {}),
      participants: mappedParticipants,
      ...(viewer?.isAdmin
        ? {
            pending: {
              moveRequests: participantRows
                .filter((row) => row.pending_token_hash && !row.removed_at)
                .map((row) => row.id as string),
              lateArrivals: arrivals,
            },
          }
        : viewerHostsLiveEvent
          ? { pending: { moveRequests: [] as string[], lateArrivals: arrivals } }
          : {}),
      fixedTeams: fixedSetId
        ? {
            id: fixedSetId,
            teams: teamNames(teamSets.get(fixedSetId)).map((team) => ({
              ...team,
              memberIds: (teamSets.get(fixedSetId)?.members ?? [])
                .filter((member) => member.team_id === team.id)
                .map((member) => member.participant_id),
            })),
          }
        : null,
      events: mappedEvents,
      eventTypes: addableEventPlugins().map(describeEventType),
      // A tournament in which nobody scored has no winner; removed players never win.
      winners:
        night.status === 'completed'
          ? mappedParticipants
              .filter(
                (participant) =>
                  !participant.removed &&
                  highScore > 0 &&
                  participant.score === highScore &&
                  (!firstPlace || firstPlace.includes(participant.id as string)),
              )
              .map((participant) => ({
                displayName: participant.displayName,
                score: participant.score,
              }))
          : [],
    },
  };
}
