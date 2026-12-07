import { hashCapability } from '../_shared/capabilities.ts';
import { requireAdmin, resolveViewer, type Viewer } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/client.ts';
import { noteTournament } from '../_shared/errors.ts';
import { HttpError } from '../_shared/http.ts';

const NIGHT_COLUMNS =
  'id, status, created_at, started_at, completed_at, team_mode, team_name_mode, host_token_hash';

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
    teamId: row.team_id as string | null,
    createdAt: row.created_at,
  };
}

export function mapTeam(row: Record<string, unknown>, score = 0) {
  return {
    id: row.id,
    gameNightId: row.game_night_id,
    name: row.name,
    score,
    createdAt: row.created_at,
  };
}

export function mapRound(row: Record<string, unknown>) {
  const challenge = row.challenges as Record<string, unknown> | null;
  return {
    id: row.id,
    gameNightId: row.game_night_id,
    participantId: row.participant_id,
    challenge: challenge
      ? { id: challenge.id, name: challenge.name, instructions: challenge.instructions }
      : null,
    selectedAt: row.selected_at,
    finishedAt: row.finished_at,
    timerStatus: row.timer_status,
    durationSeconds: row.duration_seconds,
    deadlineAt: row.deadline_at,
    pausedRemainingSeconds: row.paused_remaining_seconds,
  };
}

export async function getSnapshot(
  client: ReturnType<typeof serviceClient>,
  night: Record<string, unknown>,
  viewer: Viewer | null = null,
) {
  const [
    { data: participants, error: participantError },
    { data: teams, error: teamError },
    { data: rounds, error: roundError },
    { count: availableChallengeCount, error: challengeError },
  ] = await Promise.all([
    client.from('participants').select('*').eq('game_night_id', night.id).order('created_at'),
    client.from('teams').select('*').eq('game_night_id', night.id).order('created_at'),
    client
      .from('challenge_rounds')
      .select('*, challenges(id, name, instructions)')
      .eq('game_night_id', night.id)
      .order('selected_at'),
    client.from('challenges').select('id', { count: 'exact', head: true }).eq('enabled', true),
  ]);
  if (participantError) throw participantError;
  if (teamError) throw teamError;
  if (roundError) throw roundError;
  const mappedParticipants = (participants ?? []).map(mapParticipant);
  const teamScores = new Map<string, number>();
  for (const participant of mappedParticipants) {
    if (participant.teamId) {
      teamScores.set(
        participant.teamId,
        (teamScores.get(participant.teamId) ?? 0) + participant.score,
      );
    }
  }
  const highScore = Math.max(...mappedParticipants.map((participant) => participant.score));
  return {
    gameNight: {
      id: night.id,
      status: night.status,
      teamMode: night.team_mode ?? null,
      teamNameMode: night.team_name_mode ?? null,
      serverNow: new Date().toISOString(),
      viewer: {
        role: viewer?.role ?? 'viewer',
        participantId: viewer?.participantId ?? null,
      },
      createdAt: night.created_at,
      startedAt: night.started_at,
      completedAt: night.completed_at,
      participants: mappedParticipants,
      ...(viewer?.isAdmin
        ? {
            pending: {
              moveRequests: (participants ?? [])
                .filter((row) => row.pending_token_hash && !row.removed_at)
                .map((row) => row.id as string),
              lateArrivals: [] as string[],
            },
          }
        : {}),
      teams: (teams ?? []).map((team) => mapTeam(team, teamScores.get(team.id) ?? 0)),
      challengeRounds: (rounds ?? []).map(mapRound),
      availableChallengeCount: availableChallengeCount ?? 0,
      challengeCatalogAvailable: !challengeError,
      winners:
        night.status === 'completed'
          ? mappedParticipants
              .filter((participant) => participant.score === highScore)
              .map((participant) => ({
                displayName: participant.displayName,
                score: participant.score,
              }))
          : [],
    },
  };
}
