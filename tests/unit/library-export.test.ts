// What Quiz Board and Challenges declare for the library area: the fields items are sorted
// and filtered by, and items as import columns, which read back as the same items.
import { describe, expect, it } from 'vitest';
import { challenges } from '../../supabase/functions/_shared/events/challenges/index.ts';
import type { ChallengeItem } from '../../supabase/functions/_shared/events/challenges/types.ts';
import { quizBoard } from '../../supabase/functions/_shared/events/quiz-board/index.ts';
import type { QuizItem } from '../../supabase/functions/_shared/events/quiz-board/types.ts';
import { EventError, type EventPlugin } from '../../supabase/functions/_shared/events/types.ts';
import { readCsvRows, writeCsvRows } from '../../src/features/library/csv-rows';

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

/** Through a whole CSV file as the app writes and reads it, then the type's own check. */
function throughCsv<Item>(plugin: EventPlugin<never, never, never, never, Item>, items: Item[]) {
  const columns = plugin.library!.importColumns!;
  const text = writeCsvRows(
    columns,
    items.map((item) => plugin.library!.exportItem!(item)),
  );
  return readCsvRows(text, columns, []).rows.map((row) =>
    plugin.library!.validateItem(row, { existing: [], lists: {} }),
  );
}

describe('values that are hard to carry', () => {
  const awkward = [
    'Super Smash Bros., Ultimate',
    'Pad "Pro", wired',
    '"Quoted" start',
    'semi;colon | pipe',
    '=SUM(A1)',
    '+44 -1 @home',
    '日本語のゲーム',
    'Ü'.repeat(40),
  ];

  it('keeps Challenges equipment names with commas and quotes as one name each', () => {
    const item: ChallengeItem = {
      name: `=Race, "fast" | ok; ${'名'.repeat(100)}`.slice(0, 100),
      instructions: `+Line one, "two"\nline | three; ${'x'.repeat(300)}`.slice(0, 300),
      form: 'matched',
      sideSize: 8,
      equipment: awkward,
      attempts: 9,
      passesNeeded: 9,
      timeLimitSeconds: 3600,
    };
    expect(item.name).toHaveLength(100);
    expect(item.instructions).toHaveLength(300);
    expect(roundTrip(chall, item)).toEqual(item);
    expect(throughCsv(chall, [item])).toEqual([item]);
    expect(chall.library!.exportItem!(item).equipment).toBe(
      '"Super Smash Bros., Ultimate", "Pad ""Pro"", wired", """Quoted"" start", ' +
        'semi;colon | pipe, =SUM(A1), +44 -1 @home, 日本語のゲーム, ' +
        'Ü'.repeat(40),
    );
  });

  it('reads pasted equipment as before: plain names split on commas', () => {
    const check = (equipment: string) =>
      chall.library!.validateItem(
        { name: 'X', form: 'solo', time: '', attempts: '', equipment, instructions: '' },
        { existing: [], lists: {} },
      ).equipment;
    expect(check('Super Smash Bros, Melee')).toEqual(['Super Smash Bros', 'Melee']);
    expect(check(' Cards ,  Dice ,')).toEqual(['Cards', 'Dice']);
    expect(check('Dad\'s "big" pad')).toEqual(['Dad\'s "big" pad']);
    expect(check('"Smash, Ultimate" , Dice')).toEqual(['Smash, Ultimate', 'Dice']);
  });

  it('refuses equipment quoting it cannot read rather than guess', () => {
    const refusal = (equipment: string) => {
      try {
        chall.library!.validateItem(
          { name: 'X', form: 'solo', time: '', attempts: '', equipment, instructions: '' },
          { existing: [], lists: {} },
        );
      } catch (error) {
        return (error as EventError).message;
      }
      return 'accepted';
    };
    expect(refusal('"never closed, Dice')).toMatch(/double quotes/);
    expect(refusal('"Pro" controller')).toMatch(/double quotes/);
  });

  it('keeps Quiz Board text with commas, quotes, pipes and formula signs', () => {
    const items: QuizItem[] = [
      {
        category: '=Pipes | and, "quotes"',
        level: 5,
        question: `-Which one; "this" | that, or @other? ${'ß'.repeat(200)}`.slice(0, 200),
        answer: `+The ${'答'.repeat(80)}`.slice(0, 80),
      },
      { category: "'=Apostrophe", level: 'final', question: '@mention?', answer: "'+1" },
    ];
    expect(items[0].question).toHaveLength(200);
    expect(items[0].answer).toHaveLength(80);
    expect(throughCsv(quiz, items)).toEqual(items);
  });
});
