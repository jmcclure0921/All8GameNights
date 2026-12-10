import { describe, expect, it } from 'vitest';
import {
  estimateMinutes,
  squareValue,
} from '../../../supabase/functions/_shared/events/quiz-board/setup.ts';
import type { QuizSetup } from '../../../supabase/functions/_shared/events/quiz-board/types.ts';
import { CATEGORIES, entry, fullSetup, library, plugin, sample, validate } from './builders';

const incomplete = (setup: QuizSetup) => plugin.setup!.incomplete(setup);
const ids = (setup: QuizSetup) =>
  setup.rounds.flatMap((round) =>
    round.categories.flatMap((category) => category.squares.map((square) => square?.itemId)),
  );

describe('Quiz Board setup', () => {
  it('starts with one round, one wager square, and the final question on with phones', () => {
    expect(plugin.setup!.initial(plugin.defaultConfig)).toEqual({
      rounds: [{ categories: [], wagerCount: 1, wagerSquares: [] }],
      final: {
        on: true,
        square: null,
        guaranteedStake: null,
        wagersOn: 'phones',
        answersOn: 'phones',
      },
    });
    expect(incomplete(plugin.setup!.initial(plugin.defaultConfig))).toBe(
      'Round 1 needs 3 more categories.',
    );
  });

  it('draws one unused question per level for each chosen category, with no repeats', async () => {
    const entries = library();
    entries.find((found) => found.item.category === 'Rivers' && found.item.level === 3)!.used =
      true;
    const setup = await fullSetup(entries, { rounds: 2 });
    expect(incomplete(setup)).toBeNull();
    const drawn = ids(setup);
    expect(drawn).toHaveLength(30);
    expect(new Set(drawn).size).toBe(30);
    for (const [round, board] of setup.rounds.entries()) {
      for (const category of board.categories) {
        category.squares.forEach((square, index) => {
          const source = entries.find((found) => found.id === square!.itemId)!;
          expect(source.used).toBe(false);
          expect(source.item.category).toBe(category.name);
          expect(source.item.level).toBe(index + 1);
          expect(square!.answer).toBe(source.item.answer);
        });
      }
      expect(board.wagerSquares).toEqual([[0, 5]]);
      expect(round).toBeLessThan(2);
    }
    expect(setup.final.square?.itemId).toBeTruthy();
    expect(entries.find((found) => found.id === setup.final.square!.itemId)!.item.level).toBe(
      'final',
    );
  });

  it('values squares at level × 100 × round and estimates the length', async () => {
    expect([1, 2, 3, 4, 5].map((level) => squareValue(0, level))).toEqual([
      100, 200, 300, 400, 500,
    ]);
    expect(squareValue(1, 5)).toBe(1000);
    expect(squareValue(2, 1)).toBe(300);
    const setup = await fullSetup(library(), { rounds: 2 });
    // 30 squares, one round change, the final, and three minutes to start.
    expect(estimateMinutes(setup)).toBe(30 + 3 + 8 + 3);
  });

  it('fills every round with random playable categories, wager squares, and a final', async () => {
    const entries = library(CATEGORIES, 1);
    const { setup } = await validate(
      { rounds: [{ wagerCount: 2 }, { wagerCount: 1 }], final: { on: true }, fill: true },
      entries,
    );
    expect(setup.rounds.map((round) => round.categories.length)).toEqual([4, 4]);
    const names = setup.rounds.flatMap((round) =>
      round.categories.map((category) => category.name),
    );
    expect(new Set(names).size).toBe(8);
    expect(setup.rounds.map((round) => round.wagerSquares.length)).toEqual([2, 1]);
    expect(setup.final.square).not.toBeNull();
    expect(incomplete(setup)).toBeNull();
  });

  it('skips categories that cannot fill a column and says how many more are needed', async () => {
    const entries = library(['Rivers', 'Space', 'Maps'], 1);
    entries.find((found) => found.item.category === 'Maps' && found.item.level === 4)!.used = true;
    const { setup } = await validate({ rounds: [{}], fill: true, final: { on: false } }, entries);
    expect(setup.rounds[0].categories.map((category) => category.name).sort()).toEqual([
      'Rivers',
      'Space',
    ]);
    expect(incomplete(setup)).toBe('Round 1 needs 1 more category.');
    const chosen = await validate(
      {
        rounds: [{ categories: [{ name: 'Rivers' }, { name: 'Space' }, { name: 'Maps' }] }],
        final: { on: false },
      },
      entries,
    );
    expect(incomplete(chosen.setup)).toBe('Round 1: Maps has no unused question at difficulty 4.');
  });

  it('refuses a category in two rounds and bad round or category counts', async () => {
    const entries = library();
    await expect(
      validate(
        { rounds: [{ categories: [{ name: 'Rivers' }] }, { categories: [{ name: 'rivers' }] }] },
        entries,
      ),
    ).rejects.toThrow('chosen twice');
    await expect(validate({ rounds: [] }, entries)).rejects.toThrow('1 to 5 rounds');
    await expect(validate({ rounds: Array(6).fill({}) }, entries)).rejects.toThrow('1 to 5 rounds');
    await expect(
      validate(
        { rounds: [{ categories: CATEGORIES.slice(0, 7).map((name) => ({ name })) }] },
        entries,
      ),
    ).rejects.toThrow('at most 6');
    await expect(validate({ rounds: [{ wagerCount: 3 }] }, entries)).rejects.toThrow('0, 1, or 2');
    await expect(
      validate({ rounds: [{}], final: { on: true, guaranteedStake: 150 } }, entries),
    ).rejects.toThrow('steps of 100');
  });

  it('swaps one square for another unused question of the same category and level', async () => {
    const entries = library();
    const setup = await fullSetup(entries, { rounds: 1 });
    const before = setup.rounds[0].categories[0].squares[2]!.itemId;
    const { setup: swapped } = await validate(
      { ...setup, swap: { round: 0, category: 0, level: 3 } },
      entries,
    );
    const after = swapped.rounds[0].categories[0].squares[2]!;
    expect(after.itemId).not.toBe(before);
    expect(entries.find((found) => found.id === after.itemId)!.item).toMatchObject({
      category: 'Rivers',
      level: 3,
    });
    expect(ids(swapped).filter((id) => id !== after.itemId)).toEqual(
      ids(setup).filter((id) => id !== before),
    );
    // With nothing else unused at that level, the swap is refused.
    entries.find((found) => found.id === before)!.used = true;
    await expect(
      validate({ ...swapped, swap: { round: 0, category: 0, level: 3 } }, entries),
    ).rejects.toThrow('no other unused question');
  });

  it('never takes question content from the device', async () => {
    const entries = library();
    const setup = await fullSetup(entries, { rounds: 1 });
    const forged = structuredClone(setup);
    forged.rounds[0].categories[0].squares[0]!.answer = 'Forged';
    const { setup: saved } = await validate(forged, entries);
    expect(saved.rounds[0].categories[0].squares[0]!.answer).toBe(
      setup.rounds[0].categories[0].squares[0]!.answer,
    );
  });

  it('at Start redraws squares played since, refreshes edited ones, and places missing wager squares', async () => {
    const entries = library();
    const setup = await fullSetup(entries, { rounds: 1, wager: null });
    setup.rounds[0].wagerCount = 2;
    const played = setup.rounds[0].categories[1].squares[0]!.itemId;
    entries.find((found) => found.id === played)!.used = true;
    const edited = entries.find(
      (found) => found.id === setup.rounds[0].categories[2].squares[4]!.itemId,
    )!;
    edited.item = { ...edited.item, answer: 'A corrected answer' };
    const { setup: started, changes } = await validate(setup, entries, 'start');
    expect(started.rounds[0].categories[1].squares[0]!.itemId).not.toBe(played);
    expect(started.rounds[0].categories[2].squares[4]!.answer).toBe('A corrected answer');
    expect(changes).toEqual([
      'Round 1, Kitchen Science 100: that question was played or changed, so another was drawn.',
      'Round 1, Board Games 500: refreshed from the library.',
    ]);
    expect(started.rounds[0].wagerSquares).toHaveLength(2);
    expect(incomplete(started)).toBeNull();
  });

  it('at Start leaves a square empty when the library has run out, so Start is refused', async () => {
    const entries = library(['Rivers', 'Space', 'Maps'], 1);
    const { setup } = await validate(
      {
        rounds: [{ categories: [{ name: 'Rivers' }, { name: 'Space' }, { name: 'Maps' }] }],
        final: { on: false },
      },
      entries,
    );
    for (const found of entries)
      if (found.item.category === 'Space' && found.item.level === 2) found.used = true;
    const { setup: started } = await validate(setup, entries, 'start');
    expect(incomplete(started)).toBe('Round 1: Space has no unused question at difficulty 2.');
  });

  it('lets the host pick any unused question not on a board as the final, or turn it off', async () => {
    const entries = library();
    const extra = entry(sample('Weather', 3, 9));
    entries.push(extra);
    const setup = await fullSetup(entries, { rounds: 1, final: false });
    const picked = await validate({ ...setup, final: { on: true, itemId: extra.id } }, entries);
    expect(picked.setup.final.square?.itemId).toBe(extra.id);
    const onBoard = setup.rounds[0].categories[0].squares[0]!.itemId;
    const refused = await validate({ ...setup, final: { on: true, itemId: onBoard } }, entries);
    expect(refused.setup.final.square).toBeNull();
    expect(incomplete(refused.setup)).toBe('Choose the final question, or turn it off.');
    const off = await validate({ ...setup, final: { on: false, itemId: extra.id } }, entries);
    expect(off.setup.final.square).toBeNull();
    expect(incomplete(off.setup)).toBeNull();
  });

  it('validates place points', () => {
    expect(plugin.validateConfig(undefined)).toEqual({ placePoints: [150, 100, 50] });
    expect(plugin.validateConfig({ placePoints: [300, 200, 0] })).toEqual({
      placePoints: [300, 200, 0],
    });
    expect(() => plugin.validateConfig({ placePoints: [100, 200, 50] })).toThrow();
    expect(() => plugin.validateConfig({ placePoints: [100, 50] })).toThrow();
    expect(() => plugin.validateConfig({ placePoints: [10_001, 0, 0] })).toThrow();
  });
});
