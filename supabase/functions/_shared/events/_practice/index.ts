// The practice event: a test fixture that exercises the whole plugin contract. It is
// registered only under the test flag and never offered on a real night.
//
// A short round of questions. Each player answers privately on their phone before the
// question's deadline; the host sees every answer, players see their own, and everyone
// else sees only who has answered. A question closes when its deadline passes, when every
// player who can answer has answered, or when the host closes it. One point per correct
// answer; a player could have earned at most one point per question asked while they were
// in the event. In the team form a team scores a question if any member answered it
// correctly, and every member receives the team's score. In the individual form players
// without a phone cannot answer, so they are left out of the results and get no score
// entry. A player who went
// away and comes back answers again from the current question. Finishing warns when some
// players with a phone have not answered anything.
//
// With `breakTies` on, players (or teams) level on the top score are reported as a tie for
// a tie-breaker; the tie-breaker's first place gets one extra point, out of one more
// possible point for everyone who was level. A library question may carry a picture,
// `{ "$file": id }`, shown with that question only.

/** Players with a phone who have not answered any question so far. */
function silentPlayers(state: PracticeState, roster: Roster): string[] {
  return roster.players
    .filter(
      (player) =>
        player.hasDevice &&
        !player.left &&
        !state.answers.some((answers) => player.participantId in answers),
    )
    .map((player) => player.displayName);
}
import {
  type Actor,
  type Attention,
  EventError,
  type EventPlugin,
  type EventResults,
  type Roster,
  type TieBreak,
} from '../types.ts';

export interface PracticeQuestion {
  prompt: string;
  answer: string;
  /** A picture shown with the question. */
  image?: { $file: string };
}

export interface PracticeConfig {
  questions: PracticeQuestion[];
  secondsPerQuestion: number;
  /** Questions also come from the library in setup, and at least one must be picked. */
  fromLibrary?: boolean;
  /** Players level on the top score go to a tie-breaker. */
  breakTies?: boolean;
}

/** Questions picked from the library, copied so play does not depend on the library. */
export interface PracticeSetup {
  itemIds: string[];
  questions: PracticeQuestion[];
  /** Copied from the options when setup began: whether a pick is required to start. */
  fromLibrary: boolean;
}

export interface PracticeState {
  index: number;
  deadline: string;
  closed: boolean;
  done: boolean;
  /** Answers per question, by participant id. */
  answers: Record<string, string>[];
  /** The first question each player could answer. */
  joinedAt: Record<string, number>;
  /** Library items asked after the options' own questions, in order. */
  itemIds?: string[];
  /** How many of the options' own questions come first. */
  ownQuestions?: number;
}

export interface PracticeView {
  role: 'host' | 'player' | 'viewer';
  index: number;
  total: number;
  prompt: string;
  image: { $file: string } | null;
  deadline: string;
  closed: boolean;
  done: boolean;
  answeredIds: string[];
  correct: string | null;
  answers?: Record<string, string>;
  myAnswer?: string | null;
  points?: Record<string, number>;
}

const DEFAULT_CONFIG: PracticeConfig = {
  questions: [
    { prompt: 'What is 2 + 2?', answer: '4' },
    { prompt: 'What colour is the sky on a clear day?', answer: 'blue' },
    { prompt: 'How many legs does a spider have?', answer: '8' },
  ],
  secondsPerQuestion: 30,
};

function invalidConfig(message: string): never {
  throw new EventError('VALIDATION_ERROR', message);
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') invalidConfig(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) {
    invalidConfig(`${label} must be 1 to ${max} characters.`);
  }
  return trimmed;
}

export function validatePracticeConfig(input: unknown): PracticeConfig {
  if (input === undefined || input === null) return structuredClone(DEFAULT_CONFIG);
  if (typeof input !== 'object' || Array.isArray(input))
    invalidConfig('Options must be an object.');
  const raw = input as Record<string, unknown>;
  if (raw.fromLibrary !== undefined && typeof raw.fromLibrary !== 'boolean') {
    invalidConfig('Taking questions from the library is on or off.');
  }
  const fromLibrary = raw.fromLibrary === true;
  if (raw.breakTies !== undefined && typeof raw.breakTies !== 'boolean') {
    invalidConfig('Breaking ties is on or off.');
  }
  const breakTies = raw.breakTies === true;
  const questionsInput = raw.questions ?? (fromLibrary ? [] : DEFAULT_CONFIG.questions);
  const fewest = fromLibrary ? 0 : 1;
  if (
    !Array.isArray(questionsInput) ||
    questionsInput.length < fewest ||
    questionsInput.length > 20
  ) {
    invalidConfig(`Add between ${fewest} and 20 questions.`);
  }
  const questions = questionsInput.map((question, index) => {
    if (!question || typeof question !== 'object') invalidConfig(`Question ${index + 1} is empty.`);
    const { prompt, answer } = question as Record<string, unknown>;
    return {
      prompt: text(prompt, `Question ${index + 1}`, 200),
      answer: text(answer, `The answer to question ${index + 1}`, 60),
    };
  });
  const seconds = raw.secondsPerQuestion ?? DEFAULT_CONFIG.secondsPerQuestion;
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > 600) {
    invalidConfig('Seconds per question must be a whole number from 1 to 600.');
  }
  return {
    questions,
    secondsPerQuestion: seconds,
    ...(fromLibrary ? { fromLibrary } : {}),
    ...(breakTies ? { breakTies } : {}),
  };
}

const MAX_LIBRARY_QUESTIONS = 20;

/** The round as played: the options' own questions, then those picked from the library. */
function round(ctx: { config: PracticeConfig; setup: PracticeSetup | null }): PracticeConfig {
  const picked = ctx.setup?.questions ?? [];
  return picked.length === 0
    ? ctx.config
    : { ...ctx.config, questions: [...ctx.config.questions, ...picked] };
}

/** Library items the round has reached: asked, or on screen when it was cancelled. */
function itemsReached(state: PracticeState, reached: number): string[] {
  return (state.itemIds ?? []).slice(0, Math.max(0, reached - (state.ownQuestions ?? 0)));
}

function readQuestion(input: unknown): PracticeQuestion {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new EventError('VALIDATION_ERROR', 'A question needs a prompt and an answer.');
  }
  const { prompt, answer, image } = input as Record<string, unknown>;
  const clean = (value: unknown, label: string, max: number) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
      throw new EventError('VALIDATION_ERROR', `${label} must be 1 to ${max} characters.`);
    }
    return value.trim();
  };
  const question: PracticeQuestion = {
    prompt: clean(prompt, 'The question', 200),
    answer: clean(answer, 'The answer', 60),
  };
  if (image !== undefined && image !== null && image !== '') {
    const fileId = (image as { $file?: unknown }).$file;
    if (typeof fileId !== 'string' || !/^[0-9a-f-]{36}$/i.test(fileId)) {
      throw new EventError('VALIDATION_ERROR', 'The picture could not be read.');
    }
    question.image = { $file: fileId };
  }
  return question;
}

export function normaliseAnswer(answer: string): string {
  return answer.trim().replace(/\s+/g, ' ').toLowerCase();
}

function deadlineFrom(now: Date, config: PracticeConfig): string {
  return new Date(now.getTime() + config.secondsPerQuestion * 1000).toISOString();
}

/** Players who can answer the current question: present, with a phone, and joined by now. */
function answerers(state: PracticeState, roster: Roster): string[] {
  return roster.players
    .filter(
      (player) =>
        !player.left &&
        player.hasDevice &&
        (state.joinedAt[player.participantId] ?? Infinity) <= state.index,
    )
    .map((player) => player.participantId);
}

function everyoneAnswered(state: PracticeState, roster: Roster): boolean {
  const current = state.answers[state.index] ?? {};
  return answerers(state, roster).every((id) => id in current);
}

function isOpen(state: PracticeState): boolean {
  return !state.closed && !state.done;
}

function questionsAsked(state: PracticeState): number {
  return state.closed || state.done ? state.index + 1 : state.index;
}

function isCorrect(config: PracticeConfig, index: number, answer: string | undefined): boolean {
  return (
    answer !== undefined &&
    normaliseAnswer(answer) === normaliseAnswer(config.questions[index].answer)
  );
}

/** Points per participant over the questions that have closed. */
function individualPoints(state: PracticeState, config: PracticeConfig): Record<string, number> {
  const points: Record<string, number> = {};
  for (let index = 0; index < questionsAsked(state); index += 1) {
    for (const [id, answer] of Object.entries(state.answers[index] ?? {})) {
      points[id] = (points[id] ?? 0) + (isCorrect(config, index, answer) ? 1 : 0);
    }
  }
  return points;
}

function teamPoints(
  state: PracticeState,
  config: PracticeConfig,
  roster: Roster,
): Record<string, number> {
  const scores: Record<string, number> = Object.fromEntries(
    roster.teams.map((team) => [team.id, 0]),
  );
  for (let index = 0; index < questionsAsked(state); index += 1) {
    const answers = state.answers[index] ?? {};
    for (const team of roster.teams) {
      const scored = roster.players.some(
        (player) =>
          player.teamId === team.id && isCorrect(config, index, answers[player.participantId]),
      );
      if (scored) scores[team.id] += 1;
    }
  }
  return scores;
}

function answeringParticipant(actor: Actor, roster: Roster): string {
  const id =
    actor.role === 'player'
      ? actor.participantId
      : actor.role === 'host'
        ? actor.participantId
        : null;
  const player = id ? roster.players.find((entry) => entry.participantId === id) : undefined;
  if (!player || player.left)
    throw new EventError('ACTION_NOT_ALLOWED', 'Only players can answer.');
  return player.participantId;
}

/**
 * With `breakTies` on, entrants level on a top score above zero are a tie to break. Once
 * broken, the tie-breaker's first place (unless everyone stayed level) wins a point.
 */
function topTie(
  config: PracticeConfig,
  scores: Record<string, number>,
  tieBreaks: TieBreak[] | undefined,
): {
  unresolved: { place: number; ids: string[] } | null;
  level: string[];
  winners: string[];
  order: string[][] | null;
} {
  const none = { unresolved: null, level: [], winners: [], order: null };
  if (!config.breakTies) return none;
  const top = Math.max(0, ...Object.values(scores));
  const level = Object.keys(scores).filter((id) => scores[id] === top);
  if (top <= 0 || level.length < 2) return none;
  const settled = tieBreaks?.find(
    (entry) => entry.ids.length === level.length && level.every((id) => entry.ids.includes(id)),
  );
  if (!settled) return { ...none, unresolved: { place: 1, ids: level } };
  return {
    unresolved: null,
    level,
    winners: settled.order.length > 1 ? settled.order[0] : [],
    order: settled.order,
  };
}

function makePractice(
  kind: 'individual' | 'team',
): EventPlugin<
  PracticeConfig,
  PracticeSetup | null,
  PracticeState,
  PracticeView,
  PracticeQuestion
> {
  return {
    key: kind === 'team' ? 'practice-team' : 'practice',
    name: kind === 'team' ? 'Practice round (teams)' : 'Practice round',
    description: 'A short test round of questions answered on phones.',
    kind,
    minPlayers: 2,
    maxPlayers: 64,
    minTeams: kind === 'team' ? 2 : 0,
    maxTeams: kind === 'team' ? 8 : 0,
    hostCanPlay: kind === 'individual',
    needsPhones: true,
    defaultAllowLateJoin: true,
    defaultConfig: DEFAULT_CONFIG,
    ties: 'tiebreaker',

    validateConfig: validatePracticeConfig,

    setup: {
      initial(config) {
        return { itemIds: [], questions: [], fromLibrary: config.fromLibrary === true };
      },
      async validate(input, ctx) {
        const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
        const ids = Array.isArray(raw.itemIds) ? raw.itemIds : [];
        if (
          ids.length > MAX_LIBRARY_QUESTIONS ||
          !ids.every((id) => typeof id === 'string') ||
          new Set(ids).size !== ids.length
        ) {
          throw new EventError(
            'VALIDATION_ERROR',
            `Pick up to ${MAX_LIBRARY_QUESTIONS} different questions.`,
          );
        }
        const saved = Array.isArray(raw.questions) ? (raw.questions as PracticeQuestion[]) : [];
        const entries = new Map(
          (await ctx.library.get(ids as string[])).map((entry) => [entry.id, entry]),
        );
        const changes: string[] = [];
        const itemIds: string[] = [];
        const questions: PracticeQuestion[] = [];
        (ids as string[]).forEach((id, index) => {
          const entry = entries.get(id);
          if (!entry || entry.archived) {
            changes.push(`A question no longer in the library was dropped.`);
            return;
          }
          const question = readQuestion(entry.item);
          const before = saved[index];
          if (
            before &&
            (before.prompt !== question.prompt ||
              before.answer !== question.answer ||
              before.image?.$file !== question.image?.$file)
          ) {
            changes.push(`“${question.prompt}” was updated from the library.`);
          }
          itemIds.push(id);
          questions.push(question);
        });
        return { setup: { itemIds, questions, fromLibrary: raw.fromLibrary === true }, changes };
      },
      incomplete(setup) {
        if (setup?.fromLibrary && setup.questions.length === 0) {
          return 'Pick at least one question from the library.';
        }
        return null;
      },
    },

    library: {
      validateItem(input, { existing, previous }) {
        const question = readQuestion(input);
        const duplicate = existing.some(
          (entry) =>
            entry.id !== previous?.id &&
            readQuestion(entry.item).prompt.toLowerCase() === question.prompt.toLowerCase(),
        );
        if (duplicate)
          throw new EventError('ITEM_REFUSED', 'That question is already in the library.', {
            present: true,
          });
        if (previous?.used && readQuestion(previous.item).answer !== question.answer) {
          throw new EventError(
            'ITEM_REFUSED',
            'This question has been used, so its answer cannot change.',
          );
        }
        return question;
      },
      importColumns: ['prompt', 'answer'],
      exportItem: (item) => ({ prompt: item.prompt, answer: item.answer }),
      describeItem: (item) => item.prompt,
    },

    usedItemIds(state) {
      return itemsReached(state, state.index + 1);
    },

    init(roster, ctx) {
      if (round(ctx).questions.length === 0) {
        throw new EventError('SETUP_INCOMPLETE', 'Pick at least one question from the library.');
      }
      return {
        itemIds: ctx.setup?.itemIds ?? [],
        ownQuestions: ctx.config.questions.length,
        index: 0,
        deadline: deadlineFrom(ctx.now, ctx.config),
        closed: false,
        done: false,
        answers: [{}],
        joinedAt: Object.fromEntries(roster.players.map((player) => [player.participantId, 0])),
      };
    },

    addPlayer(state, player) {
      if (player.participantId in state.joinedAt) return state;
      return { ...state, joinedAt: { ...state.joinedAt, [player.participantId]: state.index } };
    },

    removePlayer(state, _participantId, roster) {
      if (isOpen(state) && everyoneAnswered(state, roster)) return { ...state, closed: true };
      return state;
    },

    returnPlayer(state) {
      // Their earlier answers stand; they can answer again from the current question.
      return state;
    },

    finishWarning(state, roster) {
      const silent = silentPlayers(state, roster);
      if (silent.length === 0) return null;
      return `${silent.join(', ')} ${silent.length === 1 ? 'has' : 'have'} not answered any question.`;
    },

    reduce(state, action, actor, roster, ctx) {
      switch (action.type) {
        case '@wake': {
          if (actor.role !== 'system') throw new EventError('ACTION_NOT_ALLOWED', 'Not allowed.');
          if (isOpen(state) && ctx.now.getTime() >= Date.parse(state.deadline)) {
            return { ...state, closed: true };
          }
          return state;
        }
        case 'answer': {
          const participantId = answeringParticipant(actor, roster);
          if (!isOpen(state) || ctx.now.getTime() >= Date.parse(state.deadline)) {
            throw new EventError('INVALID_ACTION', 'This question has closed.');
          }
          if ((state.joinedAt[participantId] ?? Infinity) > state.index) {
            throw new EventError('ACTION_NOT_ALLOWED', 'You joined after this question.');
          }
          const payload = action.payload as { text?: unknown } | null;
          if (
            typeof payload?.text !== 'string' ||
            !payload.text.trim() ||
            payload.text.trim().length > 60
          ) {
            throw new EventError('INVALID_ACTION', 'Answers must be 1 to 60 characters.');
          }
          const answers = [...state.answers];
          answers[state.index] = { ...answers[state.index], [participantId]: payload.text.trim() };
          const next = { ...state, answers };
          return everyoneAnswered(next, roster) ? { ...next, closed: true } : next;
        }
        case 'close': {
          if (actor.role !== 'host')
            throw new EventError('ACTION_NOT_ALLOWED', 'Only the host can close a question.');
          if (state.done) throw new EventError('INVALID_ACTION', 'The round is over.');
          return state.closed ? state : { ...state, closed: true };
        }
        case 'next': {
          if (actor.role !== 'host')
            throw new EventError('ACTION_NOT_ALLOWED', 'Only the host can move on.');
          if (state.done) throw new EventError('INVALID_ACTION', 'The round is over.');
          if (!state.closed) throw new EventError('INVALID_ACTION', 'Close this question first.');
          if (state.index + 1 >= round(ctx).questions.length) return { ...state, done: true };
          return {
            ...state,
            index: state.index + 1,
            closed: false,
            deadline: deadlineFrom(ctx.now, round(ctx)),
            answers: [...state.answers, {}],
          };
        }
        default:
          throw new EventError('INVALID_ACTION', 'Unknown action.');
      }
    },

    wakeAt(state) {
      return isOpen(state) ? new Date(state.deadline) : null;
    },

    attention(state, roster): Attention | null {
      if (!isOpen(state)) return null;
      const answered = state.answers[state.index] ?? {};
      const waiting = answerers(state, roster).filter((id) => !(id in answered));
      if (waiting.length === 0) return null;
      return {
        message: 'Answer on your phone',
        participantIds: waiting,
        deadline: new Date(state.deadline),
      };
    },

    view(state, viewer, roster, ctx) {
      const answers = state.answers[state.index] ?? {};
      const finished = state.closed || state.done;
      const common = {
        index: state.index,
        total: round(ctx).questions.length,
        prompt: round(ctx).questions[state.index].prompt,
        // Only the current question's picture is ever in a view.
        image: round(ctx).questions[state.index].image ?? null,
        deadline: state.deadline,
        closed: state.closed,
        done: state.done,
        answeredIds: Object.keys(answers).sort(),
        correct: finished ? round(ctx).questions[state.index].answer : null,
      };
      if (viewer.role === 'host' || viewer.role === 'system') {
        return {
          ...common,
          role: 'host',
          correct: round(ctx).questions[state.index].answer,
          answers: { ...answers },
          points:
            kind === 'team'
              ? teamPoints(state, round(ctx), roster)
              : individualPoints(state, round(ctx)),
        };
      }
      const playing =
        viewer.role === 'player' &&
        roster.players.some((player) => player.participantId === viewer.participantId);
      if (playing && viewer.participantId) {
        return { ...common, role: 'player', myAnswer: answers[viewer.participantId] ?? null };
      }
      return { ...common, role: 'viewer' };
    },

    broadcast(state) {
      return {
        index: state.index,
        answeredIds: Object.keys(state.answers[state.index] ?? {}).sort(),
        closed: state.closed,
        done: state.done,
      };
    },

    results(state, roster, ctx, tieBreaks): EventResults {
      if (isOpen(state))
        throw new EventError('EVENT_NOT_READY', 'Close the current question first.');
      const asked = questionsAsked(state);
      if (kind === 'team') {
        const teams = teamPoints(state, round(ctx), roster);
        const tie = topTie(ctx.config, teams, tieBreaks);
        if (tie.unresolved) return { players: {}, unresolved: [tie.unresolved] };
        const possible = (teamId: string | null) =>
          asked + (teamId && tie.level.includes(teamId) ? 1 : 0);
        for (const teamId of tie.winners) teams[teamId] += 1;
        return {
          players: Object.fromEntries(
            roster.players.map((player) => [
              player.participantId,
              {
                points: player.teamId ? (teams[player.teamId] ?? 0) : 0,
                possible: possible(player.teamId),
              },
            ]),
          ),
          teams,
          teamLabels: Object.fromEntries(
            Object.entries(teams).map(([teamId, score]) => [
              teamId,
              `${score} of ${possible(teamId)}`,
            ]),
          ),
          recap: { questionsAsked: asked, ...(tie.order ? { tieBreak: tie.order } : {}) },
          usedItemIds: itemsReached(state, asked),
        };
      }
      const points = individualPoints(state, round(ctx));
      // Players without a phone could not take part: no entry for them.
      const withPhones = roster.players.filter((player) => player.hasDevice);
      const scores = Object.fromEntries(
        withPhones.map((player) => [player.participantId, points[player.participantId] ?? 0]),
      );
      const tie = topTie(ctx.config, scores, tieBreaks);
      if (tie.unresolved) return { players: {}, unresolved: [tie.unresolved] };
      return {
        players: Object.fromEntries(
          withPhones.map((player) => {
            const id = player.participantId;
            const level = tie.level.includes(id) ? 1 : 0;
            return [
              id,
              {
                points: scores[id] + (tie.winners.includes(id) ? 1 : 0),
                possible: Math.max(0, asked - (state.joinedAt[id] ?? 0)) + level,
              },
            ];
          }),
        ),
        recap: { questionsAsked: asked, ...(tie.order ? { tieBreak: tie.order } : {}) },
        usedItemIds: itemsReached(state, asked),
      };
    },
  };
}

export const practice = makePractice('individual');
export const practiceTeam = makePractice('team');
