// Challenges' shapes: library items, options, setup, state, the projection every role
// receives, the results recap, and action payloads. See specs/005-challenge-event/.
import type { EventContext } from '../types.ts';

export type Form = 'solo' | 'matched';

/** A challenge in the library. Equipment is named from the type's "equipment" list. */
export interface ChallengeItem {
  name: string; // 1-100 characters
  instructions: string; // 0-300 characters
  form: Form;
  sideSize: number | null; // matched: 1-8; solo: null
  equipment: string[]; // equipment names, 0-8, no repeats by key
  attempts: number; // 1-9
  passesNeeded: number; // 1..attempts
  timeLimitSeconds: number | null; // 5-3600; null = the event's default
}

export interface ChallengesConfig {
  passPoints: number;
  teamBonus: number;
  defaultTimeLimitSeconds: number;
}

export interface PoolChallenge {
  itemId: string;
  name: string;
  instructions: string;
  form: Form;
  sideSize: number | null;
  equipment: string[]; // equipment keys
  attempts: number;
  passesNeeded: number;
  timeLimitSeconds: number | null;
}

export interface ChallengesSetup {
  /** By equipment key; a key with no entry is available with a count of one. */
  equipment: Record<string, { available: boolean; count: number }>;
  leftOut: string[]; // challenge item ids
  newFirst: boolean;
  /** Written at Start: the equipment on hand. */
  equipmentList: { key: string; name: string; count: number }[] | null;
  /** Written at Start: every playable challenge in deal order, at most 150. */
  pool: PoolChallenge[] | null;
}

export type Phase =
  'waiting' | 'running' | 'paused' | 'stopped' | 'disputed' | 'between' | 'done' | 'withdrawn';

export type Winner = 'holder' | 'opponents' | 'draw';

/**
 * A challenge's clock. Running: `deadline` set. Paused: `leftMs` set. Stopped (an attempt's
 * outcome awaited): `elapsedMs` set, with whether time ran out.
 */
export interface Clock {
  deadline: number | null;
  leftMs: number | null;
  elapsedMs: number | null;
  timedOut: boolean;
}

export interface Attempt {
  passed: boolean | null; // null = cut short by ending early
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

export type Snapshot = Pick<
  Challenge,
  'phase' | 'since' | 'clock' | 'played' | 'result' | 'answers' | 'endPass'
> & { held: boolean };

export interface Challenge {
  pos: number; // position in setup.pool
  itemId: string;
  equipment: string[]; // keys
  side: number; // 0 = solo; otherwise players per side
  attempts: number;
  passesNeeded: number;
  timeLimitMs: number;
  phase: Phase;
  since: number;
  clock: Clock | null;
  played: Attempt[];
  result: Result | null;
  oppTeam: string | null;
  opponents: string[];
  partners: string[];
  readyAt: number | null;
  answers: Record<string, { winner: Winner; at: number }>;
  endPass: { at: number } | null;
  /** The last undoable tap by a player. `answers` is kept for an answer that decided. */
  undo: {
    by: string;
    at: number;
    kind: 'start' | 'done' | 'outcome' | 'end' | 'answer';
    prev: Snapshot;
    answers?: Record<string, { winner: Winner; at: number }>;
  } | null;
}

export interface LogLine {
  at: number;
  type: 'result' | 'host';
  holder: string | null;
  what: string;
  detail?: string;
}

export interface EquipmentState {
  name: string;
  count: number;
  holds: string[]; // holders with one unit
}

export interface ChallengesState {
  open: boolean;
  lastCall: boolean;
  deck: number[]; // pool positions not yet dealt in this pass; never projected
  challenges: Record<string, Challenge>; // by holder
  equipment: Record<string, EquipmentState>;
  swaps: { from: string; to: string; at: number }[];
  oppCount: Record<string, number>;
  usedItemIds: string[];
  log: LogLine[];
}

export type Ctx = EventContext<ChallengesConfig, ChallengesSetup>;

/** Why a challenge cannot start now; shown to everyone. */
export type StartBlock =
  | { kind: 'closed' }
  | { kind: 'equipment'; key: string; holders: string[] }
  | { kind: 'busy'; participantId: string }
  | { kind: 'sides' }
  | { kind: 'notReady' }
  | { kind: 'unplayable'; reason: string }
  | null;

/** One dealt challenge as every screen receives it; empty fields are left out. */
export interface ChallengeView {
  holder: string;
  name: string;
  instructions: string;
  side: number; // 0 = solo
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
  block?: Exclude<StartBlock, null>;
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
  challenges: ChallengeView[];
  /** Present players the deal found nothing for. */
  without: string[];
  equipment: { key: string; name: string; count: number; holds: string[] }[];
  swaps: { from: string; to: string; at: number }[];
  log: LogLine[];
  /** The host's own block: what needs them, and who is still to play. */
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
