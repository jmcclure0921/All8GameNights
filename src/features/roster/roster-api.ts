import { apiRequest } from '../../lib/api-client';
import type { Participant } from '../tournament/types';

export type RosterAction = 'release' | 'remove' | 'restore';

function post<T>(code: string, path: string, body: unknown) {
  return apiRequest<T>(`game-nights/${code}/${path}`, {
    method: 'POST',
    tournamentCode: code,
    body,
  });
}

export const rosterApi = {
  /** Adds a player without a phone, from an existing profile or a new name. */
  add: (code: string, who: { profileId: string } | { displayName: string }) =>
    post<{ participant: Participant }>(code, 'participants', who),

  setAway: (code: string, participantId: string, away: boolean) =>
    post<{ participant: Participant }>(code, `participants/${participantId}/away`, { away }),

  action: (code: string, participantId: string, action: RosterAction) =>
    post<{ participant: Participant }>(code, `participants/${participantId}/${action}`, {}),

  switchProfile: (code: string, participantId: string, profileId: string) =>
    post<{ participant: Participant }>(code, `participants/${participantId}/profile`, {
      profileId,
    }),

  resolveMove: (code: string, participantId: string, approve: boolean) =>
    post<{ participant: Participant }>(code, `participants/${participantId}/move`, { approve }),

  renameProfile: (code: string, profileId: string, displayName: string) =>
    apiRequest<{ profile: { id: string; displayName: string } }>(`profiles/${profileId}/rename`, {
      method: 'POST',
      tournamentCode: code,
      playerToken: null,
      body: { code, displayName },
    }),
};
