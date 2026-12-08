// Options when adding the event: points for your own pass, the team bonus, and the default
// time limit.
import type { ChallengesConfig } from './types';

const FIELDS: { key: keyof ChallengesConfig; label: string; min: number; max: number }[] = [
  { key: 'passPoints', label: 'Points for your own pass', min: 0, max: 10000 },
  { key: 'teamBonus', label: 'Team bonus (shared by how teammates do)', min: 0, max: 10000 },
  { key: 'defaultTimeLimitSeconds', label: 'Default time limit in seconds', min: 5, max: 3600 },
];

export function ConfigForm({
  value,
  onChange,
}: {
  value: ChallengesConfig;
  onChange(next: ChallengesConfig): void;
}) {
  const current = {
    passPoints: value?.passPoints ?? 100,
    teamBonus: value?.teamBonus ?? 100,
    defaultTimeLimitSeconds: value?.defaultTimeLimitSeconds ?? 60,
  };
  return (
    <fieldset className="stack">
      <legend>Challenges options</legend>
      {FIELDS.map((field) => (
        <label key={field.key}>
          {field.label}
          <input
            className="field"
            type="number"
            min={field.min}
            max={field.max}
            value={current[field.key]}
            onChange={(event) => onChange({ ...current, [field.key]: Number(event.target.value) })}
          />
        </label>
      ))}
    </fieldset>
  );
}
