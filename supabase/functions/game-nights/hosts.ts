// Handing an event's host role to a checked-in player: the admin offers (or withdraws),
// the player accepts or declines on their own device, and the admin takes it back at any
// time. Where the event type's host may not play, whoever becomes host is warned first,
// leaves the event as a player with no points for it, and cannot rejoin it.
import { lockTournament, sendLiveUpdate, transaction, type Tx } from '../_shared/db.ts';
import {
  barFromRunningEvent,
  implicitRoster,
  lockEvent,
  type LockedEvent,
  requirePlugin,
} from '../_shared/events/engine.ts';
import { HttpError, jsonResponse, readJson } from '../_shared/http.ts';
import { requireTournamentAdmin, resolveNightViewer } from './shared.ts';
import { leaveFormingDraft } from './teams.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireEventId(eventId: string) {
  if (!UUID.test(eventId)) throw new HttpError(404, 'NOT_FOUND', 'That event could not be found.');
}

function requireNotEnded(event: LockedEvent) {
  if (event.status === 'finished' || event.status === 'cancelled') {
    throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'This event has already ended.');
  }
}

async function lockForHosts(tx: Tx, gameNightId: string, eventId: string) {
  await lockTournament(tx, gameNightId);
  const event = await lockEvent(tx, gameNightId, eventId);
  if (event.night_status === 'completed') {
    throw new HttpError(409, 'NIGHT_COMPLETED', 'This tournament has already ended.');
  }
  requireNotEnded(event);
  return event;
}

/** Whether `participantId` takes part in the event as a player right now. */
async function isPlaying(tx: Tx, event: LockedEvent, participantId: string) {
  if (event.barred_participant_ids.includes(participantId)) return false;
  if (event.status === 'pending') {
    const plugin = requirePlugin(event.type_key);
    const participants = await tx`
      select id, display_name, player_token_hash is not null as has_device,
             checked_in_at, away_at, removed_at
      from public.participants where id = ${participantId}`;
    const [row] = implicitRoster(plugin, event, participants as never, event);
    return Boolean(row?.playing);
  }
  if (event.status === 'forming') {
    if (event.excluded_participant_ids.includes(participantId)) return false;
    const [member] = await tx`
      select 1 from public.set_team_members
      where team_set_id = ${event.team_set_id} and participant_id = ${participantId}`;
    return Boolean(member);
  }
  const [player] = await tx`
    select 1 from public.event_players
    where event_id = ${event.id} and participant_id = ${participantId} and left_at is null`;
  return Boolean(player);
}

/**
 * Applies the stop-playing rule to someone becoming host: nothing where the host may play;
 * otherwise, if they are playing, refuses without `confirmStopPlaying`, then bars them.
 */
async function stopPlayingIfRequired(
  tx: Tx,
  event: LockedEvent,
  participantId: string | null,
  confirmStopPlaying: boolean,
) {
  const plugin = requirePlugin(event.type_key);
  if (plugin.hostCanPlay || !participantId) return;
  if (!(await isPlaying(tx, event, participantId))) {
    // An admin who hosts is left out of a pending event by the roster rules already.
    return;
  }
  if (!confirmStopPlaying) {
    throw new HttpError(
      409,
      'HOST_CANNOT_PLAY',
      `The host of ${plugin.name} cannot play in it. Hosting takes you out of this event as a player, with no points for it.`,
    );
  }
  await tx`
    update public.events
    set barred_participant_ids = array_append(barred_participant_ids, ${participantId}::uuid)
    where id = ${event.id} and not (${participantId}::uuid = any(barred_participant_ids))`;
  event.barred_participant_ids = [...event.barred_participant_ids, participantId];
  if (event.status === 'forming') await leaveFormingDraft(tx, event.game_night_id, participantId);
  // A running event, or one waiting on its tie: the player leaves it and is not scored when
  // it finishes (`recordResults` leaves barred players out).
  if (event.status === 'active' || event.status === 'tiebreak') {
    await barFromRunningEvent(tx, event, participantId);
  }
}

async function saveHosts(
  tx: Tx,
  event: LockedEvent,
  host: string | null,
  offer: string | null,
): Promise<number> {
  const [{ version }] = await tx<{ version: number }[]>`
    update public.events
    set host_participant_id = ${host}, host_offer_participant_id = ${offer},
        version = version + 1
    where id = ${event.id}
    returning version`;
  // Who hosts changes what every device is shown: everyone fetches the snapshot again.
  await sendLiveUpdate(tx, event.share_code_hash, { scope: 'all' });
  return version;
}

/** POST …/events/{eventId}/host/offer (admin) with `{ participantId }`, or `null` to withdraw. */
export async function offerHost(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night } = await requireTournamentAdmin(request, spectatorCode);
  const body = await readJson<{ participantId?: unknown }>(request);
  const offerTo = body.participantId ?? null;
  if (offerTo !== null && (typeof offerTo !== 'string' || !UUID.test(offerTo))) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Choose a player, or withdraw the offer.');
  }
  const outcome = await transaction(async (tx) => {
    const event = await lockForHosts(tx, night.id, eventId);
    if (offerTo === null) {
      return {
        pendingOfferTo: null,
        version: await saveHosts(tx, event, event.host_participant_id, null),
      };
    }
    const [player] = await tx<{ ok: boolean }[]>`
      select checked_in_at is not null and player_token_hash is not null and removed_at is null as ok
      from public.participants
      where id = ${offerTo} and game_night_id = ${night.id}`;
    if (!player) throw new HttpError(404, 'NOT_FOUND', 'That player is not in this tournament.');
    if (!player.ok) {
      throw new HttpError(
        409,
        'INVALID_STATE_TRANSITION',
        'Only a checked-in player with a phone can host an event.',
      );
    }
    if (offerTo === event.host_participant_id) {
      throw new HttpError(409, 'INVALID_STATE_TRANSITION', 'That player is already hosting.');
    }
    if (offerTo === event.admin_participant_id) {
      throw new HttpError(
        409,
        'INVALID_STATE_TRANSITION',
        'That is your own player. Take the host role back instead.',
      );
    }
    return {
      pendingOfferTo: offerTo,
      version: await saveHosts(tx, event, event.host_participant_id, offerTo),
    };
  });
  return jsonResponse(outcome);
}

/**
 * POST …/events/{eventId}/host/respond (the offered player) with `{ accept }`, and
 * `confirmStopPlaying` where the event type's host may not play and they are playing.
 */
export async function respondToHostOffer(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night, viewer } = await resolveNightViewer(request, spectatorCode);
  const body = await readJson<{ accept?: unknown; confirmStopPlaying?: unknown }>(request);
  if (typeof body.accept !== 'boolean') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Accept or decline the offer.');
  }
  const accept = body.accept;
  const outcome = await transaction(async (tx) => {
    const event = await lockForHosts(tx, night.id, eventId);
    if (!viewer?.participantId || event.host_offer_participant_id !== viewer.participantId) {
      throw new HttpError(409, 'OFFER_WITHDRAWN', 'That offer to host is no longer open.');
    }
    if (!accept) {
      return {
        hosting: false,
        version: await saveHosts(tx, event, event.host_participant_id, null),
      };
    }
    await stopPlayingIfRequired(tx, event, viewer.participantId, body.confirmStopPlaying === true);
    return { hosting: true, version: await saveHosts(tx, event, viewer.participantId, null) };
  });
  return jsonResponse(outcome);
}

/**
 * POST …/events/{eventId}/host/reclaim (admin): the role comes back at once, without the
 * host's agreement, and any open offer is withdrawn. The stop-playing rule applies to the
 * admin's own player.
 */
export async function reclaimHost(request: Request, spectatorCode: string, eventId: string) {
  requireEventId(eventId);
  const { night } = await requireTournamentAdmin(request, spectatorCode);
  // The body is optional: `{ "confirmStopPlaying": true }` where the rule applies.
  const text = await request.text();
  let body: { confirmStopPlaying?: unknown } = {};
  if (text.trim()) {
    try {
      body = (JSON.parse(text) ?? {}) as typeof body;
    } catch {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A valid JSON request body is required.');
    }
  }
  const outcome = await transaction(async (tx) => {
    const event = await lockForHosts(tx, night.id, eventId);
    if (event.host_participant_id === null && event.host_offer_participant_id === null) {
      return { version: event.version };
    }
    if (event.host_participant_id !== null) {
      await stopPlayingIfRequired(
        tx,
        event,
        event.admin_participant_id,
        body.confirmStopPlaying === true,
      );
    }
    return { version: await saveHosts(tx, event, null, null) };
  });
  return jsonResponse(outcome);
}
