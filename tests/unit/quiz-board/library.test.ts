import { describe, expect, it } from 'vitest';
import {
  categoryKey,
  textKey,
} from '../../../supabase/functions/_shared/events/quiz-board/library.ts';
import { EventError } from '../../../supabase/functions/_shared/events/types.ts';
import { entry, itemId, plugin, sample } from './builders';

const check = plugin.library!.validateItem;
const file = () => ({ $file: itemId() });

function refusal(run: () => unknown): EventError {
  try {
    run();
  } catch (error) {
    return error as EventError;
  }
  throw new Error('expected a refusal');
}

describe('Quiz Board library', () => {
  it('reads a question, tidying spacing and taking 1 to 5 or "final" as the difficulty', () => {
    expect(
      check(
        { category: '  Rivers ', level: '3', question: 'Which  river?', answer: ' A river ' },
        { existing: [] },
      ),
    ).toEqual({ category: 'Rivers', level: 3, question: 'Which river?', answer: 'A river' });
    expect(check({ ...sample('Maps', 'final'), level: 'Final' }, { existing: [] }).level).toBe(
      'final',
    );
    expect(check({ ...sample('Maps', 4), level: 4 }, { existing: [] }).level).toBe(4);
  });

  it('enforces the length limits and a valid difficulty', () => {
    for (const bad of [
      { ...sample('Maps', 1), category: 'x'.repeat(25) },
      { ...sample('Maps', 1), category: ' ' },
      { ...sample('Maps', 1), question: 'q'.repeat(201) },
      { ...sample('Maps', 1), answer: 'a'.repeat(81) },
      { ...sample('Maps', 1), answer: '' },
      { ...sample('Maps', 1), level: 6 },
      { ...sample('Maps', 1), level: '0' },
      { ...sample('Maps', 1), media: { kind: 'poster', file: file() } },
      { ...sample('Maps', 1), media: { kind: 'image', file: { $file: 'not-an-id' } } },
      null,
    ]) {
      expect(refusal(() => check(bad, { existing: [] })).code).toBe('VALIDATION_ERROR');
    }
  });

  it('refuses the same text without media, ignoring case, spacing, and punctuation, even if used or archived', () => {
    const existing = [
      entry(
        { ...sample('Space', 2), question: 'Which planet has the most moons?' },
        { used: true, archived: true },
      ),
    ];
    const error = refusal(() =>
      check({ ...sample('Maps', 4), question: 'which PLANET has the most moons' }, { existing }),
    );
    expect(error.code).toBe('ITEM_REFUSED');
    expect(error.message).toContain('Which planet has the most moons?');
    expect(textKey('It’s a test, isn’t it?')).toBe(textKey('its a TEST isnt it'));
  });

  it('allows the same text with different files and refuses a file attached elsewhere', () => {
    const shared = file();
    const existing = [
      entry({
        ...sample('Music', 2),
        question: 'Name this tune',
        media: { kind: 'audio', file: shared },
      }),
    ];
    const other = check(
      { ...sample('Music', 3), question: 'Name this tune', media: { kind: 'audio', file: file() } },
      { existing },
    );
    expect(other.question).toBe('Name this tune');
    expect(
      refusal(() =>
        check({ ...sample('Music', 4), media: { kind: 'audio', file: shared } }, { existing }),
      ).code,
    ).toBe('ITEM_REFUSED');
    expect(
      refusal(() => check({ ...sample('Music', 4), answerImage: shared }, { existing })).code,
    ).toBe('ITEM_REFUSED');
  });

  it('lets an item keep its own file and text when edited', () => {
    const own = file();
    const previous = entry({ ...sample('Music', 2), media: { kind: 'video', file: own } });
    expect(
      check({ ...previous.item, answer: 'Changed' }, { existing: [previous], previous }).answer,
    ).toBe('Changed');
  });

  it('locks a played question except for its category', () => {
    const previous = entry(sample('Space', 3), { used: true });
    expect(
      check({ ...previous.item, category: 'Astronomy' }, { existing: [previous], previous })
        .category,
    ).toBe('Astronomy');
    for (const change of [
      { answer: 'Other' },
      { question: 'Other text' },
      { level: 4 },
      { answerImage: file() },
    ]) {
      expect(
        refusal(() => check({ ...previous.item, ...change }, { existing: [previous], previous }))
          .code,
      ).toBe('ITEM_REFUSED');
    }
  });

  it('matches a new question’s category to the library’s spelling, ignoring case and spacing', () => {
    const existing = [entry(sample('Kitchen Science', 1))];
    expect(check({ ...sample('kitchen  science', 2) }, { existing }).category).toBe(
      'Kitchen Science',
    );
    expect(categoryKey('Kitchen Science')).toBe(categoryKey('kitchenscience'));
  });

  it('imports the category, difficulty, question, and answer columns and describes items', () => {
    expect(plugin.library!.importColumns).toEqual(['category', 'level', 'question', 'answer']);
    expect(plugin.library!.describeItem(sample('Maps', 'final'))).toBe(
      'Maps · final: Sample Maps question 1 at the final',
    );
  });
});
