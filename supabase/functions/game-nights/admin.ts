// Admin control on any device: claim it with the tournament's admin PIN, change the PIN,
// and the admin's own switch to sit out of events.
import { hashPin, verifyPin } from '../_shared/capabilities.ts';
import { noteActorRole } from '../_shared/errors.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { assertAttemptsLeft, recordFailedAttempt } from '../_shared/rate-limit.ts';
import { requireTournamentAdmin, resolveNight } from './shared.ts';

const PIN = /^\d{4,8}$/;
const TOKEN_HASH = /^[a-f0-9]{64}$/;
const TOO_MANY = 'Too many wrong PINs. Wait a few minutes and try again.';

/** POST /game-nights/{code}/admin/claim with `{ adminPin, adminTokenHash }`. */
export async function claimAdmin(request: Request, spectatorCode: string) {
  const { client, night } = await resolveNight(request, spectatorCode);
  noteActorRole(request, 'viewer');
  const body = await readJson<{ adminPin?: unknown; adminTokenHash?: unknown }>(request);
  if (typeof body.adminTokenHash !== 'string' || !TOKEN_HASH.test(body.adminTokenHash)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'This device sent an invalid admin token.');
  }
  if (typeof body.adminPin !== 'string' || !PIN.test(body.adminPin)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'The admin PIN is 4 to 8 digits.');
  }
  await assertAttemptsLeft(client, 'adminPin', request, night.id, TOO_MANY);
  const { data: row, error } = await client
    .from('game_nights')
    .select('admin_pin_hash')
    .eq('id', night.id)
    .single();
  if (error) throw error;
  if (!(await verifyPin(body.adminPin, row.admin_pin_hash))) {
    await recordFailedAttempt(client, 'adminPin', request, night.id);
    throw new HttpError(403, 'WRONG_PIN', 'That is not the admin PIN for this tournament.');
  }
  const { error: insertError } = await client
    .from('admin_devices')
    .upsert(
      { game_night_id: night.id, token_hash: body.adminTokenHash },
      { onConflict: 'game_night_id,token_hash', ignoreDuplicates: true },
    );
  if (insertError) throw insertError;
  return jsonResponse({ admin: true });
}

/** POST /game-nights/{code}/admin/pin (admin) with `{ adminPin }`. */
export async function changeAdminPin(request: Request, spectatorCode: string) {
  const { client, night } = await requireTournamentAdmin(request, spectatorCode, true);
  const body = await readJson<{ adminPin?: unknown }>(request);
  if (typeof body.adminPin !== 'string' || !PIN.test(body.adminPin)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'The admin PIN is 4 to 8 digits.');
  }
  const { error } = await client
    .from('game_nights')
    .update({ admin_pin_hash: await hashPin(body.adminPin) })
    .eq('id', night.id);
  if (error) throw error;
  return jsonResponse({ changed: true });
}

/**
 * POST /game-nights/{code}/admin/sit-out (admin) with `{ sitOut }`. It decides whether the
 * admin's own player is on the roster of events that start from now on.
 */
export async function setAdminSitOut(request: Request, spectatorCode: string) {
  const { client, night } = await requireTournamentAdmin(request, spectatorCode);
  const body = await readJson<{ sitOut?: unknown }>(request);
  if (typeof body.sitOut !== 'boolean') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Say whether the admin sits out.');
  }
  const { error } = await client
    .from('game_nights')
    .update({ admin_sits_out: body.sitOut })
    .eq('id', night.id);
  if (error) throw error;
  return jsonResponse({ sitOut: body.sitOut });
}
