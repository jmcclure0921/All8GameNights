// Helpers every Challenges screen uses: filling in a sent challenge, names, times, states in
// words and symbols, what a person may do with a challenge, and lines for the log.
import type {
  Challenge,
  ChallengesView,
  ChallengeWire,
  LogLine,
  NeedsYou,
  StartBlock,
} from './types';

export const UNDO_MS = 15_000;

export const RULES = [
  'Everyone holds one challenge. Play it when its equipment is free.',
  'Start your clock, play, tap Done, then say whether you passed.',
  'You score for your pass, plus a bonus for how your teammates do.',
];

export function challengeOf(wire: ChallengeWire): Challenge {
  const played = wire.played ?? [];
  return {
    ...wire,
    equipment: wire.equipment ?? [],
    clock: wire.clock ?? null,
    played,
    passes: played.filter((attempt) => attempt.passed === true).length,
    result: wire.result ?? null,
    oppTeam: wire.oppTeam ?? null,
    opponents: wire.opponents ?? [],
    partners: wire.partners ?? [],
    readyAt: wire.readyAt ?? null,
    answers: wire.answers ?? {},
    endPass: wire.endPass ?? null,
    undo: wire.undo ? { ...wire.undo, authors: wire.undo.authors ?? {} } : null,
    block: wire.block ?? null,
  };
}

export function allChallenges(view: ChallengesView): Challenge[] {
  return (view.challenges ?? []).map(challengeOf);
}

export function nameOf(view: ChallengesView, id: string | null | undefined): string {
  return view.players.find((player) => player.id === id)?.name ?? 'Someone';
}

export function teamOf(view: ChallengesView, id: string | null | undefined): string | null {
  return view.players.find((player) => player.id === id)?.teamId ?? null;
}

export function teamName(view: ChallengesView, id: string | null | undefined): string {
  return view.teams.find((team) => team.id === id)?.name ?? 'A team';
}

export function equipmentName(view: ChallengesView, key: string): string {
  return view.equipment.find((unit) => unit.key === key)?.name ?? key;
}

/** "1:05" for minutes and seconds; under a minute "12.3 s". */
export function formatTime(ms: number): string {
  if (ms < 60_000) return `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Whole seconds shown on a countdown, as "0:45". */
export function formatLeft(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Time left on the clock now. */
export function leftMs(challenge: Challenge, now: number): number {
  const clock = challenge.clock;
  if (challenge.phase === 'running' && clock?.deadline != null) {
    return Math.max(0, clock.deadline - now);
  }
  if (challenge.phase === 'paused' && clock?.leftMs != null) return clock.leftMs;
  if (clock?.elapsedMs != null) return Math.max(0, challenge.timeLimitMs - clock.elapsedMs);
  return challenge.timeLimitMs;
}

/** Whether the clock has reached zero, by the server's record or the server-aligned clock. */
export function timeUp(challenge: Challenge, now: number): boolean {
  if (challenge.phase === 'running') return leftMs(challenge, now) === 0;
  return challenge.phase === 'stopped' && Boolean(challenge.clock?.timedOut);
}

export interface Status {
  word: string;
  symbol: string;
  tone: 'waiting' | 'running' | 'out' | 'passed' | 'failed' | 'quiet';
}

/** A challenge's state as a word and a symbol, so it never rests on colour alone. */
export function statusOf(challenge: Challenge, now: number): Status {
  if (challenge.phase === 'done' && challenge.result) {
    return challenge.result.passed
      ? { word: 'Passed', symbol: '✓', tone: 'passed' }
      : { word: 'Failed', symbol: '✗', tone: 'failed' };
  }
  if (timeUp(challenge, now)) return { word: 'Time ran out', symbol: '⏰', tone: 'out' };
  switch (challenge.phase) {
    case 'running':
      return { word: 'Running', symbol: '▶', tone: 'running' };
    case 'paused':
      return { word: 'Paused', symbol: '⏸', tone: 'quiet' };
    case 'stopped':
      return { word: 'Stopped, result awaited', symbol: '■', tone: 'quiet' };
    case 'disputed':
      return { word: 'Disagreement', symbol: '?', tone: 'out' };
    case 'between':
      return { word: 'Between attempts', symbol: '…', tone: 'waiting' };
    case 'withdrawn':
      return { word: 'Sitting out', symbol: '–', tone: 'quiet' };
    default:
      return { word: 'Waiting', symbol: '○', tone: 'waiting' };
  }
}

export function onSides(challenge: Challenge, id: string): boolean {
  return (
    challenge.holder === id || challenge.partners.includes(id) || challenge.opponents.includes(id)
  );
}

/** Whether a person is on this challenge's clock (its holder alone for a solo one). */
export function onClock(challenge: Challenge, id: string): boolean {
  return challenge.side === 0 ? challenge.holder === id : onSides(challenge, id);
}

export const STARTED = new Set(['running', 'paused', 'stopped', 'disputed', 'between']);

/** What a player (not the host) may do with a challenge now; mirrors the server's rules. */
export function playerCan(view: ChallengesView, challenge: Challenge, me: string, now: number) {
  const holder = challenge.holder === me;
  const opponent = challenge.opponents.includes(me);
  const teammate = teamOf(view, me) !== null && teamOf(view, me) === teamOf(view, challenge.holder);
  const matched = challenge.side > 0;
  const waiting = challenge.phase === 'waiting';
  const myAnswer = challenge.answers[me];
  const authorAt = challenge.undo?.authors[me];
  return {
    start:
      (challenge.phase === 'waiting' || challenge.phase === 'between') &&
      (matched ? opponent : holder),
    done: challenge.phase === 'running' && (matched ? onSides(challenge, me) : holder || teammate),
    outcome: !matched && holder && challenge.phase === 'stopped',
    answer: matched && (holder || opponent) && challenge.phase === 'stopped',
    end: holder && STARTED.has(challenge.phase) && challenge.phase !== 'paused',
    agreeEnd: opponent && Boolean(challenge.endPass) && STARTED.has(challenge.phase),
    partners: matched && challenge.side > 1 && holder && waiting,
    ready: matched && holder && waiting,
    opponents:
      matched &&
      waiting &&
      challenge.oppTeam !== null &&
      teamOf(view, me) === challenge.oppTeam &&
      view.players.filter((player) => player.teamId === challenge.oppTeam && !player.left).length >
        challenge.side,
    undo:
      (challenge.undo?.by === me && now - challenge.undo.at <= UNDO_MS) ||
      (Boolean(myAnswer) && now - myAnswer.at <= UNDO_MS) ||
      (authorAt !== undefined && now - authorAt <= UNDO_MS),
  };
}

/** The next moment an undo control should disappear, for re-rendering. */
export function undoEndsAt(challenge: Challenge, me: string): number | null {
  const times: number[] = [];
  if (challenge.undo?.by === me) times.push(challenge.undo.at + UNDO_MS);
  if (challenge.answers[me]) times.push(challenge.answers[me].at + UNDO_MS);
  if (challenge.undo?.authors[me] !== undefined) times.push(challenge.undo.authors[me] + UNDO_MS);
  return times.length ? Math.max(...times) : null;
}

export function blockText(view: ChallengesView, block: StartBlock | null): string | null {
  if (!block) return null;
  switch (block.kind) {
    case 'closed':
      return 'Play has not opened yet.';
    case 'equipment': {
      const who = block.holders.map((id) => nameOf(view, id)).join(' and ');
      return who
        ? `The ${equipmentName(view, block.key)} is in use by ${who}.`
        : `The ${equipmentName(view, block.key)} is unavailable.`;
    }
    case 'busy':
      return `${nameOf(view, block.participantId)} is on another clock.`;
    case 'sides':
      return 'Both sides must be chosen first.';
    case 'notReady':
      return 'Waiting for the holder to say they are ready.';
    case 'unplayable':
      return `This challenge cannot be played: ${block.reason}`;
  }
}

const LOG_WORDS: Record<string, string> = {
  pass: 'passed',
  fail: 'failed',
  started: 'clock started by the host',
  stopped: 'clock stopped by the host',
  paused: 'clock paused by the host',
  resumed: 'clock resumed by the host',
  reset: 'reset by the host',
  outcome: 'attempt recorded by the host',
  settled: 'disagreement settled by the host',
  result: 'result recorded by the host',
  resultChanged: 'result changed by the host',
  ended: 'ended by the host',
  timeLimit: 'time limit changed by the host',
  opponents: 'opponents changed by the host',
  partners: 'partners changed by the host',
  ready: 'marked ready by the host',
  replaced: 'challenge replaced by the host',
  withdrawn: 'challenge withdrawn by the host',
  swapped: 'challenge swapped by the host',
  equipmentFreed: 'equipment freed by the host',
  equipmentOff: 'marked unavailable by the host',
  equipmentCount: 'count changed by the host',
};

export function logText(view: ChallengesView, line: LogLine): string {
  const words = LOG_WORDS[line.what] ?? line.what;
  if (line.what === 'equipmentOff' || line.what === 'equipmentCount') {
    return `${line.detail ?? 'Equipment'}: ${words}`;
  }
  const who = line.holder ? nameOf(view, line.holder) : 'Everyone';
  const extra =
    line.what === 'swapped' && line.detail
      ? ` with ${nameOf(view, line.detail)}`
      : line.what === 'timeLimit' && line.detail
        ? ` to ${formatTime(Number(line.detail) * 1000)}`
        : line.detail &&
            ['outcome', 'settled', 'result', 'resultChanged', 'ended'].includes(line.what)
          ? ` (${line.detail === 'pass' ? 'pass' : 'fail'})`
          : line.what === 'equipmentFreed' && line.detail
            ? ` (${line.detail})`
            : '';
  return `${who}: ${words}${extra}`;
}

export function needsText(view: ChallengesView, entry: NeedsYou): string {
  const who = nameOf(view, entry.holder);
  switch (entry.kind) {
    case 'disputed':
      return `${who}: the two sides disagree on who won. Settle it.`;
    case 'noPhone':
      return `${who} has no phone: run their challenge from here.`;
    case 'noResult':
      return `${who}: the clock stopped over a minute ago with no result.`;
    case 'waiting':
      return `${who} has been waiting over two minutes.`;
    case 'unplayable':
      return `${who}’s challenge cannot be played${entry.detail ? `: ${entry.detail}` : ''}. Replace it.`;
    case 'noChallenge':
      return `${who} has no challenge. Deal one.`;
  }
}

export function attemptText(challenge: Challenge): string | null {
  if (challenge.attempts <= 1) return null;
  const needs =
    challenge.passesNeeded === 1
      ? 'pass any one'
      : challenge.passesNeeded === challenge.attempts
        ? 'pass all of them'
        : `pass ${challenge.passesNeeded}`;
  return `${challenge.attempts} ${challenge.side > 0 ? 'games' : 'attempts'}, ${needs}`;
}

/** "Attempt 2 of 3" while one is under way or next. */
export function attemptNumber(challenge: Challenge): string | null {
  if (challenge.attempts <= 1 || !STARTED.has(challenge.phase)) return null;
  const current =
    challenge.phase === 'between' ? challenge.played.length + 1 : challenge.played.length + 1;
  return `${challenge.side > 0 ? 'Game' : 'Attempt'} ${Math.min(current, challenge.attempts)} of ${challenge.attempts}, ${challenge.passes} passed`;
}
