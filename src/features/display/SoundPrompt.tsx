// The reminder shown on the shared screen until someone taps it to allow sound.

export function SoundPrompt({ allowed }: { allowed: boolean }) {
  if (allowed) return null;
  return (
    <p className="display-sound-prompt" role="status">
      Tap anywhere on this screen to turn on sound.
    </p>
  );
}
