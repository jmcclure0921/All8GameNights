// Sound and vibration for event screens. Browsers play sound only after a touch or key
// press on the page, so a screen calls `unlockSound()` from inside one (the display's "tap
// to allow sound", a player's first press). One audio context is kept for the whole app
// and reused by every event type's generated sounds. The Web Audio API works over plain
// HTTP; vibration exists on some phones only (not iOS Safari) and is never relied on.

type AudioContextConstructor = typeof AudioContext;

let context: AudioContext | null = null;
let unlocked = false;

function contextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext ??
    null
  );
}

/** The app's audio context, created on first use; null where the browser has none. */
export function audioContext(): AudioContext | null {
  if (context) return context;
  const Context = contextConstructor();
  if (!Context) return null;
  try {
    context = new Context();
  } catch {
    return null;
  }
  return context;
}

/**
 * Allows sound on this device. Call it from a touch or key handler: it resumes the audio
 * context and plays a silent sample, which is what the browsers need. Safe to call again.
 */
export function unlockSound(): boolean {
  const audio = audioContext();
  if (!audio) return false;
  try {
    const buffer = audio.createBuffer(1, 1, 22050);
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start(0);
    void audio.resume().catch(() => undefined);
    unlocked = true;
  } catch {
    return false;
  }
  return true;
}

/** Whether `unlockSound` has run on this device and sound can be expected to play. */
export function soundUnlocked(): boolean {
  return unlocked && context !== null && context.state !== 'closed';
}

/** Whether this device can vibrate. */
export function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** Vibrates where the device allows (a length or an on-off pattern in ms); false otherwise. */
export function vibrate(pattern: number | number[]): boolean {
  if (!canVibrate()) return false;
  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

/** For tests: forgets the audio context. */
export function resetSoundForTests() {
  context = null;
  unlocked = false;
}
