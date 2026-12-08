import type { WifiDetails } from '../../lib/wifi-code';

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
  /** The tie for the win was let stand: the winners share it. */
  jointWinners?: boolean;
  serverNow?: string;
  /** Shown to everyone who can open the tournament; the site is reachable only at home. */
  wifi?: WifiDetails | null;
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
  teamMode?: 'fixed' | 'random' | null;
  teamNameMode?: 'manual' | 'random' | null;
  /** The fixed teams, once formed (fixed team mode only). */
  fixedTeams?: FixedTeams | null;
}

export interface FixedTeams {
  id: string;
  teams: { id: string; name: string; memberIds: string[] }[];
}

export interface NameOption {
  id: string;
  name: string;
  /** Whether this device's player suggested it. */
  mine: boolean;
}

export interface NamingStanding {
  leaderOptionId: string | null;
  rounds: { counts: Record<string, number>; eliminated: string | null }[];
}

/** A team event's teams while they are formed, named and revealed. */
export interface TeamSetView {
  id: string;
  stage: 'draft' | 'naming' | 'reveal' | 'ready';
  namingDeadline: string | null;
  /** Empty for anyone but the host while the host drafts. */
  teams: {
    id: string;
    name: string | null;
    placeholder: string;
    memberIds: string[];
    lockedIn: string[];
    eligible: string[];
    /** Host only, while naming. */
    options?: NameOption[];
    standing?: NamingStanding;
  }[];
  myTeam?: {
    teamId: string;
    options?: NameOption[];
    myRanking?: string[];
    lockedIn?: boolean;
    standing?: NamingStanding;
  };
}

export type EventStatus = 'pending' | 'forming' | 'active' | 'tiebreak' | 'finished' | 'cancelled';

/** An event waiting on tie-breakers: the tied groups and the tie-breakers on offer. */
export interface EventTie {
  groups: { place: number; ids: string[]; settled: boolean; order: string[][] | null }[];
  available: { key: string; name: string }[];
  /** The running tie-breaker event, if any. */
  running: string | null;
}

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
  /** Tie-breakers settle a tie; they score nothing. */
  role?: 'event' | 'tiebreaker';
  /** For a tie-breaker: the event whose tie it settles (none for a tournament tie). */
  parentEventId?: string | null;
  status: EventStatus;
  tie?: EventTie | null;
  allowLateJoin: boolean;
  version: number;
  host: { participantId: string | null; displayName: string | null; pendingOfferTo: string | null };
  viewerIsHost: boolean;
  wakeAt: string | null;
  players: EventPlayer[];
  teams: { id: string; name: string }[];
  teamSet: TeamSetView | null;
  attention: EventAttention | null;
  view: unknown;
  /** This device's audience for live views: `host`, its participant id, or null. */
  audience?: string | null;
  /** How this device's view differs from the public view in live messages. */
  privateView?: unknown;
  results: EventResultsSummary | null;
  /** Host only. */
  config?: unknown;
  setup?: unknown;
  /** Host only, before the start: why the setup is not ready, or null. */
  setupIncomplete?: string | null;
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
  teamSet: TeamSetView | null;
  view: unknown;
  audience?: string | null;
  privateView?: unknown;
}

export interface Winner {
  profileId?: string;
  displayName: string;
  score: number;
}

/** One completed tournament in the Hall of Fame. */
export interface LeaderboardEntry {
  gameNightId: string;
  date: string;
  participants: { profileId?: string; displayName: string; score: number }[];
  /** Empty when nobody scored. */
  winners: Winner[];
}

export interface AllTimeEntry {
  profileId: string;
  displayName: string;
  wins: number;
  tournamentsAttended: number;
  pointsEarned: number;
  pointsPossible: number;
}

export interface EventRecord {
  typeKey: string;
  name: string;
  top: {
    profileId: string;
    displayName: string;
    eventsPlayed: number;
    pointsEarned: number;
    pointsPossible: number;
  }[];
}
