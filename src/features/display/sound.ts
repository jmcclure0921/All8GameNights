// Browsers play sound only after someone has touched the page, so the shared screen asks
// for one tap (or key press) anywhere when it opens and keeps a reminder up until then.
// The tap also starts a silent sound, which unlocks playback for the event screens.
import { useEffect, useState } from 'react';

type AudioContextConstructor = typeof AudioContext;

function unlockAudio() {
  const Context =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Context) return;
  try {
    const context = new Context();
    const buffer = context.createBuffer(1, 1, 22050);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0);
    void context.resume().finally(() => void context.close());
  } catch {
    // Sound stays off on this screen; the events still work without it.
  }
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
