// Options when adding the event: tournament points for first, second, and third place.
import type { QuizConfig } from './types';

const PLACES = ['First place', 'Second place', 'Third place'];

export function ConfigForm({
  value,
  onChange,
}: {
  value: QuizConfig;
  onChange(next: QuizConfig): void;
}) {
  const placePoints = value?.placePoints ?? [150, 100, 50];
  return (
    <fieldset className="stack">
      <legend>Tournament points for each member of the top teams</legend>
      {PLACES.map((label, index) => (
        <label key={label}>
          {label}
          <input
            className="field"
            type="number"
            min={0}
            max={10000}
            value={placePoints[index]}
            onChange={(event) => {
              const next = [...placePoints] as QuizConfig['placePoints'];
              next[index] = Number(event.target.value);
              onChange({ placePoints: next });
            }}
          />
        </label>
      ))}
    </fieldset>
  );
}
