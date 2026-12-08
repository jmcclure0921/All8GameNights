import { apiRequest } from '../../lib/api-client';
import { randomId } from '../../lib/device';
import type { LibraryItemRecord } from '../library/library-api';
import type { EventViewResponse } from './types';

export interface TeamStart {
  teamCount: number;
  placement: 'random' | 'assigned';
  /** Participant id to team index, for assigned placement. */
  assignments?: Record<string, number>;
}

interface PendingEvent {
  id: string;
  typeKey: string;
  title: string;
  position: number;
  status: string;
  allowLateJoin: boolean;
  version: number;
}

function post<T>(code: string, path: string, body: unknown = {}, retryWhenCut = false) {
  return apiRequest<T>(`game-nights/${code}/${path}`, {
    method: 'POST',
    tournamentCode: code,
    body,
    retryWhenCut,
  });
}

/** Event endpoints; the device's stored admin and player tokens are attached. */
export const eventApi = {
  create: (
    code: string,
    body: { typeKey: string; title: string; allowLateJoin?: boolean; config?: unknown },
  ) => post<{ event: PendingEvent }>(code, 'events', body),

  update: (
    code: string,
    eventId: string,
    body: { title?: string; allowLateJoin?: boolean; config?: unknown; position?: number },
  ) => post<{ event: PendingEvent }>(code, `events/${eventId}`, body),

  duplicate: (code: string, eventId: string) =>
    post<{ event: PendingEvent }>(code, `events/${eventId}/duplicate`),

  remove: (code: string, eventId: string) =>
    post<{ deleted: boolean }>(code, `events/${eventId}/delete`),

  setExcluded: (code: string, eventId: string, participantIds: string[]) =>
    post<{ excludedParticipantIds: string[] }>(code, `events/${eventId}/excluded`, {
      participantIds,
    }),

  /** A team event without fixed teams takes the number of teams and how to place players. */
  start: (code: string, eventId: string, teams?: TeamStart) =>
    post<{ status: string; version: number; setupChanges: string[] }>(
      code,
      `events/${eventId}/start`,
      teams ?? {},
    ),

  /** Saves a pending event's setup; the event type checks it against its library (host). */
  saveSetup: (code: string, eventId: string, setup: unknown) =>
    post<{ setup: unknown; changes: string[]; incomplete: string | null }>(
      code,
      `events/${eventId}/setup`,
      { setup },
    ),

  /** The event type's library with usage, for the event's host. */
  library: (code: string, eventId: string) =>
    apiRequest<{ items: LibraryItemRecord[]; lists?: Record<string, string[]> }>(
      `game-nights/${code}/events/${eventId}/library`,
      { tournamentCode: code },
    ),

  addLibraryItem: (code: string, eventId: string, data: unknown) =>
    post<{ item: LibraryItemRecord }>(code, `events/${eventId}/library`, { data }),

  /** Offers the event's host role to a player, or withdraws the offer with `null` (admin). */
  offerHost: (code: string, eventId: string, participantId: string | null) =>
    post<{ pendingOfferTo: string | null; version: number }>(code, `events/${eventId}/host/offer`, {
      participantId,
    }),

  /** The offered player's answer; `confirmStopPlaying` where the host cannot play. */
  respondHost: (code: string, eventId: string, accept: boolean, confirmStopPlaying = false) =>
    post<{ hosting: boolean; version: number }>(code, `events/${eventId}/host/respond`, {
      accept,
      ...(confirmStopPlaying ? { confirmStopPlaying: true } : {}),
    }),

  /** The admin takes the host role back at once. */
  reclaimHost: (code: string, eventId: string, confirmStopPlaying = false) =>
    post<{ version: number }>(
      code,
      `events/${eventId}/host/reclaim`,
      confirmStopPlaying ? { confirmStopPlaying: true } : {},
    ),

  moveInDraft: (code: string, eventId: string, participantId: string, teamId: string) =>
    post<{ version: number }>(code, `events/${eventId}/teams/move`, { participantId, teamId }),

  confirmTeams: (code: string, eventId: string) =>
    post<{ stage: string; version: number }>(code, `events/${eventId}/teams/confirm`),

  extendNaming: (code: string, eventId: string) =>
    post<{ namingDeadline: string; version: number }>(code, `events/${eventId}/naming/extend`),

  closeNaming: (code: string, eventId: string) =>
    post<{ stage: string; version: number }>(code, `events/${eventId}/naming/close`),

  begin: (code: string, eventId: string) =>
    post<{ status: string; version: number }>(code, `events/${eventId}/begin`),

  /** Puts a late arrival on one of a running team event's teams. */
  placeLate: (code: string, eventId: string, participantId: string, teamId: string) =>
    post<{ version: number }>(code, `events/${eventId}/players`, { participantId, teamId }),

  /** Moves a player between the fixed teams, between events (admin). */
  moveFixed: (code: string, participantId: string, teamId: string) =>
    post<{ version?: number }>(code, 'teams/move', { participantId, teamId }),

  suggestName: (code: string, teamId: string, name: string | null) =>
    post<{ option: { id: string; name: string } }>(
      code,
      `teams/${teamId}/names`,
      name === null ? { generate: true } : { name },
    ),

  saveBallot: (code: string, teamId: string, ranking: string[], lockIn: boolean) =>
    post<{ lockedIn: boolean; closed: boolean }>(code, `teams/${teamId}/ballot`, {
      ranking,
      lockIn,
    }),

  /** `confirm` finishes despite the event type's warning (409 FINISH_WARNING). */
  finish: (code: string, eventId: string, confirm = false) =>
    post<{ status: string; version: number }>(
      code,
      `events/${eventId}/finish`,
      confirm ? { confirm: true } : {},
    ),

  cancel: (code: string, eventId: string) =>
    post<{ status: string; version: number }>(code, `events/${eventId}/cancel`),

  /** Starts a tie-breaker for one tied group, or (`typeKey` null) lets the tie stand. */
  breakTie: (code: string, eventId: string, group: number, typeKey: string | null) =>
    post<{ status: string; version: number; tiebreakEventId: string | null }>(
      code,
      `events/${eventId}/tiebreak`,
      typeKey === null ? { group, stand: true } : { group, typeKey },
    ),

  /** Back to the event exactly as it was, while no tie has been settled. */
  backFromTie: (code: string, eventId: string) =>
    post<{ status: string; version: number }>(code, `events/${eventId}/tiebreak/back`),

  action: (code: string, eventId: string, type: string, payload: unknown = null) =>
    // The idempotency key makes a repeat after a cut-off answer harmless: one key, one action.
    post<{
      version: number;
      view: unknown;
      audience?: string | null;
      privateView?: unknown;
      deferred?: boolean;
    }>(code, `events/${eventId}/actions`, { type, payload, idempotencyKey: randomId() }, true),

  tick: (code: string, eventId: string) =>
    apiRequest<{ applied: boolean; version: number; deferred?: boolean }>(
      `game-nights/${code}/events/${eventId}/tick`,
      { method: 'POST', tournamentCode: code },
    ),

  /** Asks for a live message the server held back to keep its pace. */
  flush: (code: string, eventId: string) =>
    apiRequest<{ sent: boolean; retryInMs: number | null }>(
      `game-nights/${code}/events/${eventId}/flush`,
      { method: 'POST', tournamentCode: code },
    ),

  view: (code: string, eventId: string, anonymous = false) =>
    apiRequest<EventViewResponse>(`game-nights/${code}/events/${eventId}/view`, {
      tournamentCode: code,
      ...(anonymous ? { adminToken: null, playerToken: null } : {}),
    }),
};
