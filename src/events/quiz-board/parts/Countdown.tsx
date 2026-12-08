// The final question's "last 20 seconds", counted locally on the server-aligned clock.
import { useCountdown } from '../../../lib/countdown';

export function Countdown({
  deadline,
  serverNow,
}: {
  deadline: string | null;
  serverNow(): number;
}) {
  const left = useCountdown(deadline, serverNow);
  if (left === null) return null;
  return (
    <p className={`timer${left === 0 ? ' expired' : ''}`} role="timer" aria-label="Seconds left">
      {left === 0 ? 'Time is up' : `${left} s left`}
    </p>
  );
}
