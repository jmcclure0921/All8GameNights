// The library: one question at a time with category suggestions, a difficulty guide, an
// optional picture, sound, or video and answer picture, and a same-answer warning; the
// form keeps the category and moves to the next difficulty after each save. The list
// header shows unused questions per level, categories close to playable, and renames or
// merges a category across all its questions.
import { useState, type FormEvent } from 'react';
import type { LibraryEntry } from '../types';
import { categoryCounts, categoryKey } from './SetupView';
import type { FileMarker, Level, MediaKind, QuizItem } from './types';

export const DIFFICULTY_GUIDE: Record<number, string> = {
  1: 'most of the room knows it',
  2: 'many will',
  3: 'about half',
  4: 'a few',
  5: 'perhaps one person',
};

function kindOf(file: File): MediaKind | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('video/')) return 'video';
  return null;
}

function tidyAnswer(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * The category and next difficulty after the last new question saved here. The library
 * screen may close the form after a save; the next new question starts from these.
 */
let lastAdded: { category: string; level: Level } | null = null;

export function LibraryItemForm({
  value,
  existing,
  uploadFile,
  onSave,
}: {
  value: QuizItem | null;
  existing: LibraryEntry<QuizItem>[];
  uploadFile(file: File): Promise<{ fileId: string }>;
  onSave(item: QuizItem): Promise<void>;
}) {
  const start = value ?? lastAdded;
  const [category, setCategory] = useState(start?.category ?? '');
  const [level, setLevel] = useState<Level>(start?.level ?? 1);
  const [question, setQuestion] = useState(value?.question ?? '');
  const [answer, setAnswer] = useState(value?.answer ?? '');
  const [media, setMedia] = useState<QuizItem['media']>(value?.media);
  const [answerImage, setAnswerImage] = useState<FileMarker | undefined>(value?.answerImage);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const categories = [
    ...new Set(existing.map((entry) => entry.item.category).filter(Boolean)),
  ].sort();
  const sameAnswer =
    answer.trim() && category.trim()
      ? existing.filter(
          (entry) =>
            categoryKey(entry.item.category) === categoryKey(category) &&
            tidyAnswer(entry.item.answer) === tidyAnswer(answer) &&
            entry.item.question !== value?.question,
        )
      : [];

  async function attach(file: File | undefined, target: 'media' | 'answer') {
    if (!file) return;
    const kind = kindOf(file);
    if (!kind || (target === 'answer' && kind !== 'image')) {
      setError(
        target === 'answer'
          ? 'The answer’s file must be a picture.'
          : 'Attach a picture, sound, or video.',
      );
      return;
    }
    setUploading(true);
    setError('');
    try {
      const marker = { $file: (await uploadFile(file)).fileId };
      if (target === 'media') setMedia({ kind, file: marker });
      else setAnswerImage(marker);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not upload the file.');
    } finally {
      setUploading(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave({
        category: category.trim(),
        level,
        question: question.trim(),
        answer: answer.trim(),
        ...(media ? { media } : {}),
        ...(answerImage ? { answerImage } : {}),
      });
      if (!value) {
        // Keep the category and move on to the next difficulty.
        setQuestion('');
        setAnswer('');
        setMedia(undefined);
        setAnswerImage(undefined);
        const next: Level = level === 'final' ? 'final' : level === 5 ? 1 : ((level + 1) as Level);
        lastAdded = { category: category.trim(), level: next };
        setLevel(next);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the question.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="stack"
      aria-label={value ? 'Edit question' : 'New question'}
      onSubmit={(event) => void submit(event)}
    >
      <label>
        Category
        <input
          className="field"
          list="quiz-categories"
          maxLength={24}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        />
      </label>
      <datalist id="quiz-categories">
        {categories.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <label>
        Difficulty
        <select
          className="field"
          value={String(level)}
          onChange={(event) =>
            setLevel(
              event.target.value === 'final' ? 'final' : (Number(event.target.value) as Level),
            )
          }
        >
          {[1, 2, 3, 4, 5].map((option) => (
            <option key={option} value={option}>
              {option}: {DIFFICULTY_GUIDE[option]}
            </option>
          ))}
          <option value="final">Final question</option>
        </select>
      </label>
      <label>
        Question
        <textarea
          className="field"
          rows={2}
          maxLength={200}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
      </label>
      <label>
        Answer
        <input
          className="field"
          maxLength={80}
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
        />
      </label>
      {sameAnswer.length > 0 && (
        <div className="muted" role="status">
          Other questions in this category have the same answer:
          <ul>
            {sameAnswer.slice(0, 5).map((entry) => (
              <li key={entry.id}>{entry.item.question}</li>
            ))}
          </ul>
        </div>
      )}
      <label>
        Picture, sound, or video for the question (optional)
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,audio/mpeg,audio/mp4,audio/aac,video/mp4"
          onChange={(event) => void attach(event.target.files?.[0], 'media')}
        />
      </label>
      {media && (
        <p>
          A {media.kind === 'image' ? 'picture' : media.kind === 'audio' ? 'sound' : 'video'} is
          attached.{' '}
          <button
            type="button"
            className="button secondary small"
            onClick={() => setMedia(undefined)}
          >
            Remove it
          </button>
        </p>
      )}
      <label>
        Picture for the answer (optional)
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(event) => void attach(event.target.files?.[0], 'answer')}
        />
      </label>
      {answerImage && (
        <p>
          The answer has a picture.{' '}
          <button
            type="button"
            className="button secondary small"
            onClick={() => setAnswerImage(undefined)}
          >
            Remove it
          </button>
        </p>
      )}
      <button
        className="button"
        disabled={saving || uploading || !category.trim() || !question.trim() || !answer.trim()}
      >
        Save question
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

/** Close to playable: at least three levels have an unused question, but not all five. */
export function nearlyPlayable(levels: number[]): boolean {
  const filled = levels.filter((count) => count > 0).length;
  return filled >= 3 && filled < 5;
}

/** Every category in the library, final questions' included, first spelling kept. */
export function categoryNames(items: LibraryEntry<QuizItem>[]): { key: string; name: string }[] {
  const names = new Map<string, string>();
  for (const entry of items) {
    const name = entry.item?.category;
    if (typeof name !== 'string' || !name.trim()) continue;
    const key = categoryKey(name);
    if (!names.has(key)) names.set(key, name);
  }
  return [...names]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function LibraryView({
  items,
  updateMany,
}: {
  items: LibraryEntry<QuizItem>[];
  updateMany(changes: { id: string; item: QuizItem }[]): Promise<void>;
}) {
  const counts = categoryCounts(items);
  const categories = categoryNames(items);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  async function rename(event: FormEvent) {
    event.preventDefault();
    const target = to.trim();
    if (!from || !target) return;
    // Merging into an existing category takes its spelling.
    const name = categories.find((entry) => entry.key === categoryKey(target))?.name ?? target;
    const changes = items
      .filter((entry) => categoryKey(entry.item.category) === from)
      .map((entry) => ({ id: entry.id, item: { ...entry.item, category: name } }));
    try {
      for (let start = 0; start < changes.length; start += 200) {
        await updateMany(changes.slice(start, start + 200));
      }
      setMessage(`Moved ${changes.length} question${changes.length === 1 ? '' : 's'} to ${name}.`);
      setFrom('');
      setTo('');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not rename the category.');
    }
  }
  if (categories.length === 0) return null;
  return (
    <section className="stack" aria-label="Categories">
      <table className="small-text">
        <caption>Unused questions by difficulty</caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            {[1, 2, 3, 4, 5].map((level) => (
              <th key={level} scope="col">
                {level}
              </th>
            ))}
            <th scope="col">Ready</th>
          </tr>
        </thead>
        <tbody>
          {counts.map((count) => (
            <tr key={count.key}>
              <th scope="row">{count.name}</th>
              {count.levels.map((number, index) => (
                <td key={index}>{number}</td>
              ))}
              <td>
                {count.playable
                  ? 'Playable'
                  : nearlyPlayable(count.levels)
                    ? `Nearly: add difficulty ${count.levels.flatMap((number, index) => (number === 0 ? [index + 1] : [])).join(', ')}`
                    : 'Not yet'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        className="form-row"
        aria-label="Rename or merge a category"
        onSubmit={(event) => void rename(event)}
      >
        <label>
          Rename or merge
          <select className="field" value={from} onChange={(event) => setFrom(event.target.value)}>
            <option value="">Choose a category</option>
            {categories.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          New name, or a category to merge into
          <input
            className="field"
            maxLength={24}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        <button className="button secondary small" disabled={!from || !to.trim()}>
          Move questions
        </button>
      </form>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
