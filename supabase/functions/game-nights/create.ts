import { requireOrganiserPin } from '../_shared/auth.ts';
import { generateJoinCode, hashCapability, hashPin } from '../_shared/capabilities.ts';
import { serviceClient } from '../_shared/client.ts';
import { noteActorRole, noteTournament } from '../_shared/errors.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { clientIp } from '../_shared/rate-limit.ts';

interface CreateBody {
  organiserPin?: unknown;
  adminPin?: unknown;
  adminTokenHash?: unknown;
  teamMode?: unknown;
  teamNameMode?: unknown;
}

export interface CreateRequest {
  organiserPin: string;
  adminPin: string;
  adminTokenHash: string;
  teamMode: 'fixed' | 'random';
  teamNameMode: 'manual' | 'random';
}

/** Validates the creation body apart from the organiser PIN, which is checked separately. */
export function validateCreateBody(body: CreateBody): CreateRequest {
  if (typeof body.adminPin !== 'string' || !/^\d{4,8}$/.test(body.adminPin)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'The admin PIN must be 4 to 8 digits.');
  }
  if (typeof body.adminTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.adminTokenHash)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A device token hash is required.');
  }
  if (body.teamMode !== 'fixed' && body.teamMode !== 'random') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose fixed or random teams.');
  }
  if (body.teamNameMode !== 'manual' && body.teamNameMode !== 'random') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose manual or random team names.');
  }
  return {
    organiserPin: typeof body.organiserPin === 'string' ? body.organiserPin : '',
    adminPin: body.adminPin,
    adminTokenHash: body.adminTokenHash,
    teamMode: body.teamMode,
    teamNameMode: body.teamNameMode,
  };
}

interface CreatedRow {
  id: string;
  status: string;
  created_at: string;
  team_mode: string;
  team_name_mode: string;
}

export async function createTournament(request: Request) {
  const client = serviceClient();
  const body = await readJson<CreateBody>(request);
  await requireOrganiserPin(client, request, body.organiserPin);
  const input = validateCreateBody(body);

  const { data: allowed, error: rateError } = await client.rpc('check_game_night_creation_rate', {
    p_ip: clientIp(request),
  });
  if (rateError) throw rateError;
  if (!allowed) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many tournaments were created. Try again later.');
  }

  const adminPinHash = await hashPin(input.adminPin);
  let spectatorCode = '';
  let night = null as CreatedRow | null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    spectatorCode = generateJoinCode();
    const { data, error } = await client
      .rpc('create_tournament', {
        p_share_code_hash: await hashCapability(spectatorCode),
        p_admin_pin_hash: adminPinHash,
        p_admin_token_hash: input.adminTokenHash,
        p_team_mode: input.teamMode,
        p_team_name_mode: input.teamNameMode,
      })
      .single();
    if (!error) {
      night = data as CreatedRow;
      break;
    }
    if (error.code !== '23505') throw error;
  }
  if (!night) {
    throw new HttpError(
      503,
      'JOIN_CODE_UNAVAILABLE',
      'Could not reserve a join code. Please try creating the tournament again.',
    );
  }
  noteTournament(request, night.id);
  noteActorRole(request, 'admin');
  return jsonResponse(
    {
      gameNight: {
        id: night.id,
        status: night.status,
        createdAt: night.created_at,
        teamMode: night.team_mode,
        teamNameMode: night.team_name_mode,
      },
      spectatorCode,
    },
    201,
  );
}
