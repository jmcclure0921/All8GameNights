import { serviceClient } from '../_shared/client.ts';
import { HttpError, logRejectedAction } from '../_shared/errors.ts';
import { errorResponse, optionsResponse, withCors } from '../_shared/http.ts';
import { createTournament } from './create.ts';
import { getSnapshot, mapParticipant, requireTournamentAdmin, resolveNight } from './shared.ts';
import { startGameNight } from './start.ts';
import { addParticipant, adminRosterAction, setAway } from './roster.ts';
import { checkIn, moveStatus, requestMove, searchProfiles, undoCheckIn } from './check-in.ts';
import { addAdjustment, listScores } from './scores.ts';
import { completeGameNight } from './complete.ts';
import { addCorrection, deleteGameNight, reopenGameNight } from './housekeeping.ts';
import { changeAdminPin, claimAdmin, setAdminSitOut, setWifi } from './admin.ts';
import { readGameNight } from './read.ts';
import { confirmDraft, moveFixedTeams, moveInDraft } from './teams.ts';
import { offerHost, reclaimHost, respondToHostOffer } from './hosts.ts';
import { addNameOption, beginEvent, closeNamingRoute, extendNaming, saveBallot } from './naming.ts';
import {
  cancelEventRoute,
  createEvent,
  deleteEvent,
  duplicateEvent,
  eventAction,
  eventView,
  finishEventRoute,
  placePlayer,
  setExcluded,
  startEventRoute,
  tick,
  flush,
  updateEvent,
  saveSetup,
  eventLibrary,
  addEventLibraryItem,
  tiebreakBackRoute,
  tiebreakRoute,
} from './events.ts';

export { getSnapshot, mapParticipant, requireTournamentAdmin, resolveNight };

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return optionsResponse(request);
  const { pathname } = new URL(request.url);
  const pathParts = pathname.split('/').filter(Boolean);
  const functionIndex = pathParts.indexOf('game-nights');
  const parts = functionIndex === -1 ? pathParts : pathParts.slice(functionIndex + 1);

  if (request.method === 'POST' && parts.length === 0) return createTournament(request);

  const [spectatorCode, resource, id, action, step] = parts;
  if (!spectatorCode) throw new HttpError(404, 'NOT_FOUND', 'This tournament could not be found.');
  if (request.method === 'GET' && parts.length === 1) return readGameNight(request, spectatorCode);
  if (request.method === 'GET' && resource === 'profiles' && !id) {
    return searchProfiles(request, spectatorCode);
  }
  if (request.method === 'GET' && resource === 'check-in' && id === 'move') {
    return moveStatus(request, spectatorCode);
  }
  if (request.method === 'GET' && resource === 'scores' && !id) {
    return listScores(request, spectatorCode);
  }
  if (
    request.method === 'GET' &&
    resource === 'events' &&
    id &&
    action === 'view' &&
    parts.length === 4
  ) {
    return eventView(request, spectatorCode, id);
  }
  if (request.method === 'GET' && resource === 'events' && id && action === 'library') {
    if (parts.length === 4) return eventLibrary(request, spectatorCode, id);
  }

  if (request.method !== 'POST') {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'This method is not supported.');
  }

  if (resource === 'check-in' && !id) return checkIn(request, spectatorCode);
  if (resource === 'check-in' && id === 'move' && !action)
    return requestMove(request, spectatorCode);
  if (resource === 'check-in' && id === 'undo' && !action)
    return undoCheckIn(request, spectatorCode);
  if (resource === 'participants' && !id) return addParticipant(request, spectatorCode);
  if (resource === 'participants' && id && action === 'away') {
    return setAway(request, spectatorCode, id);
  }
  if (
    resource === 'participants' &&
    id &&
    (action === 'release' ||
      action === 'remove' ||
      action === 'restore' ||
      action === 'profile' ||
      action === 'move')
  ) {
    return adminRosterAction(request, spectatorCode, id, action);
  }
  if (resource === 'admin' && id === 'claim' && !action) return claimAdmin(request, spectatorCode);
  if (resource === 'admin' && id === 'pin' && !action)
    return changeAdminPin(request, spectatorCode);
  if (resource === 'admin' && id === 'sit-out' && !action) {
    return setAdminSitOut(request, spectatorCode);
  }
  if (resource === 'wifi' && !id) return setWifi(request, spectatorCode);
  if (resource === 'start') return startGameNight(request, spectatorCode);
  if (resource === 'scores' && id === 'adjustments' && !action) {
    return addAdjustment(request, spectatorCode);
  }
  if (resource === 'events' && id && parts.length === 5) {
    if (action === 'host' && step === 'offer') return offerHost(request, spectatorCode, id);
    if (action === 'host' && step === 'respond') {
      return respondToHostOffer(request, spectatorCode, id);
    }
    if (action === 'host' && step === 'reclaim') return reclaimHost(request, spectatorCode, id);
    if (action === 'teams' && step === 'move') return moveInDraft(request, spectatorCode, id);
    if (action === 'teams' && step === 'confirm') return confirmDraft(request, spectatorCode, id);
    if (action === 'naming' && step === 'extend') return extendNaming(request, spectatorCode, id);
    if (action === 'naming' && step === 'close') {
      return closeNamingRoute(request, spectatorCode, id);
    }
    if (action === 'tiebreak' && step === 'back') {
      return tiebreakBackRoute(request, spectatorCode, id);
    }
  }
  if (resource === 'teams' && id === 'move' && parts.length === 3) {
    return moveFixedTeams(request, spectatorCode);
  }
  if (resource === 'teams' && id && parts.length === 4) {
    if (action === 'names') return addNameOption(request, spectatorCode, id);
    if (action === 'ballot') return saveBallot(request, spectatorCode, id);
  }
  if (resource === 'events' && parts.length <= 4) {
    if (!id) return createEvent(request, spectatorCode);
    const eventRoutes: Record<string, typeof updateEvent> = {
      duplicate: duplicateEvent,
      delete: deleteEvent,
      excluded: setExcluded,
      start: startEventRoute,
      begin: beginEvent,
      setup: saveSetup,
      library: addEventLibraryItem,
      players: placePlayer,
      actions: eventAction,
      tick,
      flush,
      finish: finishEventRoute,
      cancel: cancelEventRoute,
      corrections: addCorrection,
      tiebreak: tiebreakRoute,
    };
    if (!action) return updateEvent(request, spectatorCode, id);
    const route = Object.hasOwn(eventRoutes, action) ? eventRoutes[action] : undefined;
    if (route) return route(request, spectatorCode, id);
  }
  if (resource === 'complete') return completeGameNight(request, spectatorCode);
  if (resource === 'reopen' && !id) return reopenGameNight(request, spectatorCode);
  if (resource === 'delete' && !id) return deleteGameNight(request, spectatorCode);
  throw new HttpError(404, 'NOT_FOUND', 'The requested game-night operation was not found.');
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
