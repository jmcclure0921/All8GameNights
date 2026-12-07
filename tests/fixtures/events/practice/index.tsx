// The practice event's screens: a test fixture, built into the app only with
// VITE_ENABLE_TEST_EVENTS=1. Its rules live in supabase/functions/_shared/events/_practice/.
import { useEffect, useState, type FormEvent } from 'react';
import type { ClientEventPlugin, EventViewProps } from '../../../../src/events/types';

interface PracticeView {
  role: 'host' | 'player' | 'viewer';
  index: number;
  total: number;
  prompt: string;
  deadline: string;
  closed: boolean;
  done: boolean;
  answeredIds: string[];
  correct: string | null;
  answers?: Record<string, string>;
  myAnswer?: string | null;
  points?: Record<string, number>;
}

interface PracticeLive {
  index: number;
  answeredIds: string[];
  closed: boolean;
  done: boolean;
}

interface PracticeConfig {
  questions: { prompt: string; answer: string }[];
  secondsPerQuestion: number;
}

type Props = EventViewProps<PracticeView>;

function useSecondsLeft(deadline: string, serverNow: () => number, running: boolean) {
  const left = () => Math.max(0, Math.ceil((Date.parse(deadline) - serverNow()) / 1000));
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    setSeconds(left());
    if (!running) return;
    const timer = window.setInterval(() => setSeconds(left()), 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline, running]);
  return seconds;
}

/** The answered list from the live broadcast when it is about the same question. */
function answeredIds(view: PracticeView, live: unknown): string[] {
  const update = live as PracticeLive | null;
  return update && update.index === view.index ? update.answeredIds : view.answeredIds;
}

function Question({ view, serverNow, live }: Pick<Props, 'view' | 'serverNow' | 'live'>) {
  const open = !view.closed && !view.done;
  const seconds = useSecondsLeft(view.deadline, serverNow, open);
  return (
    <div className="stack">
      <div className="eyebrow">
        Question {view.index + 1} of {view.total}
      </div>
      <h2>{view.prompt}</h2>
      {open ? (
        <p role="timer" aria-label="Time left">
          {seconds} s left · {answeredIds(view, live).length} answered
        </p>
      ) : (
        <p>{view.done ? 'The round is over.' : 'Answers are closed.'}</p>
      )}
      {view.correct !== null && !open && <p>The answer was {view.correct}.</p>}
    </div>
  );
}

function names(participants: Props['participants']) {
  return new Map(participants.map((participant) => [participant.id, participant.displayName]));
}

function HostView({ view, participants, serverNow, live, dispatch, busy }: Props) {
  const nameOf = names(participants);
  const [error, setError] = useState('');
  const run = (type: string) =>
    dispatch(type).then(
      () => setError(''),
      (cause: Error) => setError(cause.message),
    );
  return (
    <section className="panel stack" aria-label="Practice round host controls">
      <Question view={view} serverNow={serverNow} live={live} />
      <p>Correct answer: {view.correct}</p>
      <ul aria-label="Answers">
        {Object.entries(view.answers ?? {}).map(([id, text]) => (
          <li key={id}>
            {nameOf.get(id) ?? 'A player'}: {text}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      {!view.done && !view.closed && (
        <button className="button" disabled={busy} onClick={() => void run('close')}>
          Close question
        </button>
      )}
      {!view.done && view.closed && (
        <button className="button" disabled={busy} onClick={() => void run('next')}>
          {view.index + 1 < view.total ? 'Next question' : 'End the round'}
        </button>
      )}
    </section>
  );
}

function PlayerView({ view, serverNow, live, dispatch, busy }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const open = !view.closed && !view.done;
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await dispatch('answer', { text });
      setError('');
      setText('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send your answer.');
    }
  }
  return (
    <section className="panel stack" aria-label="Practice round">
      <Question view={view} serverNow={serverNow} live={live} />
      {view.myAnswer && <p>Your answer: {view.myAnswer}</p>}
      {open && (
        <form className="stack" onSubmit={submit}>
          <label>
            Your answer
            <input value={text} maxLength={60} onChange={(event) => setText(event.target.value)} />
          </label>
          <button className="button" type="submit" disabled={busy || !text.trim()}>
            Send answer
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function WatchView({ view, serverNow, live }: Props) {
  return (
    <section className="panel stack" aria-label="Practice round">
      <Question view={view} serverNow={serverNow} live={live} />
    </section>
  );
}

function ConfigForm({
  value,
  onChange,
}: {
  value: PracticeConfig;
  onChange(next: PracticeConfig): void;
}) {
  const lines = value.questions
    .map((question) => `${question.prompt} | ${question.answer}`)
    .join('\n');
  return (
    <div className="stack">
      <label>
        Questions, one per line as “question | answer”
        <textarea
          rows={4}
          defaultValue={lines}
          onChange={(event) =>
            onChange({
              ...value,
              questions: event.target.value
                .split('\n')
                .map((line) => line.split('|'))
                .filter((parts) => parts.length === 2)
                .map(([prompt, answer]) => ({ prompt: prompt.trim(), answer: answer.trim() })),
            })
          }
        />
      </label>
      <label>
        Seconds per question
        <input
          type="number"
          min={1}
          max={600}
          value={value.secondsPerQuestion}
          onChange={(event) =>
            onChange({ ...value, secondsPerQuestion: Number(event.target.value) })
          }
        />
      </label>
    </div>
  );
}

function plugin(key: string): ClientEventPlugin<PracticeView, PracticeConfig> {
  return {
    key,
    HostView,
    PlayerView,
    DisplayView: WatchView,
    SpectatorView: WatchView,
    ConfigForm,
  };
}

export const testEventPlugins = [
  plugin('practice'),
  plugin('practice-team'),
] as unknown as ClientEventPlugin[];
