// The host's optional setup: equipment on hand with counts, challenges to leave out (with
// when each was last played), and "Use new ones first". Nothing here is needed to start.
import { useState } from 'react';
import { LIBRARY_PAGE, matchesSearch } from '../../features/library/browse';
import { usageText } from '../../features/library/library-api';
import type { LibraryEntry, SetupViewProps } from '../types';
import type { ChallengeItem, ChallengesSetup } from './types';

export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '');
}

/** Every equipment name: the list plus any a challenge names, by key. */
export function equipmentNames(
  lists: Record<string, string[]>,
  items: LibraryEntry<ChallengeItem>[],
): { key: string; name: string }[] {
  const names = new Map<string, string>();
  for (const name of lists.equipment ?? []) names.set(nameKey(name), name);
  for (const entry of items) {
    for (const name of entry.item?.equipment ?? []) {
      if (!names.has(nameKey(name))) names.set(nameKey(name), name);
    }
  }
  return [...names.entries()]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Challenges that would be dealt with this setup: solo and matched counts. */
export function availableCounts(setup: ChallengesSetup, items: LibraryEntry<ChallengeItem>[]) {
  const out = new Set(setup.leftOut);
  const playable = items.filter(
    (entry) =>
      !entry.archived &&
      !out.has(entry.id) &&
      (entry.item?.equipment ?? []).every(
        (name) => setup.equipment[nameKey(name)]?.available !== false,
      ),
  );
  return {
    solo: playable.filter((entry) => entry.item.form !== 'matched').length,
    matched: playable.filter((entry) => entry.item.form === 'matched').length,
  };
}

export function SetupView({
  setup,
  save,
  library,
  checkedIn,
}: SetupViewProps<ChallengesSetup, ChallengeItem>) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(LIBRARY_PAGE);
  const current: ChallengesSetup = {
    equipment: setup?.equipment ?? {},
    leftOut: setup?.leftOut ?? [],
    newFirst: setup?.newFirst ?? false,
    equipmentList: null,
    pool: null,
  };
  const send = async (next: ChallengesSetup) => {
    setSaving(true);
    setError('');
    try {
      await save(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the setup.');
    } finally {
      setSaving(false);
    }
  };
  const equipment = equipmentNames(library.lists ?? {}, library.items);
  const challenges = library.items
    .filter((entry) => !entry.archived)
    .sort((a, b) => a.item.name.localeCompare(b.item.name));
  const counts = availableCounts(current, library.items);
  // A large library is listed a page at a time; a search covers every challenge.
  const matching = challenges.filter((entry) => matchesSearch(entry.item.name, search));
  const listed = matching.slice(0, limit);
  const setEquipment = (key: string, value: { available: boolean; count: number }) =>
    void send({ ...current, equipment: { ...current.equipment, [key]: value } });
  return (
    <section className="stack ch-setup" aria-label="Challenges setup">
      <p className="muted">
        Nothing here is needed: with no setup every challenge can be dealt and all equipment counts
        as on hand, one of each.
      </p>
      <p role="status">
        {checkedIn} player{checkedIn === 1 ? '' : 's'} checked in; {counts.solo} solo and{' '}
        {counts.matched} matched challenge{counts.matched === 1 ? '' : 's'} available.
      </p>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={current.newFirst}
          disabled={saving}
          onChange={(change) => void send({ ...current, newFirst: change.target.checked })}
        />
        Use new ones first (never played, then the longest unplayed)
      </label>
      {equipment.length > 0 && (
        <fieldset className="stack">
          <legend>Equipment on hand</legend>
          {equipment.map((unit) => {
            const value = current.equipment[unit.key] ?? { available: true, count: 1 };
            return (
              <div className="actions" key={unit.key}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={value.available}
                    disabled={saving}
                    onChange={(change) =>
                      setEquipment(unit.key, { ...value, available: change.target.checked })
                    }
                  />
                  {unit.name}
                </label>
                <label>
                  How many
                  <input
                    className="field ch-count"
                    type="number"
                    min={1}
                    max={9}
                    value={value.count}
                    disabled={saving || !value.available}
                    onChange={(change) => {
                      const count = Number(change.target.value);
                      if (Number.isInteger(count) && count >= 1 && count <= 9) {
                        setEquipment(unit.key, { ...value, count });
                      }
                    }}
                  />
                </label>
              </div>
            );
          })}
        </fieldset>
      )}
      <details>
        <summary>Leave challenges out ({current.leftOut.length} left out)</summary>
        <label>
          Find a challenge
          <input
            className="field"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(LIBRARY_PAGE);
            }}
          />
        </label>
        <ul className="plain-list">
          {listed.map((entry) => (
            <li key={entry.id}>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={current.leftOut.includes(entry.id)}
                  disabled={saving}
                  onChange={(change) =>
                    void send({
                      ...current,
                      leftOut: change.target.checked
                        ? [...current.leftOut, entry.id]
                        : current.leftOut.filter((id) => id !== entry.id),
                    })
                  }
                />
                Leave out {entry.item.name}
              </label>
              <span className="muted small-text"> {usageText(entry)}</span>
            </li>
          ))}
        </ul>
        {listed.length < matching.length && (
          <button
            type="button"
            className="button secondary small"
            onClick={() => setLimit((now) => now + LIBRARY_PAGE)}
          >
            Show {Math.min(LIBRARY_PAGE, matching.length - listed.length)} more of {matching.length}
          </button>
        )}
      </details>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
