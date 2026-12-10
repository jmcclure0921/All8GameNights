export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}

export type TeamMode = 'fixed' | 'random';
export type TeamNameMode = 'manual' | 'random';

export interface CreateTournamentRequest {
  organiserPin: string;
  adminPin: string;
  adminTokenHash: string;
  teamMode: TeamMode;
  teamNameMode: TeamNameMode;
}

export interface CreatedGameNightResponse {
  gameNight: {
    id: string;
    status: 'setup';
    createdAt: string;
    teamMode: TeamMode;
    teamNameMode: TeamNameMode;
  };
  spectatorCode: string;
}
