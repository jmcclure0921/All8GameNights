// Phones catch up after sleeping (FR-058). The platform keeps a running event's view
// current through its live messages, so this adds what a sleeping phone misses: a refresh
// whenever the page becomes visible again, and, while a question is open, a check once a
// second that notices a phone that slept without saying so (the check's own timer was held
// up) and refreshes it. It makes no server calls while the phone stays awake.
import { useEffect, useRef } from 'react';

/** Longer than this between one-second checks means the phone was asleep. */
export const SLEPT_AFTER_MS = 2500;

export function sleptBetween(lastTick: number, now: number): boolean {
  return now - lastTick > SLEPT_AFTER_MS;
}

export function useWake(refresh: () => Promise<void>, questionOpen: boolean) {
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
  useEffect(() => {
    if (!questionOpen) return;
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (sleptBetween(last, now)) void refreshRef.current().catch(() => undefined);
      last = now;
    }, 1000);
    return () => window.clearInterval(timer);
  }, [questionOpen]);
}
