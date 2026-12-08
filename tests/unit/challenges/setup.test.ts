// Challenges' options and setup: no setup needed, equipment on hand, left out, new first,
// stale ids, an empty library, and the cap.
import { describe, expect, it } from 'vitest';
import {
  validateConfig,
  validateSetup,
} from '../../../supabase/functions/_shared/events/challenges/setup.ts';
import type { ChallengeItem } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import type { LibraryEntry } from '../../../supabase/functions/_shared/events/types.ts';
import { entry, item, SAMPLE, seeded } from './builders';

function context(
  entries: LibraryEntry<ChallengeItem>[],
  phase: 'save' | 'start' = 'start',
  equipment: string[] = [],
) {
  return {
    phase,
    random: seeded(3),
    library: {
      list: async () => entries,
      get: async (ids: string[]) => entries.filter((one) => ids.includes(one.id)),
      lists: async () => ({ equipment }),
    },
  };
}

const empty = { equipment: {}, leftOut: [], newFirst: false, equipmentList: null, pool: null };

describe('options', () => {
  it('has defaults and checks ranges', () => {
    expect(validateConfig({})).toEqual({
      passPoints: 100,
      teamBonus: 100,
      defaultTimeLimitSeconds: 60,
    });
    expect(() => validateConfig({ passPoints: -1 })).toThrow();
    expect(() => validateConfig({ teamBonus: 10_001 })).toThrow();
    expect(() => validateConfig({ defaultTimeLimitSeconds: 4 })).toThrow();
    expect(() => validateConfig({ defaultTimeLimitSeconds: 1.5 })).toThrow();
  });
});

describe('setup', () => {
  const library = () => [
    entry(item('Sock Toss')),
    entry(item('Dance Off', { equipment: ['Dance Mat'] })),
    entry(item('Race Game', { equipment: ['Games Console', 'Dance Mat'] })),
    entry(item('Retired One'), { archived: true }),
  ];

  it('needs no setup: all equipment on hand, one of each, retired never in the pool', async () => {
    const entries = library();
    const { setup } = await validateSetup(empty, context(entries, 'start', ['Dance Mat']));
    expect(setup.equipmentList).toEqual([
      { key: 'dancemat', name: 'Dance Mat', count: 1 },
      { key: 'gamesconsole', name: 'Games Console', count: 1 },
    ]);
    expect(setup.pool?.map((one) => one.name).sort()).toEqual([
      'Dance Off',
      'Race Game',
      'Sock Toss',
    ]);
    expect(setup.pool?.find((one) => one.name === 'Race Game')?.equipment).toEqual([
      'gamesconsole',
      'dancemat',
    ]);
  });

  it('deals nothing that needs unticked equipment, and keeps counts', async () => {
    const { setup } = await validateSetup(
      {
        ...empty,
        equipment: {
          gamesconsole: { available: false, count: 1 },
          dancemat: { available: true, count: 2 },
        },
      },
      context(library()),
    );
    expect(setup.pool?.map((one) => one.name).sort()).toEqual(['Dance Off', 'Sock Toss']);
    expect(setup.equipmentList).toEqual([{ key: 'dancemat', name: 'Dance Mat', count: 2 }]);
  });

  it('leaves out chosen challenges', async () => {
    const entries = library();
    const { setup } = await validateSetup({ ...empty, leftOut: [entries[0].id] }, context(entries));
    expect(setup.pool?.some((one) => one.name === 'Sock Toss')).toBe(false);
  });

  it('drops stale ids and equipment keys on save, saying so, and builds no pool', async () => {
    const result = await validateSetup(
      { ...empty, leftOut: ['gone'], equipment: { nothing: { available: false, count: 1 } } },
      context(library(), 'save'),
    );
    expect(result.setup.leftOut).toEqual([]);
    expect(result.setup.equipment).toEqual({});
    expect(result.setup.pool).toBeNull();
    expect(result.changes.length).toBe(2);
  });

  it('refuses to start with nothing available', async () => {
    await expect(validateSetup(empty, context([]))).rejects.toMatchObject({
      code: 'SETUP_INCOMPLETE',
    });
    await expect(
      validateSetup(empty, context([entry(item('Old'), { archived: true })])),
    ).rejects.toMatchObject({ code: 'SETUP_INCOMPLETE' });
  });

  it('puts never-played first, then the longest unplayed', async () => {
    const used = (at: string) => [{ gameNightId: 'n', usedAt: at }];
    const entries = [
      entry(item('Recent'), { usage: used('2026-11-30T00:00:00Z') }),
      entry(item('Fresh A')),
      entry(item('Old'), { usage: used('2026-01-01T00:00:00Z') }),
      entry(item('Fresh B')),
    ];
    const { setup } = await validateSetup({ ...empty, newFirst: true }, context(entries));
    const names = setup.pool!.map((one) => one.name);
    expect(names.slice(0, 2).sort()).toEqual(['Fresh A', 'Fresh B']);
    expect(names.slice(2)).toEqual(['Old', 'Recent']);
  });

  it('keeps the first 150 and says so', async () => {
    const entries = Array.from({ length: 160 }, (_, i) => entry(item(`${SAMPLE[i % 10]} ${i}`)));
    const { setup, changes } = await validateSetup(empty, context(entries));
    expect(setup.pool).toHaveLength(150);
    expect(changes.join(' ')).toMatch(/150 of 160/);
  });
});
