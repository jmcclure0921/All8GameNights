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
import { readGameNight } from './read.ts';
import { drawChallenge } from './draw-challenge.ts';
import { controlTimer } from './challenge-timer.ts';
import {
  assignParticipantToTeam,
  createTeam,
  generateTeams,
  randomizeTeams,
  updateTeam,
} from './teams.ts';

export { getSnapshot, mapParticipant, requireTournamentAdmin, resolveNight };

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return optionsResponse(request);
  const { pathname } = new URL(request.url);
  const pathParts = pathname.split('/').filter(Boolean);
  const functionIndex = pathParts.indexOf('game-nights');
  const parts = functionIndex === -1 ? pathParts : pathParts.slice(functionIndex + 1);

  if (request.method === 'POST' && parts.length === 0) return createTournament(request);

  const [spectatorCode, resource, id, action] = parts;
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
  if (resource === 'start') return startGameNight(request, spectatorCode);
  if (resource === 'scores' && id === 'adjustments' && !action) {
    return addAdjustment(request, spectatorCode);
  }
  if (resource === 'teams' && !id) return createTeam(request, spectatorCode);
  if (resource === 'teams' && id === 'randomize') return randomizeTeams(request, spectatorCode);
  if (resource === 'teams' && id === 'generate') return generateTeams(request, spectatorCode);
  if (resource === 'teams' && id) return updateTeam(request, spectatorCode, id, action);
  if (resource === 'participants' && id && action === 'team') {
    return assignParticipantToTeam(request, spectatorCode, id);
  }
  if (resource === 'challenge-draws') return drawChallenge(request, spectatorCode);
  if (resource === 'challenge-rounds' && id && action === 'timer') {
    return controlTimer(request, spectatorCode, id);
  }
  if (resource === 'complete') return completeGameNight(request, spectatorCode);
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
