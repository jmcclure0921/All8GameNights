// Matched challenges: sides, who starts and stops, answers, disagreement, replacements.
import { describe, expect, it } from 'vitest';
import type { ChallengesState } from '../../../supabase/functions/_shared/events/challenges/types.ts';
import { drawOpponents } from '../../../supabase/functions/_shared/events/challenges/deal.ts';
import { plugin } from './builders';
import { act, as, ctxAt, give, host, poolEntry, refused, roster, started } from './builders';

const pool = () => [
  poolEntry('Two A Side', { form: 'matched', sideSize: 2 }),
  poolEntry('Mirror Match', { form: 'matched', sideSize: 1 }),
  poolEntry('Best Of Three', { form: 'matched', sideSize: 1, attempts: 3, passesNeeded: 2 }),
  poolEntry('Sock Toss'),
];

/** r1 (red, three players) holds a 2v2 against blue (b1, b2). */
function twoAside() {
  const { state, setup, roster: theRoster } = started(pool(), { roster: roster() });
  let next = give(state, setup, 'r1', 0);
  next = {
    ...next,
    challenges: {
      ...next.challenges,
      r1: { ...next.challenges.r1, oppTeam: 'blue', opponents: ['b1', 'b2'] },
    },
  };
  return { state: next, setup, roster: theRoster };
}

function oneAside(pos = 1) {
  const { state, setup, roster: theRoster } = started(pool(), { roster: roster() });
  let next = give(state, setup, 'r1', pos);
  next = {
    ...next,
    challenges: {
      ...next.challenges,
      r1: { ...next.challenges.r1, oppTeam: 'green', opponents: ['g1'], readyAt: null },
    },
  };
  return { state: next, setup, roster: theRoster };
}

describe('sides', () => {
  it('lets the holder choose partners and the opponents’ team change its players', () => {
    const { state, setup, roster } = twoAside();
    expect(
      refused(() => act(state, setup, roster, as('r1'), 'setPartners', { partners: ['b1'] })),
    ).toMatch(/Choose 1 teammate/);
    let next = act(state, setup, roster, as('r1'), 'setPartners', { partners: ['r3'] });
    expect(next.challenges.r1.partners).toEqual(['r3']);
    expect(
      refused(() =>
        act(next, setup, roster, as('g1'), 'setOpponents', {
          holder: 'r1',
          opponents: ['g1', 'g2'],
        }),
      ),
    ).toBe('That is not yours to do.');
    next = act(next, setup, roster, as('r1'), 'ready', { ready: true }, 1000);
    expect(next.challenges.r1.readyAt).not.toBeNull();
    // Any change to the sides clears Ready.
    next = act(next, setup, roster, as('b2'), 'setOpponents', {
      holder: 'r1',
      opponents: ['b2', 'b1'],
    });
    expect(next.challenges.r1.readyAt).toBeNull();
  });

  it('does not mark ready with sides not full', () => {
    const { state, setup, roster } = twoAside();
    expect(refused(() => act(state, setup, roster, as('r1'), 'ready', { ready: true }))).toBe(
      'Both sides must be full first.',
    );
  });

  it('lets only an opponent start; anyone on either side stops', () => {
    const { state, setup, roster } = twoAside();
    let next = act(state, setup, roster, as('r1'), 'setPartners', { partners: ['r2'] });
    expect(refused(() => act(next, setup, roster, as('b1'), 'start', { holder: 'r1' }))).toBe(
      'The holder has not said they are ready.',
    );
    next = act(next, setup, roster, as('r1'), 'ready', { ready: true });
    expect(refused(() => act(next, setup, roster, as('r1'), 'start'))).toBe(
      'That is not yours to do.',
    );
    expect(refused(() => act(next, setup, roster, as('r2'), 'start', { holder: 'r1' }))).toBe(
      'That is not yours to do.',
    );
    next = act(next, setup, roster, as('b2'), 'start', { holder: 'r1' });
    expect(next.challenges.r1.phase).toBe('running');
    expect(refused(() => act(next, setup, roster, as('r3'), 'done', { holder: 'r1' }))).toBe(
      'That is not yours to do.',
    );
    expect(
      act(next, setup, roster, as('r2'), 'done', { holder: 'r1' }, 5000).challenges.r1.phase,
    ).toBe('stopped');
    expect(
      act(next, setup, roster, as('b1'), 'done', { holder: 'r1' }, 5000).challenges.r1.phase,
    ).toBe('stopped');
  });

  it('marks ready when the host starts with full sides', () => {
    const { state, setup, roster } = oneAside();
    const next = act(state, setup, roster, host, 'start', { holder: 'r1' });
    expect(next.challenges.r1.phase).toBe('running');
    expect(next.challenges.r1.readyAt).not.toBeNull();
  });
});

describe('answers', () => {
  function stopped() {
    const { state, setup, roster } = oneAside();
    let next = act(state, setup, roster, as('r1'), 'ready', { ready: true });
    next = act(next, setup, roster, as('g1'), 'start', { holder: 'r1' });
    next = act(next, setup, roster, as('g1'), 'done', { holder: 'r1' }, 10_000);
    return { state: next, setup, roster };
  }

  it('records a pass when holder and opponent agree the holder won', () => {
    const { state, setup, roster } = stopped();
    let next = act(
      state,
      setup,
      roster,
      as('r1'),
      'answer',
      { holder: 'r1', winner: 'holder' },
      11_000,
    );
    expect(next.challenges.r1.result).toBeNull();
    next = act(next, setup, roster, as('g1'), 'answer', { holder: 'r1', winner: 'holder' }, 12_000);
    expect(next.challenges.r1.result).toMatchObject({ passed: true, ms: 10_000 });
  });

  it.each([
    ['opponents', false],
    ['draw', false],
  ] as const)('records a fail when both say %s', (winner, passed) => {
    const { state, setup, roster } = stopped();
    let next = act(state, setup, roster, as('g1'), 'answer', { holder: 'r1', winner });
    next = act(next, setup, roster, as('r1'), 'answer', { holder: 'r1', winner });
    expect(next.challenges.r1.result?.passed).toBe(passed);
  });

  it('puts differing answers to the host, who settles them', () => {
    const { state, setup, roster } = stopped();
    let next = act(state, setup, roster, as('r1'), 'answer', { holder: 'r1', winner: 'holder' });
    next = act(next, setup, roster, as('g1'), 'answer', { holder: 'r1', winner: 'draw' }, 11_000);
    expect(next.challenges.r1.phase).toBe('disputed');
    expect(
      refused(() => act(next, setup, roster, as('r1'), 'answer', { holder: 'r1', winner: 'draw' })),
    ).toMatch(/host will settle/);
    // The answer can be withdrawn by its author within fifteen seconds.
    const withdrawn = act(next, setup, roster, as('g1'), 'undo', { holder: 'r1' }, 20_000);
    expect(withdrawn.challenges.r1.phase).toBe('stopped');
    expect(Object.keys(withdrawn.challenges.r1.answers)).toEqual(['r1']);
    const settled = act(
      next,
      setup,
      roster,
      host,
      'outcome',
      { holder: 'r1', passed: false },
      30_000,
    );
    expect(settled.challenges.r1.result).toMatchObject({ passed: false, byHost: true });
    expect(settled.log.at(-1)).toMatchObject({ type: 'host', what: 'settled' });
  });

  it('only lets the holder and opponents answer', () => {
    const { state, setup, roster } = stopped();
    expect(
      refused(() =>
        act(state, setup, roster, as('g2'), 'answer', { holder: 'r1', winner: 'holder' }),
      ),
    ).toBe('That is not yours to do.');
  });

  it('plays a best of three game by game', () => {
    const { state, setup, roster } = oneAside(2);
    let next = act(state, setup, roster, as('r1'), 'ready', { ready: true });
    for (let game = 0; game < 2; game += 1) {
      const at = game * 100_000;
      next = act(next, setup, roster, as('g1'), 'start', { holder: 'r1' }, at);
      next = act(next, setup, roster, as('r1'), 'done', null, at + 5000);
      next = act(next, setup, roster, as('r1'), 'answer', { winner: 'holder' }, at + 6000);
      next = act(
        next,
        setup,
        roster,
        as('g1'),
        'answer',
        { holder: 'r1', winner: 'holder' },
        at + 7000,
      );
    }
    expect(next.challenges.r1.result).toMatchObject({ passed: true, ms: 10_000 });
  });

  it('ends a matched challenge as a pass only with an opponent’s agreement', () => {
    const { state, setup, roster } = oneAside(2);
    let next = act(state, setup, roster, as('r1'), 'ready', { ready: true });
    next = act(next, setup, roster, as('g1'), 'start', { holder: 'r1' });
    next = act(next, setup, roster, as('r1'), 'end', { passed: true }, 2000);
    expect(next.challenges.r1.endPass).not.toBeNull();
    expect(next.challenges.r1.phase).toBe('running');
    const refusedEnd = act(next, setup, roster, as('g1'), 'agreeEnd', {
      holder: 'r1',
      agree: false,
    });
    expect(refusedEnd.challenges.r1.endPass).toBeNull();
    const agreed = act(
      next,
      setup,
      roster,
      as('g1'),
      'agreeEnd',
      { holder: 'r1', agree: true },
      3000,
    );
    expect(agreed.challenges.r1.result).toMatchObject({ passed: true, early: true });
    const failed = act(next, setup, roster, as('r1'), 'end', { passed: false }, 3000);
    expect(failed.challenges.r1.result).toMatchObject({ passed: false, early: true });
  });
});

describe('replacements', () => {
  it('replaces an opponent who leaves before the clock starts, and drops a partner', () => {
    const { state, setup, roster: theRoster } = twoAside();
    let next = act(state, setup, theRoster, as('r1'), 'setPartners', { partners: ['r2'] });
    const left = {
      ...theRoster,
      players: theRoster.players.map((one) =>
        one.participantId === 'b1' || one.participantId === 'r2'
          ? { ...one, left: true, leftReason: 'away' as const }
          : one,
      ),
    };
    next = plugin.removePlayer(next, 'b1', left, ctxAt(setup));
    next = plugin.removePlayer(next, 'r2', left, ctxAt(setup));
    // Blue cannot field two any more, so green is drawn.
    expect(next.challenges.r1.oppTeam).toBe('green');
    expect(next.challenges.r1.opponents.sort()).toEqual(['g1', 'g2']);
    expect(next.challenges.r1.partners).toEqual([]);
  });

  it('flags a challenge no team can oppose', () => {
    const { state, setup, roster: theRoster } = twoAside();
    const small = {
      ...theRoster,
      players: theRoster.players.map((one) =>
        ['b1', 'g1'].includes(one.participantId) ? { ...one, left: true } : one,
      ),
    };
    const next: ChallengesState = drawOpponents(state, 'r1', small, ctxAt(setup));
    expect(next.challenges.r1.opponents).toEqual([]);
    const view = plugin.view(next, host, small, ctxAt(setup));
    expect(
      view.host?.needsYou.some((entry) => entry.kind === 'unplayable' && entry.holder === 'r1'),
    ).toBe(true);
  });

  it('hides the choice when the opposing team is exactly the side', () => {
    const { state, setup, roster } = twoAside();
    // Blue has exactly two: the only valid opponents are both of them.
    expect(() =>
      act(state, setup, roster, as('b1'), 'setOpponents', { holder: 'r1', opponents: ['b1'] }),
    ).toThrow();
  });
});
