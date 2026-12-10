// What each role sees (contracts/actions.md, "Projections"). The viewer view is public: it
// is the same for every onlooker and goes to every device in the live message, so it holds
// no answer before its question closes, no preview, no wager square position, and no final
// wager or typed answer before that team's reveal. A player's view adds only their team and
// their team's final entry; the host's adds everything.
import type { Actor, Roster } from '../types.ts';
import { answeringTeam, valueOf, wrongTeams } from './question.ts';
import { recapOf } from './results.ts';
import { isWagerSquare, squareAt, squareValue } from './setup.ts';
import { type Ctx, squareKey, teamIds, teamsThatCanBuzz } from './state.ts';
import { stakeRange } from './wager.ts';
import type {
  FinalRevealView,
  FinalState,
  FinalView,
  HostBoardSquare,
  QuestionView,
  QuizState,
  QuizView,
  Square,
  WagerView,
} from './types.ts';

function hostSquare(square: Square, wager: boolean): HostBoardSquare {
  return {
    itemId: square.itemId,
    question: square.question,
    answer: square.answer,
    media: square.media ?? null,
    answerImage: square.answerImage ?? null,
    wager,
  };
}

function boardOf(state: QuizState, ctx: Ctx): QuizView['board'] {
  if (!['board', 'question', 'wager', 'roundChange'].includes(state.phase)) return null;
  const round = ctx.setup.rounds[state.round];
  if (!round) return null;
  return {
    categories: round.categories.map((category) => category.name),
    values: [1, 2, 3, 4, 5].map((level) => squareValue(state.round, level)),
    done: round.categories.map((_, category) =>
      [1, 2, 3, 4, 5].map(
        (level) => state.done[squareKey({ round: state.round, category, level })] ?? null,
      ),
    ),
  };
}

function questionOf(state: QuizState, ctx: Ctx, host: boolean): QuestionView | null {
  const question = state.question;
  if (state.phase !== 'question' || !question) return null;
  const square = squareAt(ctx.setup, question.ref) as Square;
  const closed = question.stage === 'closed' || question.stage === 'rerule';
  const reveal = host || closed;
  return {
    ref: question.ref,
    category: ctx.setup.rounds[question.ref.round].categories[question.ref.category].name,
    value: valueOf(question.ref),
    text: square.question,
    media: square.media ?? null,
    stage: question.stage,
    buzzes: question.buzzes,
    answering: answeringTeam(question),
    wrong: wrongTeams(question),
    rulings: question.rulings.map(({ teamId, kind, delta }) => ({ teamId, kind, delta })),
    answer: reveal ? square.answer : null,
    answerImage: reveal ? (square.answerImage ?? null) : null,
    playback: question.media,
  };
}

function wagerOf(state: QuizState, ctx: Ctx, host: boolean): WagerView | null {
  const wager = state.wager;
  if (state.phase !== 'wager' || !wager) return null;
  const square = squareAt(ctx.setup, wager.ref) as Square;
  const shown = host || wager.stage === 'question' || wager.stage === 'result';
  const answered = host || wager.stage === 'result';
  return {
    ref: wager.ref,
    category: ctx.setup.rounds[wager.ref.round].categories[wager.ref.category].name,
    stage: wager.stage,
    teamId: wager.teamId,
    stake: wager.stake,
    range: wager.teamId ? stakeRange(state, wager.teamId, wager.ref.round) : null,
    text: shown ? square.question : null,
    media: shown ? (square.media ?? null) : null,
    answer: answered ? square.answer : null,
    answerImage: answered ? (square.answerImage ?? null) : null,
    ruling: wager.ruling ? { kind: wager.ruling.kind, delta: wager.ruling.delta } : null,
    playback: shown ? wager.media : null,
  };
}

/** What the room has seen of each team's reveal so far. */
function revealed(final: FinalState): Record<string, FinalRevealView> {
  const shown: Record<string, FinalRevealView> = {};
  if (final.stage !== 'reveal' && final.stage !== 'done') return shown;
  const upTo = final.stage === 'done' ? final.order.length - 1 : final.index;
  for (let index = 0; index <= upTo && index < final.order.length; index += 1) {
    const teamId = final.order[index];
    const entry = final.entries[teamId];
    const step = index < final.index || final.stage === 'done' ? 'result' : final.step;
    const ruling = final.rulings[teamId];
    shown[teamId] = {
      answer: final.answersOn === 'phones' ? entry?.answer || null : null,
      ruling: step !== 'answer' && ruling ? ruling.kind : null,
      wager: step === 'result' ? (entry?.wager ?? 0) : null,
      delta: step === 'result' && ruling ? ruling.delta : null,
    };
  }
  return shown;
}

function finalOf(state: QuizState, ctx: Ctx, host: boolean): FinalView | null {
  const final = state.final;
  if (!final || (state.phase !== 'final' && state.phase !== 'done')) return null;
  const square = ctx.setup.final.square as Square;
  const categoryShown = host || final.stage !== 'settings';
  const questionShown = host || ['answers', 'reveal', 'done'].includes(final.stage);
  const answerShown =
    host ||
    final.stage === 'done' ||
    (final.stage === 'reveal' && (final.index > 0 || final.step !== 'answer'));
  return {
    stage: final.stage,
    category: categoryShown ? square.category : '',
    text: questionShown ? square.question : null,
    media: questionShown ? (square.media ?? null) : null,
    answer: answerShown ? square.answer : null,
    answerImage: answerShown ? (square.answerImage ?? null) : null,
    guaranteedStake: final.guaranteedStake,
    wagersOn: final.wagersOn,
    answersOn: final.answersOn,
    teams: Object.fromEntries(
      Object.entries(final.entries).map(([id, entry]) => [
        id,
        {
          wagerEntered: entry.wager !== null,
          wagerLocked: entry.wagerLocked,
          answerEntered: entry.answer !== '',
          answerLocked: entry.answerLocked,
        },
      ]),
    ),
    deadline: final.deadline,
    order: final.order,
    index: final.index,
    step: final.step,
    revealed: revealed(final),
    playback: questionShown ? final.media : null,
  };
}

function publicView(state: QuizState, roster: Roster, ctx: Ctx, host: boolean): QuizView {
  const canBuzz = teamsThatCanBuzz(roster);
  const names = new Map(roster.teams.map((team) => [team.id, team.name]));
  const last = state.adjustments[state.adjustments.length - 1];
  return {
    role: 'viewer',
    phase: state.phase,
    round: state.round,
    roundCount: ctx.setup.rounds.length,
    finalOn: Boolean(ctx.setup.final.on && ctx.setup.final.square),
    muted: state.muted,
    teams: teamIds(state, roster).map((id) => ({
      id,
      name: names.get(id) ?? 'A team',
      score: state.scores[id] ?? 0,
      canBuzz: canBuzz.has(id),
    })),
    picking: state.picking,
    board: boardOf(state, ctx),
    checkBuzzed: state.checkBuzzed,
    question: questionOf(state, ctx, host),
    wager: wagerOf(state, ctx, host),
    final: finalOf(state, ctx, host),
    lastAdjustment: last ? { ...last, count: state.adjustments.length } : null,
    recap: state.phase === 'done' ? recapOf(state, roster) : null,
  };
}

function canUndo(state: QuizState): boolean {
  if (state.phase === 'question') return (state.question?.rulings.length ?? 0) > 0;
  if (state.phase === 'wager') return state.wager?.stage === 'result';
  if (state.phase === 'final')
    return state.final?.stage === 'reveal' && state.final.step !== 'answer';
  return Boolean(state.lastQuestion && state.lastQuestion.rulings.length > 0);
}

export function quizView(state: QuizState, viewer: Actor, roster: Roster, ctx: Ctx): QuizView {
  if (viewer.role === 'host' || viewer.role === 'system') {
    const view = publicView(state, roster, ctx, true);
    const preview = state.preview ? squareAt(ctx.setup, state.preview) : null;
    const finalSquare = ctx.setup.final.on ? ctx.setup.final.square : null;
    return {
      ...view,
      role: 'host',
      final: view.final ? { ...view.final, entries: state.final?.entries ?? {} } : null,
      host: {
        boards: ctx.setup.rounds.map((round, roundIndex) => ({
          categories: round.categories.map((category) => category.name),
          squares: round.categories.map((category, categoryIndex) =>
            category.squares.map((square, index) =>
              hostSquare(
                square as Square,
                isWagerSquare(ctx.setup, {
                  round: roundIndex,
                  category: categoryIndex,
                  level: index + 1,
                }),
              ),
            ),
          ),
        })),
        preview:
          state.preview && preview
            ? {
                ...hostSquare(preview, isWagerSquare(ctx.setup, state.preview)),
                ref: state.preview,
                category:
                  ctx.setup.rounds[state.preview.round].categories[state.preview.category].name,
                value: valueOf(state.preview),
              }
            : null,
        final: finalSquare
          ? {
              category: finalSquare.category,
              question: finalSquare.question,
              answer: finalSquare.answer,
            }
          : null,
        noPhone: teamIds(state, roster).filter((id) => !teamsThatCanBuzz(roster).has(id)),
        canUndo: canUndo(state),
      },
    };
  }
  const view = publicView(state, roster, ctx, false);
  const player =
    viewer.role === 'player'
      ? roster.players.find((entry) => entry.participantId === viewer.participantId && !entry.left)
      : undefined;
  if (!player) return view;
  const teamId = player.teamId;
  const entry = teamId && state.final ? state.final.entries[teamId] : undefined;
  return {
    ...view,
    role: 'player',
    myTeamId: teamId,
    final:
      view.final && entry && teamId ? { ...view.final, entries: { [teamId]: entry } } : view.final,
  };
}

/**
 * The legacy live value, sent only when the public view is too large for the live message:
 * phase, scores, buzz order and stages, never text, answers, wagers, or files.
 */
export function quizBroadcast(state: QuizState) {
  const question = state.question;
  return {
    phase: state.phase,
    round: state.round,
    scores: state.scores,
    picking: state.picking,
    question: question
      ? {
          ref: question.ref,
          stage: question.stage,
          buzzes: question.buzzes,
          answering: answeringTeam(question),
          wrong: wrongTeams(question),
          playback: question.media,
        }
      : null,
    final: state.final
      ? {
          stage: state.final.stage,
          deadline: state.final.deadline,
          teams: Object.fromEntries(
            Object.entries(state.final.entries).map(([id, entry]) => [
              id,
              {
                entered: entry.wager !== null || entry.answer !== '',
                locked: entry.wagerLocked || entry.answerLocked,
              },
            ]),
          ),
        }
      : null,
  };
}
