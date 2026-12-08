// A countdown shown on every device from a deadline the server set, counted locally once a
// second on the server-aligned clock (see server-clock.ts). It makes no server calls: the
// server acts on the deadline by itself (an event's wake time), and devices only show it.
import { useEffect, useState } from 'react';

/** Whole seconds left until `deadline` at server time `now`, rounded up; null without one. */
export function secondsLeft(deadline: string | null | undefined, now: number): number | null {
  if (!deadline) return null;
  const at = Date.parse(deadline);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/** Milliseconds until the shown number next changes, so updates land on second boundaries. */
export function msToNextSecond(deadline: string, now: number): number {
  const remaining = Date.parse(deadline) - now;
  if (!(remaining > 0)) return 1000;
  const partial = remaining % 1000;
  return (partial === 0 ? 1000 : partial) + 15;
}

/**
 * Seconds left until a server deadline, updated once a second; null without a deadline and
 * 0 once it has passed. `serverNow` is the event screen's server-aligned clock.
 */
export function useCountdown(
  deadline: string | null | undefined,
  serverNow: () => number,
): number | null {
  const [left, setLeft] = useState(() => secondsLeft(deadline, serverNow()));
  useEffect(() => {
    setLeft(secondsLeft(deadline, serverNow()));
    if (!deadline) return;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      const now = serverNow();
      const next = secondsLeft(deadline, now);
      setLeft(next);
      if (next !== null && next > 0) timer = setTimeout(step, msToNextSecond(deadline, now));
    };
    timer = setTimeout(step, msToNextSecond(deadline, serverNow()));
    return () => clearTimeout(timer);
    // The clock function may be a new closure on each render; the deadline drives this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline]);
  return left;
}
