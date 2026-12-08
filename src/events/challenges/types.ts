// Challenges' shapes as the screens receive them. The server's are in
// supabase/functions/_shared/events/challenges/types.ts.

export type Form = 'solo' | 'matched';
export type Phase =
  'waiting' | 'running' | 'paused' | 'stopped' | 'disputed' | 'between' | 'done' | 'withdrawn';
export type Winner = 'holder' | 'opponents' | 'draw';

export interface ChallengeItem {
  name: string;
  instructions: string;
  form: Form;
  sideSize: number | null;
  equipment: string[];
  attempts: number;
  passesNeeded: number;
  timeLimitSeconds: number | null;
}

export interface ChallengesConfig {
  passPoints: number;
  teamBonus: number;
  defaultTimeLimitSeconds: number;
}

export interface ChallengesSetup {
  equipment: Record<string, { available: boolean; count: number }>;
  leftOut: string[];
  newFirst: boolean;
  equipmentList: unknown;
  pool: unknown;
}

export interface Clock {
  deadline: number | null;
  leftMs: number | null;
  elapsedMs: number | null;
  timedOut: boolean;
}

export interface Attempt {
  passed: boolean | null;
  ms: number;
  timedOut: boolean;
}

export interface Result {
  passed: boolean;
  ms: number;
  timedOut: boolean;
  early: boolean;
  byHost: boolean;
}

export type StartBlock =
  | { kind: 'closed' }
  | { kind: 'equipment'; key: string; holders: string[] }
  | { kind: 'busy'; participantId: string }
  | { kind: 'sides' }
  | { kind: 'notReady' }
  | { kind: 'unplayable'; reason: string };

/** One dealt challenge as sent; empty fields are left out (see `challengeOf`). */
export interface ChallengeWire {
  holder: string;
  name: string;
  instructions: string;
  side: number;
  attempts: number;
  passesNeeded: number;
  timeLimitMs: number;
  phase: Phase;
  since: number;
  equipment?: string[];
  clock?: Clock;
  played?: Attempt[];
  result?: Result;
  oppTeam?: string;
  opponents?: string[];
  partners?: string[];
  readyAt?: number;
  answers?: Record<string, { winner: Winner; at: number }>;
  endPass?: { at: number };
  undo?: { by: string; at: number; kind: string; authors?: Record<string, number> };
  block?: StartBlock;
}

/** One dealt challenge with every field filled in. */
export interface Challenge {
  holder: string;
  name: string;
  instructions: string;
  side: number;
  attempts: number;
  passesNeeded: number;
  timeLimitMs: number;
  phase: Phase;
  since: number;
  equipment: string[];
  clock: Clock | null;
  played: Attempt[];
  passes: number;
  result: Result | null;
  oppTeam: string | null;
  opponents: string[];
  partners: string[];
  readyAt: number | null;
  answers: Record<string, { winner: Winner; at: number }>;
  endPass: { at: number } | null;
  undo: { by: string; at: number; kind: string; authors: Record<string, number> } | null;
  block: StartBlock | null;
}

export interface LogLine {
  at: number;
  type: 'result' | 'host';
  holder: string | null;
  what: string;
  detail?: string;
}

export interface NeedsYou {
  kind: 'disputed' | 'noPhone' | 'noResult' | 'waiting' | 'unplayable' | 'noChallenge';
  holder: string;
  due: number;
  detail?: string;
}

export interface ChallengesView {
  open: boolean;
  lastCall: boolean;
  passPoints: number;
  teamBonus: number;
  players: { id: string; name: string; teamId: string | null; left: boolean; late: boolean }[];
  teams: { id: string; name: string; passed: number; recorded: number }[];
  challenges: ChallengeWire[];
  without: string[];
  equipment: { key: string; name: string; count: number; holds: string[] }[];
  swaps: { from: string; to: string; at: number }[];
  log: LogLine[];
  host?: { needsYou: NeedsYou[]; outstanding: string[] };
}

export interface ChallengesRecap {
  players: {
    participantId: string;
    name: string;
    teamId: string;
    challenge: string;
    passed: boolean | null;
    ms: number | null;
    timedOut: boolean;
    points: number | null;
  }[];
  teams: { teamId: string; name: string; passed: number; recorded: number; level: boolean }[];
  best: string[];
  fastest: { participantId: string; name: string; challenge: string; ms: number } | null;
}
