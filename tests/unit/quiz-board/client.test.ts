// Quiz Board's screen helpers: the buzz button's state, tones, sleep detection, setup
// counts, playback position, and the legacy live overlay. Sample data is original.
import { describe, expect, it } from 'vitest';
import { buzzState } from '../../../src/events/quiz-board/PlayerView';
import { categoryNames, nearlyPlayable } from '../../../src/events/quiz-board/LibraryItemForm';
import { categoryCounts, estimateMinutes } from '../../../src/events/quiz-board/SetupView';
import { playbackPosition } from '../../../src/events/quiz-board/parts/MediaPlayer';
import {
  ordinal,
  signed,
  standingsLowFirst,
  withLive,
} from '../../../src/events/quiz-board/shared';
import { toneFor } from '../../../src/events/quiz-board/sounds';
import { SLEPT_AFTER_MS, sleptBetween } from '../../../src/events/quiz-board/useWake';
import type { LibraryEntry } from '../../../src/events/types';
import type {
  QuestionView,
  QuizItem,
  QuizSetup,
  QuizView,
} from '../../../src/events/quiz-board/types';

function baseView(over: Partial<QuizView> = {}): QuizView {
  return {
    role: 'viewer',
    phase: 'board',
    round: 0,
    roundCount: 1,
    finalOn: false,
    muted: false,
    teams: [
      { id: 'red', name: 'Red', score: 0, canBuzz: true },
      { id: 'blue', name: 'Blue', score: 200, canBuzz: true },
    ],
    picking: 'red',
    board: null,
    checkBuzzed: [],
    question: null,
    wager: null,
    final: null,
    lastAdjustment: null,
    recap: null,
    ...over,
  };
}

function question(over: Partial<QuestionView> = {}): QuestionView {
  return {
    ref: { round: 0, category: 1, level: 2 },
    category: 'Rivers',
    value: 200,
    text: 'Sample Rivers question 1 at difficulty 2',
    media: null,
    stage: 'open',
    buzzes: [],
    answering: null,
    wrong: [],
    rulings: [],
    answer: null,
    answerImage: null,
    playback: null,
    ...over,
  };
}

describe('buzz button state', () => {
  it('has nothing to show without a team', () => {
    expect(buzzState(baseView(), null).kind).toBe('none');
  });

  it('asks for a test buzz during the check and thanks the team after', () => {
    expect(buzzState(baseView({ phase: 'check' }), 'red').kind).toBe('check');
    expect(buzzState(baseView({ phase: 'check', checkBuzzed: ['red'] }), 'red').kind).toBe(
      'checked',
    );
  });

  it('waits on the board and while a question is only shown', () => {
    expect(buzzState(baseView(), 'red').kind).toBe('idle');
    const shown = baseView({ phase: 'question', question: question({ stage: 'shown' }) });
    expect(buzzState(shown, 'red').kind).toBe('closed');
  });

  it('opens, then shows the team in with its place and who answers', () => {
    const open = baseView({ phase: 'question', question: question() });
    expect(buzzState(open, 'red').kind).toBe('open');
    const buzzed = baseView({
      phase: 'question',
      question: question({
        buzzes: [
          { teamId: 'blue', participantId: 'p2', byHost: false },
          { teamId: 'red', participantId: 'p1', byHost: false },
        ],
        answering: 'blue',
      }),
    });
    expect(buzzState(buzzed, 'red')).toEqual({ kind: 'in', place: 2, by: 'p1', answering: false });
    expect(buzzState(buzzed, 'blue')).toMatchObject({ kind: 'in', place: 1, answering: true });
  });

  it('says marked wrong once a team is ruled wrong', () => {
    const wrong = baseView({ phase: 'question', question: question({ wrong: ['red'] }) });
    expect(buzzState(wrong, 'red').kind).toBe('wrong');
  });
});

describe('tones', () => {
  it('plays nothing on first load', () => {
    expect(toneFor(null, baseView())).toBeNull();
  });

  it('plays the buzz tone for the first buzz only', () => {
    const before = baseView({ phase: 'question', question: question() });
    const first = baseView({
      phase: 'question',
      question: question({ buzzes: [{ teamId: 'red', participantId: 'p1', byHost: false }] }),
    });
    expect(toneFor(before, first)).toBe('buzz');
    const second = baseView({
      phase: 'question',
      question: question({
        buzzes: [
          { teamId: 'red', participantId: 'p1', byHost: false },
          { teamId: 'blue', participantId: 'p2', byHost: false },
        ],
      }),
    });
    expect(toneFor(first, second)).toBeNull();
  });

  it('plays right or wrong for a new ruling', () => {
    const before = baseView({ phase: 'question', question: question() });
    const after = baseView({
      phase: 'question',
      question: question({ rulings: [{ teamId: 'red', kind: 'wrong', delta: -200 }] }),
    });
    expect(toneFor(before, after)).toBe('wrong');
  });
});

describe('sleep detection', () => {
  it('treats a long gap between ticks as a sleep', () => {
    expect(sleptBetween(1000, 2000)).toBe(false);
    expect(sleptBetween(1000, 1000 + SLEPT_AFTER_MS + 1)).toBe(true);
  });
});

describe('setup helpers', () => {
  function entry(id: string, item: QuizItem, used = false): LibraryEntry<QuizItem> {
    return { id, item, used, archived: false, usage: [] };
  }

  it('counts unused questions per category and level, matching spelling loosely', () => {
    const items = [1, 2, 3, 4, 5].map((level) =>
      entry(`r${level}`, {
        category: 'Rivers',
        level: level as 1 | 2 | 3 | 4 | 5,
        question: `Sample Rivers question at difficulty ${level}`,
        answer: `Answer ${level}`,
      }),
    );
    items.push(
      entry('s1', { category: 'Space', level: 1, question: 'Sample Space one', answer: 'A' }),
      entry('s2', { category: 'space', level: 2, question: 'Sample Space two', answer: 'B' }, true),
      entry('f1', { category: 'Maps', level: 'final', question: 'Sample final', answer: 'C' }),
    );
    const counts = categoryCounts(items);
    expect(counts.map((count) => count.key)).toEqual(['rivers', 'space']);
    expect(counts[0]).toMatchObject({ playable: true, levels: [1, 1, 1, 1, 1] });
    expect(counts[1]).toMatchObject({ playable: false, levels: [1, 0, 0, 0, 0] });
  });

  it('estimates length from squares, round changes, and the final', () => {
    const round = (wagerCount: 0 | 1 | 2) => ({
      categories: Array.from({ length: 6 }, () => ({ name: 'x', squares: [] })),
      wagerCount,
      wagerSquares: [],
    });
    const setup: QuizSetup = {
      rounds: [round(1), round(2)],
      final: {
        on: true,
        square: null,
        guaranteedStake: null,
        wagersOn: 'phones',
        answersOn: 'phones',
      },
    };
    expect(estimateMinutes(setup)).toBe(60 + 3 + 8 + 3);
  });

  it('lists every category for renaming, including one with only final questions', () => {
    const names = categoryNames([
      entry('a', { category: 'Rivers', level: 1, question: 'Sample one', answer: 'A' }),
      entry('b', { category: 'rivers', level: 2, question: 'Sample two', answer: 'B' }),
      entry('c', { category: 'Closers', level: 'final', question: 'Sample last', answer: 'C' }),
    ]);
    expect(names).toEqual([
      { key: 'closers', name: 'Closers' },
      { key: 'rivers', name: 'Rivers' },
    ]);
  });

  it('calls a category nearly playable with three or four levels filled', () => {
    expect(nearlyPlayable([1, 1, 0, 0, 0])).toBe(false);
    expect(nearlyPlayable([1, 1, 1, 0, 0])).toBe(true);
    expect(nearlyPlayable([1, 1, 1, 1, 1])).toBe(false);
  });
});

describe('playback position', () => {
  it('holds the offset while paused and runs on the server clock while playing', () => {
    expect(playbackPosition({ playing: false, startedAt: null, offset: 4 }, 0)).toBe(4);
    const started = '2026-01-01T00:00:00.000Z';
    const now = Date.parse(started) + 2500;
    expect(playbackPosition({ playing: true, startedAt: started, offset: 1 }, now)).toBe(3.5);
  });
});

describe('shared helpers', () => {
  it('words places and signed points', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
    ]);
    expect(signed(200)).toMatch(/^\+/);
    expect(signed(-200)).toMatch(/^[-−]/);
  });

  it('lists standings lowest first', () => {
    expect(standingsLowFirst(baseView().teams).map((team) => team.id)).toEqual(['red', 'blue']);
  });

  it('applies a newer legacy live value for the same phase only', () => {
    const view = baseView({ phase: 'question', question: question() });
    const live = {
      phase: 'question',
      scores: { red: 400 },
      picking: 'red',
      question: {
        ref: view.question!.ref,
        stage: 'closed',
        buzzes: [{ teamId: 'red', participantId: 'p1', byHost: false }],
        answering: 'red',
        wrong: [],
        playback: null,
      },
    };
    const merged = withLive(view, live);
    expect(merged.teams[0].score).toBe(400);
    expect(merged.question?.answering).toBe('red');
    expect(withLive(view, { ...live, phase: 'board' })).toBe(view);
    expect(withLive(view, null)).toBe(view);
  });
});
