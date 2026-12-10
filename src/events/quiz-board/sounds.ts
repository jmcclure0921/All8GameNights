// Quiz Board's tones, generated with the Web Audio API on the shared screen: original short
// sounds for the first buzz, a right answer, and a wrong answer. Nothing is recorded or
// shipped. They play only once the screen has been tapped to allow sound, and never while
// the host has muted them.
import { useEffect, useRef, useState } from 'react';
import { audioContext, soundUnlocked } from '../../lib/sound';
import type { QuizView } from './types';

export type Tone = 'buzz' | 'right' | 'wrong';

interface Note {
  frequency: number;
  start: number;
  length: number;
  type: OscillatorType;
  volume: number;
}

const TONES: Record<Tone, Note[]> = {
  // Two quick rising notes.
  buzz: [
    { frequency: 587, start: 0, length: 0.09, type: 'triangle', volume: 0.35 },
    { frequency: 880, start: 0.08, length: 0.16, type: 'triangle', volume: 0.35 },
  ],
  // A bright rising triad.
  right: [
    { frequency: 523, start: 0, length: 0.12, type: 'sine', volume: 0.3 },
    { frequency: 659, start: 0.1, length: 0.12, type: 'sine', volume: 0.3 },
    { frequency: 784, start: 0.2, length: 0.28, type: 'sine', volume: 0.3 },
  ],
  // Two low falling notes.
  wrong: [
    { frequency: 247, start: 0, length: 0.18, type: 'square', volume: 0.12 },
    { frequency: 185, start: 0.17, length: 0.32, type: 'square', volume: 0.12 },
  ],
};

/** Plays a tone now; false where sound is unavailable or not yet allowed. */
export function playTone(tone: Tone): boolean {
  const audio = audioContext();
  if (!audio || !soundUnlocked()) return false;
  try {
    const now = audio.currentTime;
    for (const note of TONES[tone]) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = note.type;
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(note.volume, now + note.start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.length);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(now + note.start);
      oscillator.stop(now + note.start + note.length + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

/** What happened between two views that deserves a tone, if anything. */
export function toneFor(before: QuizView | null, after: QuizView): Tone | null {
  if (!before) return null;
  const q0 = before.question;
  const q1 = after.question;
  const sameQuestion = q0 && q1 && JSON.stringify(q0.ref) === JSON.stringify(q1.ref);
  if (q1 && sameQuestion) {
    if (q1.rulings.length > q0.rulings.length) {
      const last = q1.rulings[q1.rulings.length - 1];
      if (last.kind === 'right' || last.kind === 'wrong') return last.kind;
    }
    if (q0.buzzes.length === 0 && q1.buzzes.length > 0) return 'buzz';
  }
  if (q1 && !q0 && q1.buzzes.length > 0) return 'buzz';
  const w0 = before.wager;
  const w1 = after.wager;
  if (w1?.ruling && !w0?.ruling) return w1.ruling.kind;
  const f0 = before.final;
  const f1 = after.final;
  if (f1 && f0 && f1.stage === 'reveal' && f1.step === 'ruling' && f0.step === 'answer') {
    const team = f1.order[f1.index];
    const ruling = f1.revealed[team]?.ruling;
    if (ruling) return ruling;
  }
  return null;
}

/**
 * Plays tones on the shared screen as the view changes, unless muted, and reports when the
 * first buzz arrived so the screen can flash.
 */
export function useQuizTones(view: QuizView, enabled: boolean): number {
  const previous = useRef<QuizView | null>(null);
  const [flashAt, setFlashAt] = useState(0);
  useEffect(() => {
    const tone = toneFor(previous.current, view);
    previous.current = view;
    if (!tone) return;
    if (tone === 'buzz') setFlashAt(Date.now());
    if (enabled && !view.muted) playTone(tone);
  }, [view, enabled]);
  return flashAt;
}
