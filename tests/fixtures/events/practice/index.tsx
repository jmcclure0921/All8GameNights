// The practice event's screens: a test fixture, built into the app only with
// VITE_ENABLE_TEST_EVENTS=1. Its rules live in supabase/functions/_shared/events/_practice/.
import { useEffect, useState, type FormEvent } from 'react';
import type {
  ClientEventPlugin,
  EventViewProps,
  LibraryEntry,
  SetupViewProps,
} from '../../../../src/events/types';
import { fileAddress, isFileRef } from '../../../../src/lib/files';

interface PracticeView {
  role: 'host' | 'player' | 'viewer';
  index: number;
  total: number;
  prompt: string;
  /** The current question's picture, with a signed address. */
  image: { fileId: string; url: string | null } | null;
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

interface PracticeQuestion {
  prompt: string;
  answer: string;
  image?: { $file: string };
}

interface PracticeConfig {
  questions: PracticeQuestion[];
  secondsPerQuestion: number;
  fromLibrary?: boolean;
  breakTies?: boolean;
}

interface PracticeSetup {
  itemIds: string[];
  questions: PracticeQuestion[];
  fromLibrary: boolean;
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
      {isFileRef(view.image) && view.image.url && (
        <img
          key={view.image.fileId}
          className="question-image"
          src={fileAddress(view.image.url)}
          alt="Picture for this question"
        />
      )}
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
      <label className="checkbox">
        <input
          type="checkbox"
          checked={value.fromLibrary === true}
          onChange={(event) => onChange({ ...value, fromLibrary: event.target.checked })}
        />
        Take questions from the library
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={value.breakTies === true}
          onChange={(event) => onChange({ ...value, breakTies: event.target.checked })}
        />
        Break a tie for first place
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

function usedText(entry: LibraryEntry<PracticeQuestion>) {
  if (entry.usage.length === 0) return 'never used';
  const last = entry.usage.reduce((latest, use) => (use.usedAt > latest ? use.usedAt : latest), '');
  return `used ${entry.usage.length} time${entry.usage.length === 1 ? '' : 's'}, last on ${new Date(last).toLocaleDateString()}`;
}

function QuestionForm({
  value,
  label,
  onSave,
  uploadFile,
}: {
  value: PracticeQuestion | null;
  label: string;
  onSave(item: PracticeQuestion): Promise<void>;
  uploadFile?(file: File): Promise<{ fileId: string }>;
}) {
  const [prompt, setPrompt] = useState(value?.prompt ?? '');
  const [answer, setAnswer] = useState(value?.answer ?? '');
  const [image, setImage] = useState<{ $file: string } | undefined>(value?.image);
  const [uploading, setUploading] = useState(false);
  async function attach(file: File | undefined) {
    if (!file || !uploadFile) return;
    setUploading(true);
    setError('');
    try {
      setImage({ $file: (await uploadFile(file)).fileId });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not upload the picture.');
    } finally {
      setUploading(false);
    }
  }
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave({ prompt: prompt.trim(), answer: answer.trim(), ...(image ? { image } : {}) });
      if (!value) {
        setPrompt('');
        setAnswer('');
        setImage(undefined);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the question.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="stack" aria-label={label} onSubmit={(event) => void submit(event)}>
      <label>
        Question
        <input value={prompt} maxLength={200} onChange={(event) => setPrompt(event.target.value)} />
      </label>
      <label>
        Answer
        <input value={answer} maxLength={100} onChange={(event) => setAnswer(event.target.value)} />
      </label>
      {uploadFile && (
        <label>
          Picture (optional)
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(event) => void attach(event.target.files?.[0])}
          />
        </label>
      )}
      {image && (
        <p>
          A picture is attached.{' '}
          <button
            type="button"
            className="button secondary small"
            onClick={() => setImage(undefined)}
          >
            Remove picture
          </button>
        </p>
      )}
      <button className="button" disabled={saving || uploading || !prompt.trim() || !answer.trim()}>
        Save question
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function LibraryItemForm({
  value,
  onSave,
  uploadFile,
}: {
  value: PracticeQuestion | null;
  existing: LibraryEntry<PracticeQuestion>[];
  uploadFile(file: File): Promise<{ fileId: string }>;
  onSave(item: PracticeQuestion): Promise<void>;
}) {
  return (
    <QuestionForm
      value={value}
      label={value ? 'Edit question' : 'New question'}
      onSave={onSave}
      uploadFile={uploadFile}
    />
  );
}

/** A bulk tool: tidies spacing in every answer in one all-or-nothing save. */
function LibraryView({
  items,
  updateMany,
}: {
  items: LibraryEntry<PracticeQuestion>[];
  updateMany(changes: { id: string; item: PracticeQuestion }[]): Promise<void>;
}) {
  const [error, setError] = useState('');
  const untidy = items.filter(
    (entry) =>
      !entry.archived && entry.item.answer !== entry.item.answer.replace(/\s+/g, ' ').trim(),
  );
  if (untidy.length === 0) return null;
  return (
    <div className="stack">
      <button
        className="button secondary"
        onClick={() => {
          setError('');
          updateMany(
            untidy.map((entry) => ({
              id: entry.id,
              item: { ...entry.item, answer: entry.item.answer.replace(/\s+/g, ' ').trim() },
            })),
          ).catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : 'Could not tidy the answers.'),
          );
        }}
      >
        Tidy spacing in {untidy.length} answer{untidy.length === 1 ? '' : 's'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function SetupView({
  setup,
  save,
  library,
  incomplete,
}: SetupViewProps<PracticeSetup, PracticeQuestion>) {
  const [picked, setPicked] = useState<string[]>(setup.itemIds);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setPicked(setup.itemIds), [setup.itemIds]);
  const offered = library.items.filter((entry) => !entry.archived);
  async function store() {
    setSaving(true);
    setError('');
    try {
      const questions = picked
        .map((id) => offered.find((entry) => entry.id === id)?.item)
        .filter((item): item is PracticeQuestion => Boolean(item));
      await save({ ...setup, itemIds: picked, questions });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the setup.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="stack" aria-label="Pick questions">
      {incomplete && <p className="muted">{incomplete}</p>}
      {offered.length === 0 ? (
        <p className="muted">The library has no questions yet.</p>
      ) : (
        <ul className="team-list" aria-label="Library questions">
          {offered.map((entry) => (
            <li key={entry.id}>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={picked.includes(entry.id)}
                  onChange={(event) =>
                    setPicked((current) =>
                      event.target.checked
                        ? [...current, entry.id]
                        : current.filter((id) => id !== entry.id),
                    )
                  }
                />
                {entry.item.prompt}
              </label>
              <div className="muted small-text">{usedText(entry)}</div>
            </li>
          ))}
        </ul>
      )}
      <button className="button" disabled={saving} onClick={() => void store()}>
        Save picked questions
      </button>
      {error && <p role="alert">{error}</p>}
      <QuestionForm value={null} label="Add a question to the library" onSave={library.add} />
    </section>
  );
}

function plugin(
  key: string,
): ClientEventPlugin<PracticeView, PracticeConfig, PracticeSetup, PracticeQuestion> {
  return {
    key,
    HostView,
    PlayerView,
    DisplayView: WatchView,
    SpectatorView: WatchView,
    ConfigForm,
    SetupView,
    LibraryItemForm,
    LibraryView,
  };
}

export const testEventPlugins = [
  plugin('practice'),
  plugin('practice-team'),
] as unknown as ClientEventPlugin[];
