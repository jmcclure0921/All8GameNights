// Browsers play sound only after someone has touched the page, so the shared screen asks
// for one tap (or key press) anywhere when it opens and keeps a reminder up until then.
// The tap also starts a silent sound, which unlocks playback for the event screens.
// The unlocked audio context is kept (see src/lib/sound.ts) for the event types' sounds.
import { useEffect, useState } from 'react';
import { unlockSound } from '../../lib/sound';

function unlockAudio() {
  // Sound stays off on this screen if this fails; the events still work without it.
  unlockSound();
}

/** Whether sound has been allowed on this screen, with the tap listener attached. */
export function useSoundAllowed(): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (allowed) return;
    const allow = () => {
      unlockAudio();
      setAllowed(true);
    };
    window.addEventListener('pointerdown', allow, { once: true });
    window.addEventListener('keydown', allow, { once: true });
    return () => {
      window.removeEventListener('pointerdown', allow);
      window.removeEventListener('keydown', allow);
    };
  }, [allowed]);
  return allowed;
}
