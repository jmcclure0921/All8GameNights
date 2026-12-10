// Every role's projection is the same apart from the host's own block, holds no undealt
// challenge, and says why Start is unavailable.
import { describe, expect, it } from 'vitest';
import type { ChallengesView } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import {
  act,
  as,
  ctxAt,
  give,
  host,
  plugin,
  poolEntry,
  roster,
  SAMPLE,
  started,
  viewer,
} from './builders';

describe('view', () => {
  it('is the same for every role, the host adding only their block', () => {
    const { state, setup, roster: theRoster } = started(SAMPLE.map((name) => poolEntry(name)));
    const seen = plugin.view(state, viewer, theRoster, ctxAt(setup));
    for (const actor of [as('r1'), as('b2'), { role: 'viewer' as const, participantId: 'x' }]) {
      expect(plugin.view(state, actor, theRoster, ctxAt(setup))).toEqual(seen);
    }
    const { host: block, ...rest } = plugin.view(
      state,
      host,
      theRoster,
      ctxAt(setup),
    ) as ChallengesView;
    expect(rest).toEqual(seen);
    expect(block?.outstanding.length).toBe(7);
  });

  it('never holds an undealt challenge or the deck', () => {
    const pool = SAMPLE.map((name) => poolEntry(name));
    const { state, setup, roster: theRoster } = started(pool);
    const dealtNames = new Set(Object.values(state.challenges).map((c) => pool[c.pos].name));
    const undealt = pool.filter((entry) => !dealtNames.has(entry.name));
    expect(undealt.length).toBe(3);
    for (const actor of [viewer, host, as('r1')]) {
      const text = JSON.stringify(plugin.view(state, actor, theRoster, ctxAt(setup)));
      for (const entry of undealt) {
        expect(text).not.toContain(entry.name);
        expect(text).not.toContain(entry.itemId);
      }
      expect(text).not.toContain('"deck"');
    }
  });

  it('says why Start is unavailable, and shows equipment holders and team shares', () => {
    const pool = [
      poolEntry('Race Game', { equipment: ['console'] }),
      poolEntry('Kart Lap', { equipment: ['console'] }),
    ];
    const {
      state,
      setup,
      roster: theRoster,
    } = started(pool, {
      roster: roster(),
      equipmentList: [{ key: 'console', name: 'Games Console', count: 1 }],
    });
    let next = give(state, setup, 'r1', 0);
    next = give(next, setup, 'b1', 1);
    next = act(next, setup, theRoster, as('r1'), 'start');
    const view = plugin.view(next, viewer, theRoster, ctxAt(setup)) as ChallengesView;
    const b1 = view.challenges.find((c) => c.holder === 'b1')!;
    expect(b1.block).toEqual({ kind: 'equipment', key: 'console', holders: ['r1'] });
    expect(view.equipment).toEqual([
      { key: 'console', name: 'Games Console', count: 1, holds: ['r1'] },
    ]);
    next = act(next, setup, theRoster, host, 'setResult', { holder: 'r1', passed: true });
    const after = plugin.view(next, viewer, theRoster, ctxAt(setup)) as ChallengesView;
    expect(after.teams.find((team) => team.id === 'red')).toMatchObject({ passed: 1, recorded: 1 });
  });

  it('fits a live message for forty players with long instructions', () => {
    const pool = Array.from({ length: 40 }, (_, i) =>
      poolEntry(`A challenge with a fairly long name ${i}`, {
        instructions: 'Words '.repeat(50).trim(),
      }),
    );
    const players = Array.from({ length: 40 }, (_, i) => ({
      participantId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      displayName: `Player Name ${i}`,
      teamId: `00000000-0000-4000-9000-${String(i % 4).padStart(12, '0')}`,
      joinedLate: false,
      hasDevice: true,
      left: false,
    }));
    const theRoster = {
      players,
      teams: [0, 1, 2, 3].map((i) => ({
        id: `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`,
        name: `Team ${i}`,
      })),
    };
    const { state, setup } = started(pool, { roster: theRoster });
    const size = JSON.stringify(plugin.view(state, viewer, theRoster, ctxAt(setup))).length;
    // Recorded for the report; the live message carries the view when it is under 32,000.
    console.info(`challenges view, 40 players, 300-character instructions: ${size} characters`);
    expect(size).toBeLessThan(32_000);
  });
});
