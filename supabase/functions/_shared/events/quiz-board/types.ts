// Quiz Board: the JSON shapes it stores through the platform and the views it sends. See
// specs/004-quiz-board-event/data-model.md. Files are referred to with the platform's
// `{ "$file": id }` marker, so the platform signs them only for views that name them.

export type FileMarker = { $file: string };
export type Level = 1 | 2 | 3 | 4 | 5 | 'final';
export type MediaKind = 'image' | 'audio' | 'video';

export interface QuizMedia {
  kind: MediaKind;
  file: FileMarker;
}

/** A library item: one question. */
export interface QuizItem {
  category: string;
  level: Level;
  question: string;
  answer: string;
  media?: QuizMedia;
  answerImage?: FileMarker;
}

export interface QuizConfig {
  /** Tournament points for first, second, and third place. */
  placePoints: [number, number, number];
}

/** A question copied from the library onto a board, so play does not depend on the library. */
export interface Square {
  itemId: string;
  category: string;
  question: string;
  answer: string;
  media?: QuizMedia;
  answerImage?: FileMarker;
}

export interface RoundSetup {
  /** 3 to 6 categories; each has one square per level, 1 to 5 (null: not drawn). */
  categories: { name: string; squares: (Square | null)[] }[];
  wagerCount: 0 | 1 | 2;
  /** [categoryIndex, level]; filled at Start when short. */
  wagerSquares: [number, number][];
}

export type EntryMode = 'phones' | 'inPerson';

export interface FinalSetup {
  on: boolean;
  square: Square | null;
  /** Null: the highest value on the last round's board. */
  guaranteedStake: number | null;
  wagersOn: EntryMode;
  answersOn: EntryMode;
}

export interface QuizSetup {
  rounds: RoundSetup[];
  final: FinalSetup;
}

export interface SquareRef {
  round: number;
  category: number;
  level: number;
}

export type DoneMark = 'right' | 'nobody' | 'wager';

export interface Buzz {
  teamId: string;
  participantId: string | null;
  byHost: boolean;
}

export interface Ruling {
  teamId: string | null;
  kind: 'right' | 'wrong' | 'nobody';
  /** The score change actually applied, after the zero floor. */
  delta: number;
  /** The picking team before this ruling, restored by undo. */
  pickingBefore?: string | null;
  /** A right answer after another team was wrong: counted as a steal. */
  steal?: boolean;
}

export interface Playback {
  playing: boolean;
  startedAt: string | null;
  /** Seconds into the clip when `startedAt` was set (or where it was paused). */
  offset: number;
}

export interface QuestionState {
  ref: SquareRef;
  /** rerule: a closing ruling was undone; buzzers stay closed. */
  stage: 'shown' | 'open' | 'closed' | 'rerule';
  buzzes: Buzz[];
  rulings: Ruling[];
  media: Playback | null;
}

export interface WagerState {
  ref: SquareRef;
  stage: 'category' | 'team' | 'stake' | 'question' | 'result';
  teamId: string | null;
  stake: number | null;
  ruling: {
    kind: 'right' | 'wrong';
    delta: number;
    pickingBefore: string | null;
    biggestBefore?: { teamId: string; stake: number } | null;
  } | null;
  media: Playback | null;
}

export interface FinalEntry {
  wager: number | null;
  wagerLocked: boolean;
  answer: string;
  answerLocked: boolean;
  /** A participant id, or 'host'. */
  lastEditedBy: string | null;
}

export interface FinalState {
  stage: 'settings' | 'wagers' | 'answers' | 'reveal' | 'done';
  guaranteedStake: number;
  wagersOn: EntryMode;
  answersOn: EntryMode;
  entries: Record<string, FinalEntry>;
  /** "Last 20 seconds": when the current phone step closes by itself. */
  deadline: string | null;
  /** Team ids, lowest score first, fixed when the reveal begins. */
  order: string[];
  index: number;
  step: 'answer' | 'ruling' | 'result';
  rulings: Record<
    string,
    {
      kind: 'right' | 'wrong';
      delta: number;
      biggestBefore?: { teamId: string; stake: number } | null;
    }
  >;
  media: Playback | null;
}

export type Phase = 'check' | 'board' | 'question' | 'wager' | 'roundChange' | 'final' | 'done';

export interface QuizState {
  phase: Phase;
  /** 0-based; in `roundChange` the round about to start (equal to the round count before the final). */
  round: number;
  scores: Record<string, number>;
  picking: string | null;
  /** By "round:category:level". */
  done: Record<string, DoneMark>;
  checkBuzzed: string[];
  usedItemIds: string[];
  muted: boolean;
  preview: SquareRef | null;
  question: QuestionState | null;
  /** Kept after Continue so its rulings can be undone until the next square is shown. */
  lastQuestion: QuestionState | null;
  wager: WagerState | null;
  final: FinalState | null;
  adjustments: { teamId: string; delta: number }[];
  stats: {
    /** Times each player buzzed first on a question, by participant id. */
    firstBuzzes: Record<string, number>;
    steals: Record<string, number>;
    biggestStake: { teamId: string; stake: number } | null;
  };
}

// ---------------------------------------------------------------------------------------
// Views. The viewer view is the public one: it goes to every device in the live message.

export interface TeamView {
  id: string;
  name: string;
  score: number;
  /** Has a present player with a phone, so it can buzz. */
  canBuzz: boolean;
}

export interface QuestionView {
  ref: SquareRef;
  category: string;
  value: number;
  text: string;
  media: QuizMedia | null;
  stage: QuestionState['stage'];
  buzzes: Buzz[];
  answering: string | null;
  wrong: string[];
  rulings: { teamId: string | null; kind: Ruling['kind']; delta: number }[];
  /** Shown once the question has closed (always to the host). */
  answer: string | null;
  answerImage: FileMarker | null;
  playback: Playback | null;
}

export interface WagerView {
  ref: SquareRef;
  category: string;
  stage: WagerState['stage'];
  teamId: string | null;
  stake: number | null;
  range: { min: number; max: number } | null;
  text: string | null;
  media: QuizMedia | null;
  answer: string | null;
  answerImage: FileMarker | null;
  ruling: { kind: 'right' | 'wrong'; delta: number } | null;
  playback: Playback | null;
}

export interface FinalTeamView {
  wagerEntered: boolean;
  wagerLocked: boolean;
  answerEntered: boolean;
  answerLocked: boolean;
}

export interface FinalRevealView {
  answer: string | null;
  ruling: 'right' | 'wrong' | null;
  wager: number | null;
  delta: number | null;
}

export interface FinalView {
  stage: FinalState['stage'];
  category: string;
  text: string | null;
  media: QuizMedia | null;
  answer: string | null;
  answerImage: FileMarker | null;
  guaranteedStake: number;
  wagersOn: EntryMode;
  answersOn: EntryMode;
  teams: Record<string, FinalTeamView>;
  deadline: string | null;
  order: string[];
  index: number;
  step: FinalState['step'];
  revealed: Record<string, FinalRevealView>;
  playback: Playback | null;
  /** The viewer's own team's entry (players), or every team's (host). */
  entries?: Record<string, FinalEntry>;
}

export interface Recap {
  winners: string[];
  fastest: { participantId: string; count: number } | null;
  mostSteals: { teamIds: string[]; count: number } | null;
  biggestStake: { teamId: string; stake: number } | null;
}

export interface HostBoardSquare {
  itemId: string;
  question: string;
  answer: string;
  media: QuizMedia | null;
  answerImage: FileMarker | null;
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
  /** The current round's board (in roundChange: the next round's). Null before the final. */
  board: { categories: string[]; values: number[]; done: (DoneMark | null)[][] } | null;
  checkBuzzed: string[];
  question: QuestionView | null;
  wager: WagerView | null;
  final: FinalView | null;
  lastAdjustment: { teamId: string; delta: number; count: number } | null;
  recap: Recap | null;
  /** Players only: their team. */
  myTeamId?: string | null;
  /** Host only. */
  host?: {
    boards: { categories: string[]; squares: HostBoardSquare[][] }[];
    preview: (HostBoardSquare & { ref: SquareRef; category: string; value: number }) | null;
    final: { category: string; question: string; answer: string } | null;
    noPhone: string[];
    canUndo: boolean;
  };
}
