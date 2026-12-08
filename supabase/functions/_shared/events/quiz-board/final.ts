// The final question: settings, wagers, answers, and a team-by-team reveal from the lowest
// score up. Wagers and answers are entered on phones (any member, lock-in for the team) or
// in person (the host enters wagers at the reveal). A "last 20 seconds" countdown closes a
// phone step by itself through the event's wake time.
import type { Roster } from '../types.ts';
import { playbackFor } from './question.ts';
import { readGuaranteedStake, topValue } from './setup.ts';
import { applyDelta, type Ctx, emptyEntry, invalidAction, requireTeam, teamIds } from './state.ts';
import type { FinalEntry, FinalState, QuizState } from './types.ts';

export const COUNTDOWN_SECONDS = 20;
export const MAX_FINAL_ANSWER = 80;

function current(state: QuizState, stages: FinalState['stage'][], message: string): FinalState {
  if (state.phase !== 'final' || !state.final || !stages.includes(state.final.stage))
    invalidAction(message);
  return state.final;
}

/** A team's highest wager: the larger of its score and the guaranteed stake. */
export function wagerMax(state: QuizState, final: FinalState, teamId: string): number {
  return Math.max(state.scores[teamId] ?? 0, final.guaranteedStake);
}

function readWager(state: QuizState, final: FinalState, teamId: string, value: unknown): number {
  const max = wagerMax(state, final, teamId);
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value % 100 !== 0 ||
    value < 0 ||
    value > max
  ) {
    invalidAction(`The wager must be a multiple of 100 from 0 to ${max}.`);
  }
  return value;
}

function readAnswer(value: unknown): string {
  if (typeof value !== 'string') invalidAction('The answer must be text.');
  const answer = value.replace(/\s+/g, ' ').trim();
  if (answer.length > MAX_FINAL_ANSWER)
    invalidAction(`Answers can be at most ${MAX_FINAL_ANSWER} characters.`);
  return answer;
}

export function finalStart(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  const last = ctx.setup.rounds.length - 1;
  const ready =
    (state.phase === 'board' && state.round === last) ||
    (state.phase === 'roundChange' && state.round === ctx.setup.rounds.length);
  if (!ready) invalidAction('The final question comes after the last round.');
  if (!ctx.setup.final.on || !ctx.setup.final.square)
    invalidAction('This game has no final question.');
  const setup = ctx.setup.final;
  return {
    ...state,
    phase: 'final',
    round: ctx.setup.rounds.length - 1,
    preview: null,
    picking: null,
    final: {
      stage: 'settings',
      guaranteedStake: setup.guaranteedStake ?? topValue(ctx.setup.rounds.length - 1),
      wagersOn: setup.wagersOn,
      answersOn: setup.answersOn,
      entries: Object.fromEntries(teamIds(state, roster).map((id) => [id, emptyEntry()])),
      deadline: null,
      order: [],
      index: 0,
      step: 'answer',
      rulings: {},
      media: null,
    },
  };
}

export function finalSettings(state: QuizState, payload: unknown): QuizState {
  const final = current(state, ['settings'], 'The settings are fixed once the category is shown.');
  const raw = (payload ?? {}) as Record<string, unknown>;
  const next = { ...final };
  if (raw.guaranteedStake !== undefined) {
    const stake = readGuaranteedStake(raw.guaranteedStake);
    if (stake === null) invalidAction('Enter a guaranteed stake.');
    next.guaranteedStake = stake;
  }
  for (const key of ['wagersOn', 'answersOn'] as const) {
    if (raw[key] === undefined) continue;
    if (raw[key] !== 'phones' && raw[key] !== 'inPerson')
      invalidAction('Choose phones or in person.');
    next[key] = raw[key];
  }
  return { ...state, final: next };
}

/** Moves to the next step: category and wagers, question and answers, then the reveal. */
export function finalAdvance(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  const final = current(state, ['settings', 'wagers', 'answers'], 'The reveal goes team by team.');
  if (final.stage === 'settings')
    return { ...state, final: { ...final, stage: 'wagers', deadline: null } };
  if (final.stage === 'wagers') {
    const square = ctx.setup.final.square;
    const itemId = square?.itemId;
    return {
      ...state,
      final: { ...final, stage: 'answers', deadline: null, media: playbackFor(square?.media) },
      usedItemIds:
        itemId && !state.usedItemIds.includes(itemId)
          ? [...state.usedItemIds, itemId]
          : state.usedItemIds,
    };
  }
  const order = teamIds(state, roster)
    .map((id, position) => ({ id, position, score: state.scores[id] ?? 0 }))
    .sort((a, b) => a.score - b.score || a.position - b.position)
    .map((entry) => entry.id);
  return {
    ...state,
    final: { ...final, stage: 'reveal', deadline: null, order, index: 0, step: 'answer' },
  };
}

function phoneStep(final: FinalState): 'wager' | 'answer' | null {
  if (final.stage === 'wagers' && final.wagersOn === 'phones') return 'wager';
  if (final.stage === 'answers' && final.answersOn === 'phones') return 'answer';
  return null;
}

export function finalCountdown(state: QuizState, ctx: Ctx): QuizState {
  const final = current(state, ['wagers', 'answers'], 'The countdown is for phone steps.');
  if (!phoneStep(final)) invalidAction('The countdown is for steps answered on phones.');
  const deadline = new Date(ctx.now.getTime() + COUNTDOWN_SECONDS * 1000).toISOString();
  return { ...state, final: { ...final, deadline } };
}

/** The countdown ran out: the step closes as the host closing it would. */
export function finalWake(state: QuizState, roster: Roster, ctx: Ctx): QuizState {
  const final = state.final;
  if (state.phase !== 'final' || !final?.deadline) return state;
  if (ctx.now.getTime() < Date.parse(final.deadline)) return state;
  return finalAdvance(state, roster, ctx);
}

function entryOf(final: FinalState, teamId: string): FinalEntry {
  return final.entries[teamId] ?? emptyEntry();
}

function withEntry(
  state: QuizState,
  final: FinalState,
  teamId: string,
  entry: FinalEntry,
): QuizState {
  return { ...state, final: { ...final, entries: { ...final.entries, [teamId]: entry } } };
}

export function finalWager(
  state: QuizState,
  teamId: string,
  participantId: string,
  payload: unknown,
): QuizState {
  const final = current(state, ['wagers'], 'Wagers are closed.');
  if (final.wagersOn !== 'phones')
    invalidAction('Wagers are written down tonight, not entered on phones.');
  const entry = entryOf(final, teamId);
  if (entry.wagerLocked)
    invalidAction('Your team has locked in its wager. Unlock it to change it.');
  const wager = readWager(state, final, teamId, (payload as { wager?: unknown } | null)?.wager);
  return withEntry(state, final, teamId, { ...entry, wager, lastEditedBy: participantId });
}

export function finalAnswer(
  state: QuizState,
  teamId: string,
  participantId: string,
  payload: unknown,
): QuizState {
  const final = current(state, ['answers'], 'Answers are closed.');
  if (final.answersOn !== 'phones')
    invalidAction('Answers are written down tonight, not entered on phones.');
  const entry = entryOf(final, teamId);
  if (entry.answerLocked)
    invalidAction('Your team has locked in its answer. Unlock it to change it.');
  const answer = readAnswer((payload as { answer?: unknown } | null)?.answer);
  return withEntry(state, final, teamId, { ...entry, answer, lastEditedBy: participantId });
}

export function finalLock(state: QuizState, teamId: string, payload: unknown): QuizState {
  const raw = (payload ?? {}) as { what?: unknown; locked?: unknown };
  if (typeof raw.locked !== 'boolean') invalidAction('Lock or unlock.');
  if (raw.what === 'wager') {
    const final = current(state, ['wagers'], 'Wagers are closed.');
    if (final.wagersOn !== 'phones') invalidAction('Wagers are not entered on phones tonight.');
    const entry = entryOf(final, teamId);
    if (raw.locked && entry.wager === null) invalidAction('Enter a wager first.');
    return withEntry(state, final, teamId, { ...entry, wagerLocked: raw.locked });
  }
  if (raw.what === 'answer') {
    const final = current(state, ['answers'], 'Answers are closed.');
    if (final.answersOn !== 'phones') invalidAction('Answers are not entered on phones tonight.');
    const entry = entryOf(final, teamId);
    if (raw.locked && !entry.answer) invalidAction('Type an answer first.');
    return withEntry(state, final, teamId, { ...entry, answerLocked: raw.locked });
  }
  return invalidAction('Lock the wager or the answer.');
}

/** The host enters a team's wager or answer: for a team without a phone, or at the reveal. */
export function finalHostEntry(state: QuizState, payload: unknown): QuizState {
  const final = current(
    state,
    ['wagers', 'answers', 'reveal'],
    'Entries are taken during the final question.',
  );
  const raw = (payload ?? {}) as { teamId?: unknown; wager?: unknown; answer?: unknown };
  const teamId = requireTeam(state, raw.teamId);
  let entry = { ...entryOf(final, teamId), lastEditedBy: 'host' };
  if (raw.wager !== undefined) {
    if (final.stage === 'answers') invalidAction('Wagers closed when the question was shown.');
    if (final.stage === 'reveal') {
      const at = final.order.indexOf(teamId);
      if (at < final.index || (at === final.index && final.step === 'result')) {
        invalidAction('That team’s wager has been revealed.');
      }
    }
    entry = { ...entry, wager: readWager(state, final, teamId, raw.wager) };
  }
  if (raw.answer !== undefined) {
    if (final.stage !== 'answers') invalidAction('Answers are taken while the question is shown.');
    entry = { ...entry, answer: readAnswer(raw.answer) };
  }
  return withEntry(state, final, teamId, entry);
}

/** One control through the reveal: answer, then the ruling, then the wager and new score. */
export function finalNext(state: QuizState, payload: unknown): QuizState {
  const final = current(state, ['reveal'], 'Start the reveal first.');
  const teamId = final.order[final.index];
  const entry = entryOf(final, teamId);
  if (final.step === 'answer') {
    const kind = (payload as { kind?: unknown } | null)?.kind;
    if (kind !== 'right' && kind !== 'wrong') invalidAction('Mark the answer right or wrong.');
    if (kind === 'right' && final.answersOn === 'phones' && !entry.answer) {
      invalidAction('This team entered no answer, so it is wrong.');
    }
    return {
      ...state,
      final: {
        ...final,
        step: 'ruling',
        rulings: { ...final.rulings, [teamId]: { kind, delta: 0 } },
      },
    };
  }
  if (final.step === 'ruling') {
    const ruling = final.rulings[teamId];
    const wager = entry.wager ?? 0;
    const { scores, applied } = applyDelta(
      state.scores,
      teamId,
      ruling.kind === 'right' ? wager : -wager,
    );
    const biggest = state.stats.biggestStake;
    return {
      ...state,
      scores,
      final: {
        ...final,
        step: 'result',
        rulings: {
          ...final.rulings,
          [teamId]: { ...ruling, delta: applied, biggestBefore: biggest },
        },
      },
      stats:
        ruling.kind === 'right' && wager > 0 && (!biggest || wager > biggest.stake)
          ? { ...state.stats, biggestStake: { teamId, stake: wager } }
          : state.stats,
    };
  }
  if (final.index + 1 >= final.order.length) {
    return { ...state, phase: 'done', final: { ...final, stage: 'done' } };
  }
  return { ...state, final: { ...final, index: final.index + 1, step: 'answer' } };
}

/** Undoes the current team's ruling until the next team's reveal begins. */
export function undoFinal(state: QuizState): QuizState {
  const final = current(state, ['reveal'], 'There is no ruling to undo.');
  if (final.step === 'answer') invalidAction('There is no ruling to undo for this team.');
  const teamId = final.order[final.index];
  const ruling = final.rulings[teamId];
  const rulings = { ...final.rulings };
  delete rulings[teamId];
  const reverted = final.step === 'result';
  return {
    ...state,
    scores: reverted
      ? { ...state.scores, [teamId]: (state.scores[teamId] ?? 0) - ruling.delta }
      : state.scores,
    stats: reverted ? { ...state.stats, biggestStake: ruling.biggestBefore ?? null } : state.stats,
    final: { ...final, step: 'answer', rulings },
  };
}
