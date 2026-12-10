// Sorting and filtering library items by the fields their event type declares.
import { describe, expect, it } from 'vitest';
import {
  browse,
  fieldOptions,
  matchesSearch,
  type FieldValue,
  type LibraryFieldRecord,
} from '../../src/features/library/browse';

const fields: LibraryFieldRecord[] = [
  { key: 'difficulty', label: 'Difficulty', order: ['1', '2', '3', '4', '5', 'Final'] },
  { key: 'form', label: 'Type', order: ['Solo'] },
  { key: 'time', label: 'Time limit' },
  { key: 'equipment', label: 'Equipment' },
  { key: 'added', label: 'Date added', filter: false },
];

function item(id: string, values: Record<string, FieldValue | FieldValue[]>) {
  return { id, fields: values };
}

const items = [
  item('a', {
    difficulty: 'Final',
    form: '2v2',
    time: { text: '10:00', sort: 600 },
    equipment: ['Chess'],
    added: { text: '2026-12-03', sort: 3 },
  }),
  item('b', {
    difficulty: '2',
    form: 'Solo',
    time: { text: '1:30', sort: 90 },
    equipment: ['Cards', 'Dice'],
    added: { text: '2026-12-01', sort: 1 },
  }),
  item('c', {
    difficulty: '10',
    form: '1v1',
    time: null,
    equipment: [],
    added: { text: '2026-12-02', sort: 2 },
  }),
  item('d', {
    difficulty: '1',
    form: '10v10',
    time: { text: '2:00', sort: 120 },
    equipment: ['Dice'],
    added: { text: '2026-12-02', sort: 2 },
  }),
];
const ids = (list: { id: string }[]) => list.map((entry) => entry.id);
const none = { descending: false, filters: {} };

describe('library sorting', () => {
  it('follows the field’s order first, then natural order', () => {
    expect(ids(browse(items, fields, { ...none, sort: 'difficulty' }))).toEqual([
      'd',
      'b',
      'a',
      'c',
    ]);
    expect(ids(browse(items, fields, { ...none, sort: 'form' }))).toEqual(['b', 'c', 'a', 'd']);
  });

  it('sorts by number where values carry one, items without a value last either way', () => {
    expect(ids(browse(items, fields, { ...none, sort: 'time' }))).toEqual(['b', 'd', 'a', 'c']);
    expect(ids(browse(items, fields, { ...none, sort: 'time', descending: true }))).toEqual([
      'a',
      'd',
      'b',
      'c',
    ]);
  });

  it('keeps the library’s order for equal values, and reverses it with no field', () => {
    expect(ids(browse(items, fields, { ...none, sort: 'added' }))).toEqual(['b', 'c', 'd', 'a']);
    // Newest first: c and d were added in the same moment, d after c.
    expect(ids(browse(items, fields, { ...none, sort: 'added', descending: true }))).toEqual([
      'a',
      'd',
      'c',
      'b',
    ]);
    expect(ids(browse(items, fields, { ...none, sort: '', descending: true }))).toEqual([
      'd',
      'c',
      'b',
      'a',
    ]);
  });
});

describe('library filters', () => {
  it('match any of an item’s values, and combine', () => {
    expect(
      ids(browse(items, fields, { ...none, sort: '', filters: { equipment: 'Dice' } })),
    ).toEqual(['b', 'd']);
    expect(
      ids(
        browse(items, fields, {
          ...none,
          sort: '',
          filters: { equipment: 'Dice', form: 'Solo', difficulty: '' },
        }),
      ),
    ).toEqual(['b']);
  });

  it('search labels by every word, ignoring case, accents and spacing', () => {
    const labelled = [
      { id: 'a', label: 'Géographie · 3: Which river flows through Paris?' },
      { id: 'b', label: 'Science · 1: What is H2O?' },
      { id: 'c', label: null },
    ];
    const find = (search: string) => ids(browse(labelled, fields, { ...none, sort: '', search }));
    expect(find('')).toEqual(['a', 'b', 'c']);
    expect(find('  ')).toEqual(['a', 'b', 'c']);
    expect(find('geographie')).toEqual(['a']);
    expect(find('PARIS   river')).toEqual(['a']);
    expect(find('h2o science')).toEqual(['b']);
    expect(find('river h2o')).toEqual([]);
    expect(matchesSearch('Ünïcödé text', 'unicode')).toBe(true);
  });

  it('offer each value once, in the field’s order', () => {
    expect(fieldOptions(items, fields[0])).toEqual(['1', '2', 'Final', '10']);
    expect(fieldOptions(items, fields[2])).toEqual(['1:30', '2:00', '10:00']);
    expect(fieldOptions(items, fields[3])).toEqual(['Cards', 'Chess', 'Dice']);
  });
});
