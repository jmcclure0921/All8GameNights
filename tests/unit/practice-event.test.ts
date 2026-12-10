import { describe, expect, it } from 'vitest';
import {
  practice,
  practiceTeam,
  type PracticeConfig,
  type PracticeState,
} from '../../supabase/functions/_shared/events/_practice/index.ts';
import type { Actor, Roster } from '../../supabase/functions/_shared/events/types.ts';

const config: PracticeConfig = {
  questions: [
    { prompt: 'Two plus two?', answer: '4' },
    { prompt: 'Capital of France?', answer: 'Paris' },
  ],
  secondsPerQuestion: 30,
};

const start = new Date('2026-01-01T20:00:00Z');
const ctx = (now = start) => ({ config, setup: null, now, random: () => 0.5 });
const host: Actor = { role: 'host', participantId: null };
const system: Actor = { role: 'system' };
const as = (participantId: string): Actor => ({ role: 'player', participantId });
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);

function player(participantId: string, extra: Partial<Roster['players'][number]> = {}) {
  return {
    participantId,
    displayName: participantId.toUpperCase(),
    teamId: null,
    joinedLate: false,
    hasDevice: true,
    left: false,
    ...extra,
  };
}

const roster: Roster = { players: [player('a'), player('b'), player('c')], teams: [] };

function answer(state: PracticeState, id: string, text: string, now = start, inRoster = roster) {
  return practice.reduce(
    state,
    { type: 'answer', payload: { text } },
    as(id),
    inRoster,
    ctx(now),
  ) as PracticeState;
}

function init(inRoster = roster) {
  return practice.init(inRoster, ctx()) as PracticeState;
}

describe('practice event rules', () => {
  it('validates options and falls back to defaults', () => {
    expect(practice.validateConfig(undefined)).toEqual(practice.defaultConfig);
    expect(practice.validateConfig({ questions: [{ prompt: ' Q ', answer: ' A ' }] })).toEqual({
      questions: [{ prompt: 'Q', answer: 'A' }],
      secondsPerQuestion: 30,
    });
    expect(() => practice.validateConfig({ questions: [] })).toThrow(/between 1 and 20/);
    expect(() => practice.validateConfig({ secondsPerQuestion: 0 })).toThrow(/1 to 600/);
    expect(() => practice.validateConfig({ questions: [{ prompt: '', answer: 'x' }] })).toThrow();
  });

  it('opens the first question with a deadline the engine wakes for', () => {
    const state = init();
    expect(state).toMatchObject({ index: 0, closed: false, done: false });
    expect(practice.wakeAt?.(state)?.toISOString()).toBe(later(30).toISOString());
  });

  it('keeps answers private: the host sees all, a player their own, others who answered', () => {
    const state = answer(init(), 'a', 'four');
    const hostView = practice.view(state, host, roster, ctx());
    expect(hostView).toMatchObject({ role: 'host', answers: { a: 'four' }, correct: '4' });
    const own = practice.view(state, as('a'), roster, ctx());
    expect(own).toMatchObject({ role: 'player', myAnswer: 'four', correct: null });
    expect(own).not.toHaveProperty('answers');
    const other = practice.view(state, as('b'), roster, ctx());
    expect(JSON.stringify(other)).not.toContain('four');
    const viewer = practice.view(state, { role: 'viewer', participantId: null }, roster, ctx());
    expect(viewer).toMatchObject({ role: 'viewer', answeredIds: ['a'], correct: null });
    expect(JSON.stringify(viewer)).not.toContain('four');
    expect(practice.broadcast?.(state, roster)).toEqual({
      index: 0,
      answeredIds: ['a'],
      closed: false,
      done: false,
    });
  });

  it('closes when everyone who can answer has, skipping phoneless and departed players', () => {
    const mixed: Roster = {
      players: [player('a'), player('b', { hasDevice: false }), player('c', { left: true })],
      teams: [],
    };
    const state = answer(init(mixed), 'a', '4', start, mixed);
    expect(state.closed).toBe(true);
    expect(practice.wakeAt?.(state)).toBeNull();
    expect(practice.attention?.(state, mixed)).toBeNull();
  });

  it('refuses answers after the deadline and from people not playing', () => {
    const state = init();
    expect(() => answer(state, 'a', '4', later(31))).toThrow(/closed/);
    expect(() => answer(state, 'z', '4')).toThrow(/Only players/);
    expect(() =>
      practice.reduce(
        state,
        { type: 'answer', payload: { text: '4' } },
        { role: 'viewer', participantId: 'a' },
        roster,
        ctx(),
      ),
    ).toThrow(/Only players/);
    expect(() => answer(state, 'a', '')).toThrow(/1 to 60/);
  });

  it('applies @wake only once the deadline has passed, idempotently', () => {
    const state = init();
    const early = practice.reduce(
      state,
      { type: '@wake', payload: null },
      system,
      roster,
      ctx(later(10)),
    );
    expect(early).toBe(state);
    const woken = practice.reduce(
      state,
      { type: '@wake', payload: null },
      system,
      roster,
      ctx(later(30)),
    ) as PracticeState;
    expect(woken.closed).toBe(true);
    const again = practice.reduce(
      woken,
      { type: '@wake', payload: null },
      system,
      roster,
      ctx(later(40)),
    );
    expect(again).toEqual(woken);
    expect(() =>
      practice.reduce(state, { type: '@wake', payload: null }, host, roster, ctx(later(40))),
    ).toThrow(/Not allowed/);
  });

  it('lets only the host close and move on, and refuses finishing mid-question', () => {
    let state = init();
    expect(() =>
      practice.reduce(state, { type: 'close', payload: null }, as('a'), roster, ctx()),
    ).toThrow();
    expect(() =>
      practice.reduce(state, { type: 'next', payload: null }, host, roster, ctx()),
    ).toThrow(/Close/);
    expect(() => practice.results(state, roster, ctx())).toThrow(/Close the current question/);
    state = practice.reduce(
      state,
      { type: 'close', payload: null },
      host,
      roster,
      ctx(),
    ) as PracticeState;
    expect(practice.reduce(state, { type: 'close', payload: null }, host, roster, ctx())).toBe(
      state,
    );
    state = practice.reduce(
      state,
      { type: 'next', payload: null },
      host,
      roster,
      ctx(later(5)),
    ) as PracticeState;
    expect(state).toMatchObject({ index: 1, closed: false, deadline: later(35).toISOString() });
    state = practice.reduce(
      state,
      { type: 'close', payload: null },
      host,
      roster,
      ctx(),
    ) as PracticeState;
    state = practice.reduce(
      state,
      { type: 'next', payload: null },
      host,
      roster,
      ctx(),
    ) as PracticeState;
    expect(state.done).toBe(true);
    expect(() =>
      practice.reduce(state, { type: 'next', payload: null }, host, roster, ctx()),
    ).toThrow(/over/);
  });

  it('scores one point per correct answer, with possible counting questions since joining', () => {
    let state = answer(init(), 'a', ' four ');
    state = answer(state, 'b', '4');
    state = practice.reduce(
      state,
      { type: 'close', payload: null },
      host,
      roster,
      ctx(),
    ) as PracticeState;
    state = practice.reduce(
      state,
      { type: 'next', payload: null },
      host,
      roster,
      ctx(),
    ) as PracticeState;
    const late = player('d', { joinedLate: true });
    const withLate: Roster = { players: [...roster.players, late], teams: [] };
    state = practice.addPlayer(state, late, withLate, ctx()) as PracticeState;
    expect(practice.addPlayer(state, late, withLate, ctx())).toBe(state);
    state = answer(state, 'a', 'PARIS', start, withLate);
    state = answer(state, 'd', 'paris', start, withLate);
    state = practice.reduce(
      state,
      { type: 'close', payload: null },
      host,
      withLate,
      ctx(),
    ) as PracticeState;
    const results = practice.results(state, withLate, ctx());
    expect(results.players).toEqual({
      a: { points: 1, possible: 2 },
      b: { points: 1, possible: 2 },
      c: { points: 0, possible: 2 },
      d: { points: 1, possible: 1 },
    });
  });

  it('closes an open question when the last player still to answer leaves', () => {
    let state = answer(init(), 'a', '4');
    state = answer(state, 'b', '4');
    const departed: Roster = {
      players: roster.players.map((entry) =>
        entry.participantId === 'c' ? { ...entry, left: true } : entry,
      ),
      teams: [],
    };
    expect((practice.removePlayer(state, 'c', departed, ctx()) as PracticeState).closed).toBe(true);
  });
  it('leaves phoneless players out of the results, so they get no score entry', () => {
    const phoneless: Roster = {
      players: [...roster.players, player('p', { hasDevice: false })],
      teams: [],
    };
    let state = init(phoneless);
    for (const id of ['a', 'b', 'c']) state = answer(state, id, '4', start, phoneless);
    const results = practice.results(state, phoneless, ctx());
    expect(Object.keys(results.players).sort()).toEqual(['a', 'b', 'c']);
  });

  it('warns before finishing while someone with a phone has not answered anything', () => {
    let state = answer(init(), 'a', '4');
    state = practice.reduce(
      state,
      { type: 'close', payload: null },
      host,
      roster,
      ctx(),
    ) as PracticeState;
    expect(practice.finishWarning?.(state, roster)).toBe('B, C have not answered any question.');
    state = answer(init(), 'a', '4');
    state = answer(state, 'b', '4');
    state = answer(state, 'c', '4');
    expect(practice.finishWarning?.(state, roster)).toBeNull();
  });

  it('lets a player who went away answer again when they come back', () => {
    const away: Roster = {
      players: roster.players.map((entry) =>
        entry.participantId === 'c' ? { ...entry, left: true, leftReason: 'away' as const } : entry,
      ),
      teams: [],
    };
    let state = practice.removePlayer(init(), 'c', away, ctx()) as PracticeState;
    state = practice.returnPlayer!(state, 'c', roster, ctx()) as PracticeState;
    state = answer(state, 'c', '4');
    expect(state.answers[0].c).toBe('4');
  });
});

describe('practice event, team form', () => {
  const teams: Roster = {
    players: [
      player('a', { teamId: 't1' }),
      player('b', { teamId: 't1' }),
      player('c', { teamId: 't2' }),
      player('d', { teamId: 't2', hasDevice: false }),
    ],
    teams: [
      { id: 't1', name: 'Red' },
      { id: 't2', name: 'Blue' },
    ],
  };

  it('declares a team event whose host may not play', () => {
    expect(practiceTeam).toMatchObject({
      key: 'practice-team',
      kind: 'team',
      hostCanPlay: false,
      minTeams: 2,
    });
  });

  it('scores a question for a team when any member is right and gives members the team score', () => {
    let state = practiceTeam.init(teams, ctx()) as PracticeState;
    const act = (id: string, text: string) =>
      (state = practiceTeam.reduce(
        state,
        { type: 'answer', payload: { text } },
        as(id),
        teams,
        ctx(),
      ) as PracticeState);
    act('a', 'wrong');
    act('b', '4');
    act('c', 'wrong');
    expect(state.closed).toBe(true);
    const results = practiceTeam.results(state, teams, ctx());
    expect(results.teams).toEqual({ t1: 1, t2: 0 });
    expect(results.teamLabels).toEqual({ t1: '1 of 1', t2: '0 of 1' });
    expect(results.players).toEqual({
      a: { points: 1, possible: 1 },
      b: { points: 1, possible: 1 },
      c: { points: 0, possible: 1 },
      d: { points: 0, possible: 1 },
    });
  });
});

describe('practice setup and library', () => {
  const entry = (id: string, prompt: string, answer: string, extra = {}) => ({
    id,
    item: { prompt, answer },
    used: false,
    archived: false,
    usage: [],
    ...extra,
  });
  const library = [
    entry('q1', 'Largest planet?', 'Jupiter'),
    entry('q2', 'Old question?', 'x', { archived: true }),
  ];
  const setupContext = {
    phase: 'save' as const,
    random: () => 0.5,
    library: {
      list: async () => library,
      get: async (ids: string[]) => library.filter((item) => ids.includes(item.id)),
    },
  };

  it('copies picked questions, drops archived ones, and requires a pick when asked to', async () => {
    const setup = practice.setup!;
    const initial = setup.initial({ ...config, questions: [], fromLibrary: true });
    expect(setup.incomplete(initial)).toBe('Pick at least one question from the library.');
    const saved = await setup.validate({ ...initial, itemIds: ['q1', 'q2'] }, setupContext);
    expect(saved.setup).toEqual({
      itemIds: ['q1'],
      questions: [{ prompt: 'Largest planet?', answer: 'Jupiter' }],
      fromLibrary: true,
    });
    expect(saved.changes).toEqual(['A question no longer in the library was dropped.']);
    expect(setup.incomplete(saved.setup)).toBeNull();
    expect(setup.incomplete(setup.initial(config))).toBeNull();
  });

  it('refuses duplicate questions and answer changes to used ones', () => {
    const rules = practice.library!;
    expect(() =>
      rules.validateItem({ prompt: 'largest PLANET?', answer: 'J' }, { existing: library }),
    ).toThrow('already in the library');
    expect(() => rules.validateItem({ prompt: '', answer: 'x' }, { existing: [] })).toThrow();
    const used = entry('q1', 'Largest planet?', 'Jupiter', { used: true });
    expect(() =>
      rules.validateItem(
        { prompt: 'Largest planet?', answer: 'Saturn' },
        { existing: library, previous: used },
      ),
    ).toThrow('cannot change');
    expect(
      rules.validateItem(
        { prompt: 'Largest planet of all?', answer: 'Jupiter' },
        { existing: library, previous: used },
      ),
    ).toEqual({ prompt: 'Largest planet of all?', answer: 'Jupiter' });
  });

  it('plays the options’ questions then the picked ones, and reports the items reached', () => {
    const picked = {
      itemIds: ['q1'],
      questions: [{ prompt: 'Largest planet?', answer: 'Jupiter' }],
      fromLibrary: false,
    };
    const withSetup = { config, setup: picked, now: start, random: () => 0.5 };
    const state = practice.init(roster, withSetup) as PracticeState;
    expect(practice.usedItemIds!(state)).toEqual([]);
    const third = { ...state, index: 2, closed: true };
    expect(practice.view(third, host, roster, withSetup)).toMatchObject({
      total: 3,
      prompt: 'Largest planet?',
    });
    expect(practice.usedItemIds!(third)).toEqual(['q1']);
    expect(practice.results(third, roster, withSetup).usedItemIds).toEqual(['q1']);
    const empty = {
      config: { ...config, questions: [] },
      setup: null,
      now: start,
      random: () => 0.5,
    };
    expect(() => practice.init(roster, empty)).toThrow('Pick at least one question');
  });
});
