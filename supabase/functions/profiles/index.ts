// Profile housekeeping shared across tournaments: an admin renames a profile or deletes
// one that has never taken part; the organiser anonymises one that has history.
import { requireOrganiserPin } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/client.ts';
import { HttpError, logRejectedAction, noteActorRole } from '../_shared/errors.ts';
import {
  errorResponse,
  jsonResponse,
  optionsResponse,
  readJson,
  withCors,
} from '../_shared/http.ts';
import { requireTournamentAdmin } from '../game-nights/shared.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ANONYMISED_NAME = 'Former player';

type ProfileRow = { id: string; display_name: string; anonymised_at: string | null };

function mapProfile(row: ProfileRow) {
  return { id: row.id, displayName: row.display_name, anonymised: Boolean(row.anonymised_at) };
}

function readCode(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'The tournament code is required.');
  }
  return value.trim();
}

function notFound(): never {
  throw new HttpError(404, 'NOT_FOUND', 'That profile could not be found.');
}

/** POST /profiles/{id}/rename with `{ code, displayName }` (an admin of that tournament). */
async function rename(request: Request, profileId: string) {
  const body = await readJson<{ code?: unknown; displayName?: unknown }>(request);
  const { client } = await requireTournamentAdmin(request, readCode(body.code));
  if (typeof body.displayName !== 'string') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A name is required.');
  }
  const displayName = body.displayName.trim();
  if (displayName.length < 1 || displayName.length > 40) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Names must contain 1 to 40 characters.');
  }
  const { data, error } = await client
    .from('profiles')
    .update({ display_name: displayName })
    .eq('id', profileId)
    .is('anonymised_at', null)
    .select('id, display_name, anonymised_at')
    .maybeSingle();
  if (error) throw error;
  if (!data) notFound();
  return jsonResponse({ profile: mapProfile(data as ProfileRow) });
}

/** POST /profiles/{id}/delete with `{ code }`: only a profile with no participation. */
async function remove(request: Request, profileId: string) {
  const body = await readJson<{ code?: unknown }>(request);
  const { client } = await requireTournamentAdmin(request, readCode(body.code));
  const { error } = await client.rpc('delete_unused_profile', { p_profile_id: profileId });
  if (error) {
    if (error.message.includes('PROFILE_NOT_FOUND')) notFound();
    if (error.message.includes('PROFILE_HAS_HISTORY')) {
      throw new HttpError(
        409,
        'PROFILE_HAS_HISTORY',
        'This profile has taken part in a tournament, so it cannot be deleted. The organiser can anonymise it instead.',
      );
    }
    throw error;
  }
  return jsonResponse({ deleted: true });
}

/** POST /profiles/{id}/anonymise with `{ organiserPin }`. Results stay; the name goes. */
async function anonymise(request: Request, profileId: string) {
  const client = serviceClient();
  noteActorRole(request, 'organiser');
  const body = await readJson<{ organiserPin?: unknown }>(request);
  await requireOrganiserPin(client, request, body.organiserPin);
  const { data: existing, error: readError } = await client
    .from('profiles')
    .select('id, display_name, anonymised_at')
    .eq('id', profileId)
    .maybeSingle();
  if (readError) throw readError;
  if (!existing) notFound();
  if (existing.anonymised_at) return jsonResponse({ profile: mapProfile(existing as ProfileRow) });
  const { data, error } = await client
    .from('profiles')
    .update({ display_name: ANONYMISED_NAME, anonymised_at: new Date().toISOString() })
    .eq('id', profileId)
    .select('id, display_name, anonymised_at')
    .single();
  if (error) throw error;
  return jsonResponse({ profile: mapProfile(data as ProfileRow) });
}

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return optionsResponse(request);
  const parts = new URL(request.url).pathname.split('/').filter(Boolean);
  const functionIndex = parts.indexOf('profiles');
  const [profileId, action] = functionIndex === -1 ? parts : parts.slice(functionIndex + 1);
  if (request.method !== 'POST') {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'This method is not supported.');
  }
  if (!profileId || !UUID.test(profileId)) notFound();
  if (action === 'rename') return rename(request, profileId);
  if (action === 'delete') return remove(request, profileId);
  if (action === 'anonymise') return anonymise(request, profileId);
  throw new HttpError(404, 'NOT_FOUND', 'The requested profile operation was not found.');
}

Deno.serve(async (request) => {
  try {
    return withCors(await handle(request), request);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : 'INTERNAL_ERROR';
    try {
      await logRejectedAction(serviceClient(), request, code);
    } catch {
      // The log is best effort; the response must not depend on it.
    }
    return errorResponse(error, request);
  }
});
