export type GameNightStatus = 'setup' | 'active' | 'completed';

export type TimerStatus = 'ready' | 'running' | 'paused' | 'expired' | 'stopped';

export interface Participant {
  id: string;
  gameNightId: string;
  /** The person's lasting profile; absent only in very old snapshots. */
  profileId?: string;
  displayName: string;
  score: number;
  teamId: string | null;
  createdAt: string;
  /** Whether a phone is checked in as this player. */
  hasDevice?: boolean;
  away?: boolean;
  removed?: boolean;
  hasPlayed?: boolean;
}

export type ViewerRole = 'admin' | 'player' | 'viewer';

export interface Viewer {
  role: ViewerRole;
  participantId: string | null;
}

/** Admin-only requests waiting for a decision. */
export interface PendingRequests {
  moveRequests: string[];
  lateArrivals: string[];
}

export interface Team {
  id: string;
  gameNightId: string;
  name: string;
  score: number;
  createdAt: string;
}

export interface Challenge {
  id: string;
  name: string;
  instructions: string;
  enabled: boolean;
}

export interface ChallengeRound {
  id: string;
  gameNightId: string;
  participantId: string;
  challenge: Challenge;
  selectedAt: string;
  finishedAt: string | null;
  timerStatus: TimerStatus;
  durationSeconds: number | null;
  deadlineAt: string | null;
  pausedRemainingSeconds: number | null;
}

export interface GameNight {
  id: string;
  status: GameNightStatus;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  participants: Participant[];
  teams: Team[];
  challengeRounds: ChallengeRound[];
  availableChallengeCount: number;
  challengeCatalogAvailable: boolean;
  winners?: Winner[];
  viewer?: Viewer;
  pending?: PendingRequests;
}

export interface Winner {
  displayName: string;
  score: number;
}

export interface LeaderboardEntry {
  gameNightId: string;
  date: string;
  participants: Participant[];
  winners: Winner[];
}
