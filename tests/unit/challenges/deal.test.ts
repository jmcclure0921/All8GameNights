// Dealing: each challenge once before any twice, teammates apart on repeats, matched
// challenges only where both sides can be fielded, and opponents drawn fairly.
import { describe, expect, it } from 'vitest';
import type { ChallengesState } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import { ctxAt, player, poolEntry, roster, SAMPLE, seeded, setupWith, plugin } from './builders';

function dealt(state: ChallengesState) {
  return Object.values(state.challenges).map((challenge) => challenge.pos);
}

describe('dealing', () => {
  it('deals one each, every challenge once before any twice', () => {
    const pool = SAMPLE.slice(0, 10).map((name) => poolEntry(name));
    const state = plugin.init(
      roster(),
      ctxAt(setupWith(pool), undefined, seeded(1)),
    ) as ChallengesState;
    expect(Object.keys(state.challenges).sort()).toEqual([
      'b1',
      'b2',
      'g1',
      'g2',
      'r1',
      'r2',
      'r3',
    ]);
    expect(new Set(dealt(state)).size).toBe(7);
    expect(state.deck).toHaveLength(3);
  });

  it('keeps teammates apart when repeats are needed', () => {
    const pool = SAMPLE.slice(0, 3).map((name) => poolEntry(name));
    const six = {
      players: ['r1', 'r2', 'r3', 'b1', 'b2', 'b3'].map((id) =>
        player(id, id[0] === 'r' ? 'red' : 'blue'),
      ),
      teams: [
        { id: 'red', name: 'Red Kites' },
        { id: 'blue', name: 'Blue Herons' },
      ],
    };
    for (let seed = 1; seed < 30; seed += 1) {
      const state = plugin.init(
        six,
        ctxAt(setupWith(pool), undefined, seeded(seed)),
      ) as ChallengesState;
      for (const team of ['r', 'b']) {
        const held = [1, 2, 3].map((n) => state.challenges[`${team}${n}`].pos);
        expect(new Set(held).size).toBe(3);
      }
    }
  });

  it('deals matched challenges with opponents from one other team', () => {
    const pool = [poolEntry('Mirror Match', { form: 'matched', sideSize: 2 })];
    const state = plugin.init(roster(), ctxAt(setupWith(pool))) as ChallengesState;
    for (const [holder, challenge] of Object.entries(state.challenges)) {
      const team = roster().players.find((one) => one.participantId === holder)!.teamId;
      expect(challenge.side).toBe(2);
      expect(challenge.oppTeam).not.toBe(team);
      expect(challenge.opponents).toHaveLength(2);
      const teams = new Set(
        challenge.opponents.map(
          (id) => roster().players.find((one) => one.participantId === id)!.teamId,
        ),
      );
      expect([...teams]).toEqual([challenge.oppTeam]);
    }
    // Spread fairly: nobody named far more than anyone else.
    const counts = Object.values(state.oppCount);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2);
  });

  it('does not deal a matched challenge no team can field, nor one the holder’s team cannot', () => {
    const pool = [
      poolEntry('Three A Side', { form: 'matched', sideSize: 3 }),
      poolEntry('Sock Toss'),
    ];
    const state = plugin.init(roster(), ctxAt(setupWith(pool))) as ChallengesState;
    // Only red has three, and no other team has three: everyone gets the solo one.
    for (const challenge of Object.values(state.challenges)) expect(challenge.pos).toBe(1);
  });

  it('leaves out a player with nothing playable', () => {
    const pool = [poolEntry('Two A Side', { form: 'matched', sideSize: 2 })];
    const lonely = {
      players: [player('a1', 'a'), player('a2', 'a'), player('b1', 'b')],
      teams: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    const state = plugin.init(lonely, ctxAt(setupWith(pool))) as ChallengesState;
    expect(Object.keys(state.challenges)).toEqual([]);
  });

  it('deals a late joiner at once, and nothing new to someone returning', () => {
    const pool = SAMPLE.slice(0, 10).map((name) => poolEntry(name));
    const setup = setupWith(pool);
    const base = roster();
    let state = plugin.init(base, ctxAt(setup)) as ChallengesState;
    const late = player('late', 'blue', { joinedLate: true });
    const withLate = { ...base, players: [...base.players, late] };
    state = plugin.addPlayer(state, late, withLate, ctxAt(setup));
    expect(state.challenges.late).toBeDefined();
    const again = plugin.addPlayer(state, late, withLate, ctxAt(setup));
    expect(again.challenges.late).toBe(state.challenges.late);
  });

  it('holds nothing for players who are not playing', () => {
    const pool = SAMPLE.slice(0, 10).map((name) => poolEntry(name));
    const state = plugin.init(
      roster({ g2: { left: true, leftReason: 'host' } }),
      ctxAt(setupWith(pool)),
    ) as ChallengesState;
    expect(state.challenges.g2).toBeUndefined();
  });
});
