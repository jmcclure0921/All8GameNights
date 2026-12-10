// Adding or editing a challenge: name, instructions, solo or matched with players per side,
// equipment from the list or typed new, attempts and passes needed, and an optional time
// limit. The library's equipment list itself is kept by the library page's list section.
import { useState } from 'react';
import type { LibraryEntry } from '../types';
import { splitTypedNames } from './equipment-names';
import { nameKey } from './SetupView';
import type { ChallengeItem } from './types';

function defaultPasses(form: 'solo' | 'matched', attempts: number) {
  return form === 'matched' ? Math.floor(attempts / 2) + 1 : 1;
}

export function LibraryItemForm({
  value,
  existing,
  lists,
  onSave,
}: {
  value: ChallengeItem | null;
  existing: LibraryEntry<ChallengeItem>[];
  lists: Record<string, string[]>;
  uploadFile(file: File): Promise<{ fileId: string }>;
  onSave(item: ChallengeItem): Promise<void>;
}) {
  const [name, setName] = useState(value?.name ?? '');
  const [instructions, setInstructions] = useState(value?.instructions ?? '');
  const [form, setForm] = useState<'solo' | 'matched'>(value?.form ?? 'solo');
  const [side, setSide] = useState(value?.sideSize ?? 1);
  const [equipment, setEquipment] = useState<string[]>(value?.equipment ?? []);
  const [typed, setTyped] = useState('');
  const [attempts, setAttempts] = useState(value?.attempts ?? 1);
  const [passes, setPasses] = useState<number | null>(value ? value.passesNeeded : null);
  const [time, setTime] = useState(value?.timeLimitSeconds ? String(value.timeLimitSeconds) : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const known = [...(lists?.equipment ?? [])];
  for (const named of equipment) {
    if (!known.some((entry) => nameKey(entry) === nameKey(named))) known.push(named);
  }
  const duplicate = existing.find(
    (entry) =>
      entry.item?.name && nameKey(entry.item.name) === nameKey(name) && entry.item !== value,
  );
  const passesNeeded = Math.min(passes ?? defaultPasses(form, attempts), attempts);

  async function submit() {
    const added = splitTypedNames(typed);
    if (!added) {
      setError(
        'Write an equipment name that holds a comma in double quotes, with any quote inside ' +
          'it written twice: "Super Smash Bros., Ultimate", Dice.',
      );
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        name: name.trim(),
        instructions: instructions.trim(),
        form,
        sideSize: form === 'matched' ? side : null,
        equipment: [...equipment, ...added],
        attempts,
        passesNeeded,
        timeLimitSeconds: time.trim() ? Number(time) : null,
      });
      setTyped('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the challenge.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="stack panel"
      aria-label={value ? 'Edit challenge' : 'New challenge'}
      onSubmit={(submitted) => {
        submitted.preventDefault();
        void submit();
      }}
    >
      <label>
        Name
        <input
          className="field"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {duplicate && (
        <p className="muted" role="status">
          “{duplicate.item.name}” is already in the library{duplicate.archived ? ' (archived)' : ''}
          .
        </p>
      )}
      <label>
        Instructions
        <textarea
          className="field"
          rows={3}
          maxLength={300}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </label>
      <fieldset className="stack">
        <legend>Played</legend>
        <label className="checkbox">
          <input
            type="radio"
            name="form"
            checked={form === 'solo'}
            onChange={() => setForm('solo')}
          />
          Solo
        </label>
        <label className="checkbox">
          <input
            type="radio"
            name="form"
            checked={form === 'matched'}
            onChange={() => setForm('matched')}
          />
          Against another team
        </label>
        {form === 'matched' && (
          <label>
            Players per side
            <input
              className="field"
              type="number"
              min={1}
              max={8}
              value={side}
              onChange={(e) => setSide(Number(e.target.value))}
            />
          </label>
        )}
      </fieldset>
      <fieldset className="stack">
        <legend>Equipment needed</legend>
        {known.length === 0 && <p className="muted">None in the list yet.</p>}
        {known.map((entry) => (
          <label className="checkbox" key={nameKey(entry)}>
            <input
              type="checkbox"
              checked={equipment.some((named) => nameKey(named) === nameKey(entry))}
              onChange={(change) =>
                setEquipment((now) =>
                  change.target.checked
                    ? [...now, entry]
                    : now.filter((named) => nameKey(named) !== nameKey(entry)),
                )
              }
            />
            {entry}
          </label>
        ))}
        <label>
          New equipment (separate names with commas; put a name holding a comma in double quotes)
          <input className="field" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
      </fieldset>
      <div className="actions">
        <label>
          Attempts
          <input
            className="field"
            type="number"
            min={1}
            max={9}
            value={attempts}
            onChange={(e) => setAttempts(Number(e.target.value))}
          />
        </label>
        <label>
          Passes needed
          <input
            className="field"
            type="number"
            min={1}
            max={attempts}
            value={passesNeeded}
            onChange={(e) => setPasses(Number(e.target.value))}
          />
        </label>
        <label>
          Time limit in seconds (blank: the event’s default)
          <input
            className="field"
            type="number"
            min={5}
            max={3600}
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="button" type="submit" disabled={saving || !name.trim()}>
        Save challenge
      </button>
    </form>
  );
}
