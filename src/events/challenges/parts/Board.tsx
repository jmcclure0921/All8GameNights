// Shared pieces: the equipment strip, team columns with shares, the latest change shown
// briefly, the log, and the side picker for partners and opponents.
import { useEffect, useState } from 'react';
import { allChallenges, logText, nameOf, statusOf } from '../shared';
import type { ChallengesView } from '../types';

export function EquipmentStrip({ view }: { view: ChallengesView }) {
  if (view.equipment.length === 0) return null;
  return (
    <section className="ch-equipment" aria-label="Equipment">
      <h3>Equipment</h3>
      <ul className="plain-list">
        {view.equipment.map((unit) => (
          <li key={unit.key}>
            <strong>{unit.name}</strong>
            {unit.count > 1 ? ` (${unit.count})` : ''}:{' '}
            {unit.count === 0 && unit.holds.length === 0
              ? '✗ unavailable'
              : unit.holds.length === 0
                ? '○ free'
                : `● in use by ${unit.holds.map((id) => nameOf(view, id)).join(', ')}${
                    unit.holds.length < unit.count ? `, ${unit.count - unit.holds.length} free` : ''
                  }`}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TeamColumns({ view, now }: { view: ChallengesView; now: number }) {
  const challenges = allChallenges(view);
  return (
    <section className="ch-teams" aria-label="Teams">
      {view.teams.map((team) => (
        <div className="panel stack ch-team" key={team.id} aria-label={team.name}>
          <h3>
            {team.name}{' '}
            <span className="ch-share">
              {team.passed} of {team.recorded} passed
            </span>
          </h3>
          <ul className="plain-list">
            {view.players
              .filter((player) => player.teamId === team.id)
              .map((player) => {
                const challenge = challenges.find((one) => one.holder === player.id);
                const status = challenge ? statusOf(challenge, now) : null;
                return (
                  <li key={player.id}>
                    {player.name}
                    {player.left ? ' (away)' : ''}:{' '}
                    {challenge && status ? (
                      <>
                        {challenge.name}{' '}
                        <span className={`ch-badge ch-${status.tone}`}>
                          <span aria-hidden="true">{status.symbol}</span> {status.word}
                        </span>
                      </>
                    ) : (
                      'no challenge'
                    )}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The newest log line, shown for a few seconds when it arrives. */
export function Notice({ view }: { view: ChallengesView }) {
  const last = view.log[view.log.length - 1];
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!last) return;
    setShown(last.at);
    const timer = window.setTimeout(() => setShown(null), 6000);
    return () => window.clearTimeout(timer);
  }, [last?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!last || shown !== last.at) return null;
  return (
    <p className="ch-notice" role="status">
      {logText(view, last)}
    </p>
  );
}

export function LogList({ view, limit = 8 }: { view: ChallengesView; limit?: number }) {
  const lines = view.log
    .filter((line) => line.type === 'host')
    .slice(-limit)
    .reverse();
  if (lines.length === 0) return null;
  return (
    <section aria-label="Changes by the host">
      <h3>Changes by the host</h3>
      <ul className="plain-list small-text">
        {lines.map((line) => (
          <li key={`${line.at}-${line.what}-${line.holder}`}>{logText(view, line)}</li>
        ))}
      </ul>
    </section>
  );
}

/** Ticks exactly `count` people from `choices`, then sends them. */
export function SidePicker({
  view,
  label,
  choices,
  current,
  count,
  busy,
  onSave,
}: {
  view: ChallengesView;
  label: string;
  choices: string[];
  current: string[];
  count: number;
  busy: boolean;
  onSave(ids: string[]): void;
}) {
  const [picked, setPicked] = useState<string[]>(current);
  useEffect(() => setPicked(current), [current.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const same = picked.length === current.length && picked.every((id) => current.includes(id));
  return (
    <fieldset className="stack ch-picker">
      <legend>
        {label} (choose {count})
      </legend>
      {choices.map((id) => (
        <label key={id} className="checkbox">
          <input
            type="checkbox"
            checked={picked.includes(id)}
            disabled={!picked.includes(id) && picked.length >= count}
            onChange={(change) =>
              setPicked((now) =>
                change.target.checked ? [...now, id] : now.filter((other) => other !== id),
              )
            }
          />
          {nameOf(view, id)}
        </label>
      ))}
      <button
        className="button secondary small"
        type="button"
        disabled={busy || picked.length !== count || same}
        onClick={() => onSave(picked)}
      >
        Save {label.toLowerCase()}
      </button>
    </fieldset>
  );
}
