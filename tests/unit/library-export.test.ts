// What Quiz Board and Challenges declare for the library area: the fields items are sorted
// and filtered by, and items as import columns, which read back as the same items.
import { describe, expect, it } from 'vitest';
import { challenges } from '../../supabase/functions/_shared/events/challenges/index.ts';
import type { ChallengeItem } from '../../supabase/functions/_shared/events/challenges/types.ts';
import { quizBoard } from '../../supabase/functions/_shared/events/quiz-board/index.ts';
import type { QuizItem } from '../../supabase/functions/_shared/events/quiz-board/types.ts';
import { EventError, type EventPlugin } from '../../supabase/functions/_shared/events/types.ts';

function roundTrip<Item>(plugin: EventPlugin<never, never, never, never, Item>, item: Item) {
  const row = plugin.library!.exportItem!(item);
  expect(Object.keys(row)).toEqual(plugin.library!.importColumns);
  return plugin.library!.validateItem(row, { existing: [], lists: {} });
}

const quiz = quizBoard as unknown as EventPlugin<never, never, never, never, QuizItem>;
const chall = challenges as unknown as EventPlugin<never, never, never, never, ChallengeItem>;

describe('Quiz Board in the library area', () => {
  const question: QuizItem = {
    category: 'Dungeons & Dragons',
    level: 'final',
    question: 'Which plane is home to the City of Doors?',
    answer: 'Sigil, in the Outlands',
  };

  it('downloads a question as columns that read back as the same question', () => {
    expect(roundTrip(quiz, question)).toEqual(question);
    expect(roundTrip(quiz, { ...question, level: 4 })).toEqual({ ...question, level: 4 });
  });

  it('sorts and filters by category, difficulty with final, and kind', () => {
    expect(quiz.library!.fields!.map((field) => field.key)).toEqual([
      'category',
      'difficulty',
      'kind',
    ]);
    const values = quiz.library!.fieldValues!;
    expect(values(question)).toEqual({
      category: 'Dungeons & Dragons',
      difficulty: 'Final',
      kind: 'Text',
    });
    const file = { $file: '00000000-0000-4000-8000-000000000001' };
    expect(values({ ...question, level: 2, media: { kind: 'audio', file } })).toMatchObject({
      difficulty: '2',
      kind: 'Sound',
    });
    expect(values({ ...question, media: { kind: 'image', file } }).kind).toBe('Picture');
    expect(values({ ...question, media: { kind: 'video', file } }).kind).toBe('Video');
  });

  it('marks a repeated question as already present', () => {
    try {
      quiz.library!.validateItem(question, {
        existing: [{ id: 'x', item: question, used: false, archived: false, usage: [] }],
      });
    } catch (error) {
      expect((error as EventError).options.present).toBe(true);
      return;
    }
    throw new Error('expected a refusal');
  });
});

describe('Challenges in the library area', () => {
  const base: ChallengeItem = {
    name: 'Chess: 1v1',
    instructions: 'Standard rules, ten minutes each.',
    form: 'matched',
    sideSize: 1,
    equipment: ['Chess', 'Chess clock'],
    attempts: 1,
    passesNeeded: 1,
    timeLimitSeconds: 1200,
  };

  it('downloads a challenge as columns that read back as the same challenge', () => {
    for (const item of [
      base,
      { ...base, form: 'solo' as const, sideSize: null, timeLimitSeconds: null, equipment: [] },
      { ...base, attempts: 3, passesNeeded: 2 },
      { ...base, attempts: 3, passesNeeded: 1 },
      { ...base, form: 'solo' as const, sideSize: null, attempts: 5, passesNeeded: 1 },
      { ...base, sideSize: 2, timeLimitSeconds: 90 },
    ]) {
      expect(roundTrip(chall, item)).toEqual(item);
    }
    expect(chall.library!.exportItem!({ ...base, attempts: 3, passesNeeded: 1 })).toMatchObject({
      form: '1v1',
      time: '20:00',
      attempts: '1 of 3',
      equipment: 'Chess, Chess clock',
    });
  });

  it('sorts and filters by game or equipment, type, time limit and attempts', () => {
    expect(chall.library!.fields!.map((field) => field.label)).toEqual([
      'Game or equipment',
      'Type',
      'Time limit',
      'Attempts',
    ]);
    const values = chall.library!.fieldValues!;
    expect(values(base)).toEqual({
      equipment: ['Chess', 'Chess clock'],
      form: '1v1',
      time: { text: '20:00', sort: 1200 },
      attempts: { text: '1', sort: 11 },
    });
    expect(
      values({ ...base, form: 'solo', sideSize: null, equipment: [], timeLimitSeconds: null }),
    ).toMatchObject({
      equipment: ['None'],
      form: 'Solo',
      time: { text: 'Event default', sort: 0 },
    });
  });
});
