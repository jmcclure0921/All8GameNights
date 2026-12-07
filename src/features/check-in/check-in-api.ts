import { apiRequest } from '../../lib/api-client';
import type { Participant } from '../tournament/types';

export type ProfileStatus = 'available' | 'checked_in' | 'removed';

export interface ProfileMatch {
  id: string;
  displayName: string;
  tournamentsAttended: number;
  wins: number;
  status: ProfileStatus;
}

export type MoveStatus = 'none' | 'pending' | 'approved';

export type CheckInWho = { profileId: string } | { displayName: string };

export const checkInApi = {
  searchProfiles: (code: string, query: string) =>
    apiRequest<{ profiles: ProfileMatch[] }>(
      `game-nights/${code}/profiles?q=${encodeURIComponent(query)}`,
      { tournamentCode: code },
    ),

  /** Sends only the token's hash; the same hash on a retry returns the same check-in. */
  checkIn: (code: string, who: CheckInWho, tokenHash: string) =>
    apiRequest<{ participant: Participant }>(`game-nights/${code}/check-in`, {
      method: 'POST',
      tournamentCode: code,
      playerToken: null,
      body: { ...who, tokenHash },
    }),

  requestMove: (code: string, profileId: string, tokenHash: string) =>
    apiRequest<{ status: MoveStatus; participantId: string }>(`game-nights/${code}/check-in/move`, {
      method: 'POST',
      tournamentCode: code,
      playerToken: null,
      body: { profileId, tokenHash },
    }),

  moveStatus: (code: string, tokenHash: string) =>
    apiRequest<{ status: MoveStatus; participantId: string | null }>(
      `game-nights/${code}/check-in/move?tokenHash=${tokenHash}`,
      { tournamentCode: code, playerToken: null },
    ),

  undo: (code: string) =>
    apiRequest<{ undone: boolean }>(`game-nights/${code}/check-in/undo`, {
      method: 'POST',
      tournamentCode: code,
      body: {},
    }),
};
