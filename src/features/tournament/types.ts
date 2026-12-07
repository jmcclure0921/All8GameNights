export type GameNightStatus = 'setup' | 'active' | 'completed';

export interface Participant {
  id: string;
  gameNightId: string;
  /** The person's lasting profile; absent only in very old snapshots. */
  profileId?: string;
  displayName: string;
  score: number;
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

export interface GameNight {
  id: string;
  status: GameNightStatus;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  serverNow?: string;
  participants: Participant[];
  /** The admin's own player, once checked in from an admin device. */
  adminParticipantId?: string | null;
  /** Admin only: whether the admin sits out of events. */
  adminSitsOut?: boolean;
  events: EventSummary[];
  eventTypes: EventTypeSummary[];
  winners?: Winner[];
  viewer?: Viewer;
  pending?: PendingRequests;
}

export type EventStatus = 'pending' | 'forming' | 'active' | 'finished' | 'cancelled';

export type RosterReason =
  'excluded' | 'away' | 'removed' | 'no_phone' | 'barred' | 'admin_sitting_out';

export interface EventPlayer {
  participantId: string;
  teamId: string | null;
  joinedLate: boolean;
  left: boolean;
}

export interface EventAttention {
  message: string;
  participantIds: string[];
  teamIds?: string[];
  deadline: string | null;
}

export interface EventResultsSummary {
  players: Record<string, { points: number; possible: number }>;
  /** Optional text shown in place of a team's number, e.g. "3 of 5". */
  teamLabels?: Record<string, string>;
  teams?: Record<string, number>;
  host: string | null;
  recap?: unknown;
}

/** One event as the snapshot shows it to this caller. */
export interface EventSummary {
  id: string;
  typeKey: string;
  name: string;
  title: string;
  position: number;
  kind: 'individual' | 'team' | null;
  status: EventStatus;
  allowLateJoin: boolean;
  version: number;
  host: { participantId: string | null; displayName: string | null; pendingOfferTo: string | null };
  viewerIsHost: boolean;
  wakeAt: string | null;
  players: EventPlayer[];
  teams: { id: string; name: string }[];
  teamSet: unknown;
  attention: EventAttention | null;
  view: unknown;
  results: EventResultsSummary | null;
  /** Host only. */
  config?: unknown;
  setup?: unknown;
  roster?: {
    participantId: string;
    displayName: string;
    playing: boolean;
    reason: RosterReason | null;
  }[];
}

export interface EventTypeSummary {
  key: string;
  name: string;
  description: string;
  kind: 'individual' | 'team';
  minPlayers: number;
  maxPlayers: number;
  minTeams: number;
  maxTeams: number;
  hostCanPlay: boolean;
  needsPhones: boolean;
  defaultAllowLateJoin: boolean;
  defaultConfig: unknown;
  hasSetup: boolean;
}

/** `GET …/events/{id}/view` */
export interface EventViewResponse {
  status: EventStatus;
  version: number;
  wakeAt: string | null;
  attention: EventAttention | null;
  teamSet: unknown;
  view: unknown;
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
