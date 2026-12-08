// A question's picture, sound, or video. Pictures show everywhere they are sent. Sound and
// video play in step on the shared screen from the host's play, pause, and restart, using
// the server clock; on the host's device only when the host turns on "play on my device";
// and phones say to watch the screen. A file that fails to load says so and can be retried.
import { useEffect, useRef, useState } from 'react';
import { fileAddress } from '../../../lib/files';
import type { Media, Playback } from '../types';

export type MediaMode = 'display' | 'host' | 'phone';

/** Where in the clip playback should be now, in seconds. */
export function playbackPosition(playback: Playback, serverNow: number): number {
  if (!playback.playing || !playback.startedAt) return playback.offset;
  return Math.max(0, playback.offset + (serverNow - Date.parse(playback.startedAt)) / 1000);
}

function SyncedClip({
  media,
  playback,
  serverNow,
  onFailed,
}: {
  media: Media;
  playback: Playback | null;
  serverNow(): number;
  onFailed(): void;
}) {
  const ref = useRef<HTMLMediaElement | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || !playback) return;
    const target = playbackPosition(playback, serverNow());
    if (Math.abs(element.currentTime - target) > 0.4) element.currentTime = target;
    if (playback.playing) {
      element.play().then(
        () => setBlocked(false),
        () => setBlocked(true),
      );
    } else {
      element.pause();
    }
    // The clock is read when playback changes; it is not itself a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback?.playing, playback?.startedAt, playback?.offset]);
  const src = media.file.url ? fileAddress(media.file.url) : undefined;
  return (
    <div className="quiz-media">
      {media.kind === 'video' ? (
        <video
          ref={(element) => {
            ref.current = element;
          }}
          src={src}
          playsInline
          preload="auto"
          onError={onFailed}
          aria-label="Video for this question"
        />
      ) : (
        <audio
          ref={(element) => {
            ref.current = element;
          }}
          src={src}
          preload="auto"
          onError={onFailed}
          aria-label="Sound for this question"
        />
      )}
      {media.kind === 'audio' && (
        <p className="muted">{playback?.playing ? 'Playing the sound…' : 'Sound ready'}</p>
      )}
      {blocked && <p role="alert">Tap the screen to allow sound, then the host can play again.</p>}
    </div>
  );
}

export function MediaPlayer({
  media,
  playback,
  serverNow,
  mode,
  playHere = false,
  onFailed,
}: {
  media: Media | null;
  playback: Playback | null;
  serverNow(): number;
  mode: MediaMode;
  /** Host only: "play on my device" is on. */
  playHere?: boolean;
  onFailed?(message: string): void;
}) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (!media) return null;
  const fail = () => {
    setFailed(true);
    onFailed?.('The question’s file could not be loaded on this screen.');
  };
  if (failed) {
    return (
      <div className="quiz-media" role="alert">
        <p>The {media.kind === 'image' ? 'picture' : media.kind} could not be loaded.</p>
        <button
          type="button"
          className="button secondary small"
          onClick={() => {
            setFailed(false);
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  if (media.kind === 'image') {
    return media.file.url ? (
      <img
        key={attempt}
        className="question-image"
        src={fileAddress(media.file.url)}
        alt="Picture for this question"
        onError={fail}
      />
    ) : null;
  }
  if (mode === 'phone' || (mode === 'host' && !playHere)) {
    return (
      <p className="quiz-media-note">
        {media.kind === 'video'
          ? 'Watch the shared screen for the video.'
          : 'Listen to the shared screen for the sound.'}
      </p>
    );
  }
  return (
    <SyncedClip
      key={attempt}
      media={media}
      playback={playback}
      serverNow={serverNow}
      onFailed={fail}
    />
  );
}

/** The host's private preview: nothing loads or plays until the host taps. */
export function MediaPreview({ media }: { media: Media | null }) {
  const [open, setOpen] = useState(false);
  if (!media) return null;
  if (!open) {
    return (
      <button type="button" className="button secondary small" onClick={() => setOpen(true)}>
        {media.kind === 'image' ? 'View the picture' : `Preview the ${media.kind} here`}
      </button>
    );
  }
  const src = media.file.url ? fileAddress(media.file.url) : undefined;
  if (media.kind === 'image')
    return <img className="question-image" src={src} alt="Picture for this question" />;
  return media.kind === 'video' ? (
    <video src={src} controls playsInline className="question-image" aria-label="Video preview" />
  ) : (
    <audio src={src} controls aria-label="Sound preview" />
  );
}
