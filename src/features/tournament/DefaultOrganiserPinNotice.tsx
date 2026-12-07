// A short notice wherever the organiser PIN is asked for, while the server still uses the
// default PIN. The server only says whether it is the default; it never sends the PIN.
import { useEffect, useState } from 'react';
import { gameNightApi } from './game-night-api';

export function DefaultOrganiserPinNotice() {
  const [isDefault, setIsDefault] = useState(false);
  useEffect(() => {
    let active = true;
    gameNightApi
      .leaderboard()
      .then((result) => {
        if (active) setIsDefault(result.organiserPinIsDefault === true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  if (!isDefault) return null;
  return (
    <p className="muted" role="note">
      This site still uses the default organiser PIN. Whoever runs it should set their own (see the
      README).
    </p>
  );
}
