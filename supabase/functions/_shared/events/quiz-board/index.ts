// Quiz Board: an original category-and-value quiz. The host reads questions aloud from a
// board of categories, teams buzz on their phones in server arrival order, and the host
// rules. Rounds double the values; hidden wager squares and a final question let teams
// stake their points. See specs/004-quiz-board-event/.
import type { Attention, EventPlugin } from '../types.ts';
import {
  describeItem,
  exportItem,
  fields,
  fieldValues,
  importColumns,
  validateItem,
} from './library.ts';
import { reduce } from './reduce.ts';
import { quizResults } from './results.ts';
import {
  defaultConfig,
  initialSetup,
  setupIncomplete,
  validateConfig,
  validateSetup,
} from './setup.ts';
import { addTeamOf, initState, presentTeams } from './state.ts';
import { settleAfterLeaving } from './question.ts';
import type { QuizConfig, QuizItem, QuizSetup, QuizState, QuizView } from './types.ts';
import { quizBroadcast, quizView } from './view.ts';

function attention(
  state: QuizState,
  roster: Parameters<NonNullable<EventPlugin['attention']>>[1],
): Attention | null {
  const final = state.final;
  if (state.phase !== 'final' || !final) return null;
  const what =
    final.stage === 'wagers' && final.wagersOn === 'phones'
      ? 'wager'
      : final.stage === 'answers' && final.answersOn === 'phones'
        ? 'answer'
        : null;
  if (!what) return null;
  const present = presentTeams(roster);
  const waiting = Object.entries(final.entries)
    .filter(
      ([id, entry]) =>
        present.has(id) && !(what === 'wager' ? entry.wagerLocked : entry.answerLocked),
    )
    .map(([id]) => id);
  if (waiting.length === 0) return null;
  return {
    message:
      what === 'wager'
        ? 'Set and lock in your team’s wager'
        : 'Type and lock in your team’s answer',
    participantIds: roster.players
      .filter((player) => !player.left && player.teamId && waiting.includes(player.teamId))
      .map((player) => player.participantId),
    teamIds: waiting,
    ...(final.deadline ? { deadline: new Date(final.deadline) } : {}),
  };
}

export const quizBoard: EventPlugin<QuizConfig, QuizSetup, QuizState, QuizView, QuizItem> = {
  key: 'quiz-board',
  name: 'Quiz Board',
  description: 'Teams buzz in on their phones to answer questions from a board of categories.',
  kind: 'team',
  minPlayers: 2,
  maxPlayers: 200,
  minTeams: 2,
  maxTeams: 8,
  ties: 'tiebreaker',
  hostCanPlay: false,
  needsPhones: false,
  defaultAllowLateJoin: true,
  defaultConfig: defaultConfig(),

  validateConfig,

  setup: {
    initial: () => initialSetup(),
    validate: validateSetup,
    incomplete: setupIncomplete,
  },

  library: {
    validateItem: (input, ctx) => validateItem(input, ctx),
    importColumns,
    exportItem,
    fields,
    fieldValues,
    describeItem,
  },

  init: (roster) => initState(roster),
  addPlayer: (state, player) => addTeamOf(state, player.teamId),
  removePlayer: (state, _participantId, roster) => settleAfterLeaving(state, roster),
  returnPlayer: (state, participantId, roster) =>
    addTeamOf(
      state,
      roster.players.find((player) => player.participantId === participantId)?.teamId ?? null,
    ),
  reduce: (state, action, actor, roster, ctx) => reduce(state, action, actor, roster, ctx),

  finishWarning(state) {
    if (state.phase === 'done') return null;
    if (state.phase === 'final')
      return 'The final question is not finished; wagers not yet revealed will not count.';
    return 'Squares, rounds, or the final question are still to play; scores stand as they are.';
  },

  wakeAt(state) {
    const deadline = state.phase === 'final' ? state.final?.deadline : null;
    return deadline ? new Date(deadline) : null;
  },

  attention,
  view: quizView,
  broadcast: quizBroadcast,
  usedItemIds: (state) => state.usedItemIds,
  results: (state, roster, ctx, tieBreaks) => quizResults(state, roster, ctx.config, tieBreaks),
};
