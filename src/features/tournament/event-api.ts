import { apiRequest } from '../../lib/api-client';
import { randomId } from '../../lib/device';
import type { EventViewResponse } from './types';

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

  start: (code: string, eventId: string) =>
    post<{ status: string; version: number; setupChanges: string[] }>(
      code,
      `events/${eventId}/start`,
    ),

  /** `confirm` finishes despite the event type's warning (409 FINISH_WARNING). */
  finish: (code: string, eventId: string, confirm = false) =>
    post<{ status: string; version: number }>(
      code,
      `events/${eventId}/finish`,
      confirm ? { confirm: true } : {},
    ),

  cancel: (code: string, eventId: string) =>
    post<{ status: string; version: number }>(code, `events/${eventId}/cancel`),

  action: (code: string, eventId: string, type: string, payload: unknown = null) =>
    // The idempotency key makes a repeat after a cut-off answer harmless: one key, one action.
    post<{ version: number; view: unknown }>(
      code,
      `events/${eventId}/actions`,
      { type, payload, idempotencyKey: randomId() },
      true,
    ),

  tick: (code: string, eventId: string) =>
    apiRequest<{ applied: boolean; version: number }>(
      `game-nights/${code}/events/${eventId}/tick`,
      { method: 'POST', tournamentCode: code },
    ),

  view: (code: string, eventId: string, anonymous = false) =>
    apiRequest<EventViewResponse>(`game-nights/${code}/events/${eventId}/view`, {
      tournamentCode: code,
      ...(anonymous ? { adminToken: null, playerToken: null } : {}),
    }),
};
