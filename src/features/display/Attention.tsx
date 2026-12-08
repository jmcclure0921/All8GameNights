// What the room needs to know from the shared screen: phones that need attention (names,
// teams, and a countdown), and a warning when this screen has lost its connection.
import { useEffect, useState } from 'react';
import { serverClock } from '../../lib/server-clock';
import type { PhoneCall } from './phone-call';

function useSecondsLeft(deadline: string | null) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const remaining = serverClock.remainingMs(deadline);
  return remaining === null ? null : Math.max(0, Math.ceil(remaining / 1000));
}

export function AttentionBanner({ call }: { call: PhoneCall }) {
  const seconds = useSecondsLeft(call.deadline);
  return (
    <section className="display-banner" role="status" aria-label="Check your phones">
      <h2>Check your phones</h2>
      <p>{call.message}</p>
      {seconds !== null && (
        <p className="display-countdown" role="timer" aria-live="off">
          {seconds > 0 ? `${seconds} s left` : 'Time is up'}
        </p>
      )}
      {call.names.length > 0 && (
        <p>
          Still to respond: <strong>{call.names.join(', ')}</strong>
        </p>
      )}
    </section>
  );
}

/** Whether the browser says it has a network, following it as that changes. */
function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Shown while live updates are down or the network is gone; it clears by itself. */
export function ConnectionWarning({ connected }: { connected: boolean }) {
  const online = useOnline();
  if (connected && online) return null;
  return (
    <p className="display-warning" role="alert">
      Connection lost: this screen may be out of date. It will catch up by itself when the
      connection returns.
    </p>
  );
}
