import { describe, expect, it } from 'vitest';
import {
  practice,
  type PracticeConfig,
} from '../../supabase/functions/_shared/events/_practice/index.ts';
import { hostDecides } from '../../supabase/functions/_shared/events/host-decides/index.ts';
import { fileIdsIn, fileKind, replaceFileMarkers } from '../../supabase/functions/_shared/files.ts';
import type { Actor, Roster } from '../../supabase/functions/_shared/events/types.ts';

const host: Actor = { role: 'host', participantId: null };
const player = (participantId: string) => ({
  participantId,
  displayName: participantId.toUpperCase(),
  teamId: null,
  joinedLate: false,
  hasDevice: true,
  left: false,
});
const roster: Roster = { players: [player('a'), player('b'), player('c')], teams: [] };
const now = new Date('2026-01-01T20:00:00Z');
const ctx = <C>(config: C) => ({ config, setup: null, now, random: () => 0.5 });

describe('host-decides', () => {
  it('takes teams as entrants when there are any, otherwise players', () => {
    const players = hostDecides.init(roster, ctx(null)) as { entrants: { id: string }[] };
    expect(players.entrants.map((entrant) => entrant.id)).toEqual(['a', 'b', 'c']);
    const teams = hostDecides.init(
      {
        players: roster.players,
        teams: [
          { id: 't1', name: 'Owls' },
          { id: 't2', name: 'Cats' },
        ],
      },
      ctx(null),
    ) as { entrants: { id: string; name: string }[] };
    expect(teams.entrants).toEqual([
      { id: 't1', name: 'Owls' },
      { id: 't2', name: 'Cats' },
    ]);
  });

  it('lets only the host order every entrant once, and needs an order to finish', () => {
    const state = hostDecides.init(roster, ctx(null));
    expect(() => hostDecides.results(state, roster, ctx(null))).toThrow(/order/);
    expect(() =>
      hostDecides.reduce(
        state,
        { type: 'decide', payload: { order: [['a']] } },
        host,
        roster,
        ctx(null),
      ),
    ).toThrow();
    expect(() =>
      hostDecides.reduce(
        state,
        {
          type: 'decide',
          payload: {
            order: [
              ['a', 'a'],
              ['b', 'c'],
            ],
          },
        },
        host,
        roster,
        ctx(null),
      ),
    ).toThrow();
    expect(() =>
      hostDecides.reduce(
        state,
        { type: 'decide', payload: { order: [['a'], ['b'], ['c']] } },
        { role: 'player', participantId: 'a' },
        roster,
        ctx(null),
      ),
    ).toThrow(/host/);
    const decided = hostDecides.reduce(
      state,
      { type: 'decide', payload: { order: [['b'], ['a', 'c']] } },
      host,
      roster,
      ctx(null),
    );
    expect(hostDecides.results(decided as never, roster, ctx(null))).toEqual({
      players: {},
      order: [['b'], ['a', 'c']],
    });
  });
});

describe('practice tie-breaks', () => {
  const config: PracticeConfig = {
    questions: [{ prompt: 'One?', answer: '1' }],
    secondsPerQuestion: 30,
    breakTies: true,
  };
  const state = {
    index: 0,
    deadline: now.toISOString(),
    closed: true,
    done: true,
    answers: [{ a: '1', b: '1', c: '2' }],
    joinedAt: { a: 0, b: 0, c: 0 },
  };

  it('reports a tie for first place only with breaking ties on', () => {
    expect(practice.results(state, roster, ctx(config)).unresolved).toEqual([
      { place: 1, ids: ['a', 'b'] },
    ]);
    const plain = practice.results(state, roster, ctx({ ...config, breakTies: false }));
    expect(plain.unresolved).toBeUndefined();
    expect(plain.players.a).toEqual({ points: 1, possible: 1 });
  });

  it('gives the tie-breaker’s first place one more point out of one more possible', () => {
    const settled = practice.results(state, roster, ctx(config), [
      { ids: ['a', 'b'], order: [['b'], ['a']] },
    ]);
    expect(settled.unresolved).toBeUndefined();
    expect(settled.players).toEqual({
      a: { points: 1, possible: 2 },
      b: { points: 2, possible: 2 },
      c: { points: 0, possible: 1 },
    });
    const stood = practice.results(state, roster, ctx(config), [
      { ids: ['a', 'b'], order: [['a', 'b']] },
    ]);
    expect(stood.players.a.points).toBe(1);
    expect(stood.players.b.points).toBe(1);
  });

  it('keeps a library question’s picture with that question only', () => {
    const view = practice.view(
      { ...state, closed: false, done: false, answers: [{}] },
      host,
      roster,
      {
        config: { questions: [], secondsPerQuestion: 30, fromLibrary: true },
        setup: {
          itemIds: ['x'],
          questions: [{ prompt: 'Pic?', answer: 'p', image: { $file: 'f' } }],
          fromLibrary: true,
        },
        now,
        random: () => 0.5,
      },
    );
    expect(view.image).toEqual({ $file: 'f' });
  });
});

describe('file markers', () => {
  it('finds and replaces only exact markers', () => {
    const value = {
      image: { $file: 'one' },
      list: [{ $file: 'two' }, { $file: 'x', other: true }],
      text: '$file',
    };
    expect([...fileIdsIn(value)].sort()).toEqual(['one', 'two']);
    expect(replaceFileMarkers(value, new Map([['one', '/storage/v1/a']]))).toEqual({
      image: { fileId: 'one', url: '/storage/v1/a' },
      list: [
        { fileId: 'two', url: null },
        { $file: 'x', other: true },
      ],
      text: '$file',
    });
  });

  it('limits size by kind and refuses other types', () => {
    expect(fileKind('image/png', 5 * 1024 * 1024)).toBe('image');
    expect(() => fileKind('image/png', 5 * 1024 * 1024 + 1)).toThrow(/at most 5 MB/);
    expect(fileKind('audio/mpeg', 10 * 1024 * 1024)).toBe('audio');
    expect(fileKind('video/mp4', 50 * 1024 * 1024)).toBe('video');
    expect(() => fileKind('video/mp4', 50 * 1024 * 1024 + 1)).toThrow();
    expect(() => fileKind('application/pdf', 10)).toThrow();
  });
});
