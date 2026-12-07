import { apiRequest } from '../../lib/api-client';
import type { GameNight, LeaderboardEntry } from './types';
import type { CreatedGameNightResponse, CreateTournamentRequest } from '../../lib/api-types';

export const gameNightApi = {
  create: (request: CreateTournamentRequest) =>
    apiRequest<CreatedGameNightResponse>('game-nights', { method: 'POST', body: request }),

  snapshot: (spectatorCode: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}`, {
      tournamentCode: spectatorCode,
    }),

  start: (spectatorCode: string, hostCapability: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}/start`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  complete: (spectatorCode: string, hostCapability: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}/complete`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  leaderboard: () => apiRequest<{ entries: LeaderboardEntry[] }>('leaderboard'),
};
