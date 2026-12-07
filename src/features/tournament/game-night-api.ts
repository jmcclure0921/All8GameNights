import { apiRequest } from '../../lib/api-client';
import { randomId } from '../../lib/device';
import type { GameNight, LeaderboardEntry, Participant, ChallengeRound, Team } from './types';
import type { CreatedGameNightResponse, CreateTournamentRequest } from '../../lib/api-types';

export const gameNightApi = {
  create: (request: CreateTournamentRequest) =>
    apiRequest<CreatedGameNightResponse>('game-nights', { method: 'POST', body: request }),

  snapshot: (spectatorCode: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}`, {
      tournamentCode: spectatorCode,
    }),

  addParticipant: (spectatorCode: string, hostCapability: string, displayName: string) =>
    apiRequest<{ participant: Participant }>(`game-nights/${spectatorCode}/participants`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: { displayName },
    }),

  createTeam: (spectatorCode: string, hostCapability: string, name: string) =>
    apiRequest<{ team: Team }>(`game-nights/${spectatorCode}/teams`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: { name },
    }),

  randomizeTeams: (spectatorCode: string, hostCapability: string) =>
    apiRequest<{ updatedCount: number }>(`game-nights/${spectatorCode}/teams/randomize`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  generateTeams: (
    spectatorCode: string,
    hostCapability: string,
    mode: 'team_count' | 'players_per_team',
    count: number,
  ) =>
    apiRequest<{ teamCount: number; updatedCount: number }>(
      `game-nights/${spectatorCode}/teams/generate`,
      {
        method: 'POST',
        tournamentCode: spectatorCode,
        adminToken: hostCapability,
        body: { mode, count },
      },
    ),

  renameTeam: (spectatorCode: string, hostCapability: string, teamId: string, name: string) =>
    apiRequest<{ team: Team }>(`game-nights/${spectatorCode}/teams/${teamId}`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: { name },
    }),

  deleteTeam: (spectatorCode: string, hostCapability: string, teamId: string) =>
    apiRequest<{ deleted: boolean }>(`game-nights/${spectatorCode}/teams/${teamId}/delete`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  assignTeam: (
    spectatorCode: string,
    hostCapability: string,
    participantId: string,
    teamId: string | null,
  ) =>
    apiRequest<{ participant: Participant }>(
      `game-nights/${spectatorCode}/participants/${participantId}/team`,
      {
        method: 'POST',
        tournamentCode: spectatorCode,
        adminToken: hostCapability,
        body: { teamId },
      },
    ),

  start: (spectatorCode: string, hostCapability: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}/start`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  updateScore: (spectatorCode: string, participantId: string, delta: number) =>
    apiRequest<{ participant: Participant }>(
      `game-nights/${spectatorCode}/participants/${participantId}/score`,
      {
        method: 'POST',
        body: { delta, idempotencyKey: randomId() },
      },
    ),

  drawChallenge: (spectatorCode: string, hostCapability: string, participantId: string) =>
    apiRequest<{ challengeRound: ChallengeRound }>(`game-nights/${spectatorCode}/challenge-draws`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: { participantId, idempotencyKey: randomId() },
    }),

  timer: (
    spectatorCode: string,
    hostCapability: string,
    roundId: string,
    action: 'start' | 'pause' | 'resume' | 'reset' | 'finish',
    durationSeconds?: number,
  ) =>
    apiRequest<{ challengeRound: ChallengeRound }>(
      `game-nights/${spectatorCode}/challenge-rounds/${roundId}/timer`,
      {
        method: 'POST',
        tournamentCode: spectatorCode,
        adminToken: hostCapability,
        body: { action, durationSeconds },
      },
    ),

  complete: (spectatorCode: string, hostCapability: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}/complete`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  leaderboard: () => apiRequest<{ entries: LeaderboardEntry[] }>('leaderboard'),
};
