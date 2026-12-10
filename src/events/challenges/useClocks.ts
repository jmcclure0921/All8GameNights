// Keeps Challenges' screens current between live messages: a server-aligned "now" that
// moves four times a second while any clock runs or an undo window is open (and once a
// second otherwise, for due times), and a fresh view when a sleeping phone wakes.
import { useEffect, useRef, useState } from 'react';
import { allChallenges, UNDO_MS } from './shared';
import type { ChallengesView } from './types';

function busy(view: ChallengesView, now: number): boolean {
  return allChallenges(view).some(
    (challenge) =>
      challenge.phase === 'running' ||
      (challenge.undo !== null && now - challenge.undo.at <= UNDO_MS) ||
      Object.values(challenge.answers).some((answer) => now - answer.at <= UNDO_MS),
  );
}

export function useClocks(
  view: ChallengesView,
  serverNow: () => number,
  refresh: () => Promise<void>,
): number {
  const [now, setNow] = useState(() => serverNow());
  const clock = useRef(serverNow);
  clock.current = serverNow;
  const fast = busy(view, now);
  useEffect(() => {
    setNow(clock.current());
    const timer = window.setInterval(() => setNow(clock.current()), fast ? 250 : 1000);
    return () => window.clearInterval(timer);
  }, [fast, view]);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'visible') void refreshRef.current().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pageshow', wake);
    };
  }, []);
  return now;
}
