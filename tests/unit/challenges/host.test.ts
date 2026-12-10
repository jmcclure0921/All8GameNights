// Host overrides: everything for anyone, logged; the player-first rule for a playing host;
// "Needs you" with due times; last call.
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../../supabase/functions/_shared/events/types.ts';
import {
  act,
  as,
  ctxAt,
  give,
  host,
  plugin,
  poolEntry,
  refused,
  roster,
  started,
  T0,
} from './builders';

const pool = () => [
  poolEntry('Sock Toss', { timeLimitSeconds: 30 }),
  poolEntry('Mirror Match', { form: 'matched', sideSize: 1 }),
  poolEntry('Coin Spin Count'),
];

function game(changes = {}) {
  const theRoster = roster(changes);
  const { state, setup } = started(pool(), { roster: theRoster });
  let next = give(state, setup, 'r1', 0);
  next = give(next, setup, 'b1', 1);
  next = {
    ...next,
    challenges: {
      ...next.challenges,
      b1: { ...next.challenges.b1, oppTeam: 'green', opponents: ['g1'] },
    },
  };
  return { state: next, setup, roster: theRoster };
}

describe('host overrides', () => {
  it('runs and records a challenge for a player without a phone, logging each step', () => {
    const { state, setup, roster } = game({ r1: { hasDevice: false } });
    let next = act(state, setup, roster, host, 'start', { holder: 'r1' });
    next = act(next, setup, roster, host, 'done', { holder: 'r1' }, 9000);
    next = act(next, setup, roster, host, 'outcome', { holder: 'r1', passed: true }, 9500);
    expect(next.challenges.r1.result).toMatchObject({ passed: true, ms: 9000, byHost: true });
    expect(next.log.map((line) => line.what)).toEqual(['started', 'stopped', 'pass', 'outcome']);
    expect(next.challenges.r1.undo).toBeNull();
    expect(refused(() => act(next, setup, roster, host, 'undo', { holder: 'r1' }))).toMatch(
      /directly/,
    );
  });

  it('pauses and resumes with the time left; Done waits while paused', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, host, 'pause', { holder: 'r1' }, 10_000);
    expect(next.challenges.r1.clock?.leftMs).toBe(20_000);
    expect(refused(() => act(next, setup, roster, as('r1'), 'done', null, 11_000))).toBe(
      'The clock is paused.',
    );
    next = act(next, setup, roster, host, 'resume', { holder: 'r1' }, 60_000);
    expect(next.challenges.r1.clock?.deadline).toBe(T0 + 80_000);
  });

  it('records without a clock, changes a result, resets, and sets a time limit', () => {
    const { state, setup, roster } = game();
    let next = act(state, setup, roster, host, 'setTimeLimit', { holder: 'r1', seconds: 45 });
    expect(next.challenges.r1.timeLimitMs).toBe(45_000);
    next = act(next, setup, roster, host, 'setResult', { holder: 'r1', passed: true });
    expect(next.challenges.r1.result).toMatchObject({ passed: true, byHost: true, ms: 0 });
    next = act(next, setup, roster, host, 'setResult', { holder: 'r1', passed: false });
    expect(next.challenges.r1.result?.passed).toBe(false);
    expect(next.log.at(-1)).toMatchObject({ what: 'resultChanged', detail: 'fail' });
    next = act(next, setup, roster, host, 'reset', { holder: 'r1' });
    expect(next.challenges.r1).toMatchObject({ phase: 'waiting', result: null, played: [] });
    expect(refused(() => act(next, setup, roster, as('r1'), 'reset', { holder: 'r1' }))).toBe(
      'Only the host can do that.',
    );
  });

  it('redraws or picks opponents from any other team, never the holder’s own', () => {
    const { state, setup, roster } = game();
    const picked = act(state, setup, roster, host, 'setOpponents', {
      holder: 'b1',
      opponents: ['r2'],
    });
    expect(picked.challenges.b1).toMatchObject({ oppTeam: 'red', opponents: ['r2'] });
    expect(() =>
      act(state, setup, roster, host, 'setOpponents', { holder: 'b1', opponents: ['b2'] }),
    ).toThrow('Opponents come from another team.');
    const redrawn = act(state, setup, roster, host, 'redrawOpponents', { holder: 'b1' });
    expect(redrawn.challenges.b1.oppTeam).not.toBe('blue');
  });

  it('replaces an unstarted challenge with a newly dealt one', () => {
    const { state, setup, roster } = game();
    const next = act(state, setup, roster, host, 'replace', { holder: 'r1' });
    expect(next.challenges.r1.itemId).not.toBe(state.challenges.r1.itemId);
    expect(next.log.at(-1)).toMatchObject({ what: 'replaced' });
  });

  it('treats a playing host’s own taps as a player’s: undo, no log line', () => {
    const { state, setup, roster } = game();
    const playingHost: Actor = { role: 'host', participantId: 'r1' };
    let next = act(state, setup, roster, playingHost, 'start', { holder: 'r1' });
    expect(next.log).toEqual([]);
    expect(next.challenges.r1.undo?.by).toBe('r1');
    next = act(next, setup, roster, playingHost, 'undo', { holder: 'r1' }, 2000);
    expect(next.challenges.r1.phase).toBe('waiting');
    // Someone else's challenge is an override.
    const other = act(state, setup, roster, playingHost, 'setResult', {
      holder: 'b1',
      passed: true,
    });
    expect(other.log.at(-1)).toMatchObject({ type: 'host', holder: 'b1' });
  });

  it('lists what needs the host, each when due', () => {
    const { state, setup, roster } = game({ g2: { hasDevice: false } });
    let next = act(state, setup, roster, as('r1'), 'start');
    next = act(next, setup, roster, as('r1'), 'done', null, 5000);
    const needs = plugin.view(next, host, roster, ctxAt(setup)).host!.needsYou;
    expect(needs).toContainEqual({ kind: 'noResult', holder: 'r1', due: T0 + 65_000 });
    expect(needs).toContainEqual({ kind: 'noPhone', holder: 'g2', due: 0 });
    next = act(next, setup, roster, as('b1'), 'ready', { ready: true }, 6000);
    const later = plugin.view(next, host, roster, ctxAt(setup)).host!.needsYou;
    expect(later).toContainEqual({ kind: 'waiting', holder: 'b1', due: T0 + 126_000 });
    expect(plugin.view(next, as('r2'), roster, ctxAt(setup)).host).toBeUndefined();
  });

  it('calls everyone still to play during last call only', () => {
    const { state, setup, roster } = game();
    expect(plugin.attention!(state, roster)).toBeNull();
    let next = act(state, setup, roster, host, 'lastCall', { on: true });
    next = act(next, setup, roster, host, 'setResult', { holder: 'r1', passed: true });
    const attention = plugin.attention!(next, roster);
    expect(attention?.message).toBe('Last call: play your challenge now');
    expect(attention?.participantIds).not.toContain('r1');
    expect(attention?.participantIds).toContain('b1');
  });
});
