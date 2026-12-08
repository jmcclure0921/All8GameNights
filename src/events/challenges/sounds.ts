// Challenges' time-up signal: an original short tone made with the Web Audio API, and a
// vibration where the phone allows. It sounds on the phones of those on a clock, and on the
// shared screen for every clock, at the moment the server-aligned clock reaches zero, without
// waiting for the server. Sound plays only once the screen has been tapped.
import { useEffect, useRef } from 'react';
import { audioContext, soundUnlocked, vibrate } from '../../lib/sound';
import { allChallenges, onClock, timeUp } from './shared';
import type { ChallengesView } from './types';

/** Three quick falling notes. */
const NOTES = [
  { frequency: 988, start: 0, length: 0.14 },
  { frequency: 784, start: 0.16, length: 0.14 },
  { frequency: 587, start: 0.32, length: 0.3 },
];

export function playTimeUp(): boolean {
  const audio = audioContext();
  if (!audio || !soundUnlocked()) return false;
  try {
    const now = audio.currentTime;
    for (const note of NOTES) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.35, now + note.start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.length);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(now + note.start);
      oscillator.stop(now + note.start + note.length + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

/** The clocks that have reached zero now, each keyed by its holder and start. */
export function clocksAtZero(
  view: ChallengesView,
  now: number,
  me: string | null,
): { key: string; holder: string }[] {
  return (
    allChallenges(view)
      .filter((challenge) => (me === null || onClock(challenge, me)) && timeUp(challenge, now))
      // A running clock's deadline is the moment a timed-out stop is recorded with.
      .map((challenge) => ({
        key: `${challenge.holder}:${challenge.phase === 'running' ? challenge.clock?.deadline : challenge.since}`,
        holder: challenge.holder,
      }))
  );
}

/**
 * Sounds (and on a phone vibrates) once for each clock that reaches zero while the screen is
 * open: every clock on the shared screen (`me` null), only one's own clocks on a phone.
 * Clocks already at zero when the screen opens are not sounded.
 */
export function useTimeUpSignal(
  view: ChallengesView,
  now: number,
  me: string | null,
  phone: boolean,
) {
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    const due = clocksAtZero(view, now, me);
    if (heard.current === null) {
      heard.current = new Set(due.map((entry) => entry.key));
      return;
    }
    const fresh = due.filter((entry) => !heard.current!.has(entry.key));
    if (fresh.length === 0) return;
    for (const entry of fresh) heard.current.add(entry.key);
    playTimeUp();
    if (phone) vibrate([200, 100, 200]);
  }, [view, now, me, phone]);
}
