// Quiz Board's shapes as the screens receive them. The server's are in
// supabase/functions/_shared/events/quiz-board/types.ts; files arrive signed as FileRef.
import type { FileRef } from '../../lib/files';

export type Level = 1 | 2 | 3 | 4 | 5 | 'final';
export type MediaKind = 'image' | 'audio' | 'video';
export type EntryMode = 'phones' | 'inPerson';
export type Phase = 'check' | 'board' | 'question' | 'wager' | 'roundChange' | 'final' | 'done';

/** A file as stored in library items and setup. */
export type FileMarker = { $file: string };

export interface QuizItem {
  category: string;
  level: Level;
  question: string;
  answer: string;
  media?: { kind: MediaKind; file: FileMarker };
  answerImage?: FileMarker;
}

export interface QuizConfig {
  placePoints: [number, number, number];
}

export interface Square {
  itemId: string;
  category: string;
  question: string;
  answer: string;
  media?: { kind: MediaKind; file: FileMarker | FileRef };
  answerImage?: FileMarker | FileRef;
}

export interface QuizSetup {
  rounds: {
    categories: { name: string; squares: (Square | null)[] }[];
    wagerCount: 0 | 1 | 2;
    wagerSquares: [number, number][];
  }[];
  final: {
    on: boolean;
    square: Square | null;
    guaranteedStake: number | null;
    wagersOn: EntryMode;
    answersOn: EntryMode;
  };
}

export interface SquareRef {
  round: number;
  category: number;
  level: number;
}

export interface Media {
  kind: MediaKind;
  file: FileRef;
}

export interface Playback {
  playing: boolean;
  startedAt: string | null;
  offset: number;
}

export type DoneMark = 'right' | 'nobody' | 'wager';

export interface Buzz {
  teamId: string;
  participantId: string | null;
  byHost: boolean;
}

export interface TeamView {
  id: string;
  name: string;
  score: number;
  canBuzz: boolean;
}

export interface QuestionView {
  ref: SquareRef;
  category: string;
  value: number;
  text: string;
  media: Media | null;
  stage: 'shown' | 'open' | 'closed' | 'rerule';
  buzzes: Buzz[];
  answering: string | null;
  wrong: string[];
  rulings: { teamId: string | null; kind: 'right' | 'wrong' | 'nobody'; delta: number }[];
  answer: string | null;
  answerImage: FileRef | null;
  playback: Playback | null;
}

export interface WagerView {
  ref: SquareRef;
  category: string;
  stage: 'category' | 'team' | 'stake' | 'question' | 'result';
  teamId: string | null;
  stake: number | null;
  range: { min: number; max: number } | null;
  text: string | null;
  media: Media | null;
  answer: string | null;
  answerImage: FileRef | null;
  ruling: { kind: 'right' | 'wrong'; delta: number } | null;
  playback: Playback | null;
}

export interface FinalEntry {
  wager: number | null;
  wagerLocked: boolean;
  answer: string;
  answerLocked: boolean;
  lastEditedBy: string | null;
}

export interface FinalView {
  stage: 'settings' | 'wagers' | 'answers' | 'reveal' | 'done';
  category: string;
  text: string | null;
  media: Media | null;
  answer: string | null;
  answerImage: FileRef | null;
  guaranteedStake: number;
  wagersOn: EntryMode;
  answersOn: EntryMode;
  teams: Record<
    string,
    { wagerEntered: boolean; wagerLocked: boolean; answerEntered: boolean; answerLocked: boolean }
  >;
  deadline: string | null;
  order: string[];
  index: number;
  step: 'answer' | 'ruling' | 'result';
  revealed: Record<
    string,
    {
      answer: string | null;
      ruling: 'right' | 'wrong' | null;
      wager: number | null;
      delta: number | null;
    }
  >;
  playback: Playback | null;
  entries?: Record<string, FinalEntry>;
}

export interface Recap {
  winners: string[];
  fastest: { participantId: string; count: number } | null;
  mostSteals: { teamIds: string[]; count: number } | null;
  biggestStake: { teamId: string; stake: number } | null;
}

export interface HostSquare {
  itemId: string;
  question: string;
  answer: string;
  media: Media | null;
  answerImage: FileRef | null;
  wager: boolean;
}

export interface QuizView {
  role: 'host' | 'player' | 'viewer';
  phase: Phase;
  round: number;
  roundCount: number;
  finalOn: boolean;
  muted: boolean;
  teams: TeamView[];
  picking: string | null;
  board: { categories: string[]; values: number[]; done: (DoneMark | null)[][] } | null;
  checkBuzzed: string[];
  question: QuestionView | null;
  wager: WagerView | null;
  final: FinalView | null;
  lastAdjustment: { teamId: string; delta: number; count: number } | null;
  recap: Recap | null;
  myTeamId?: string | null;
  host?: {
    boards: { categories: string[]; squares: HostSquare[][] }[];
    preview: (HostSquare & { ref: SquareRef; category: string; value: number }) | null;
    final: { category: string; question: string; answer: string } | null;
    noPhone: string[];
    canUndo: boolean;
  };
}

/** The legacy live value, sent only when the public view is too large for a message. */
export interface QuizLive {
  phase: Phase;
  scores: Record<string, number>;
  picking: string | null;
  question: {
    ref: SquareRef;
    stage: QuestionView['stage'];
    buzzes: Buzz[];
    answering: string | null;
    wrong: string[];
    playback: Playback | null;
  } | null;
}
