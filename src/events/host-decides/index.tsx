// The built-in tie-breaker's screens. The host gives each tied team or player a place
// (entrants given the same place stay level) and confirms; everyone else sees who is tied
// and then the outcome. Places are chosen from lists, so nothing needs dragging.
import { useState } from 'react';
import type { ClientEventPlugin, EventViewProps } from '../types';

interface HostDecidesView {
  entrants: { id: string; name: string }[];
  order: string[][] | null;
}

type Props = EventViewProps<HostDecidesView>;

const ORDINALS = ['1st', '2nd', '3rd'];
function ordinal(place: number) {
  return ORDINALS[place - 1] ?? `${place}th`;
}

function Outcome({ view, large = false }: { view: HostDecidesView; large?: boolean }) {
  const names = new Map(view.entrants.map((entrant) => [entrant.id, entrant.name]));
  if (!view.order) {
    return (
      <p className={large ? 'display-lead' : undefined}>
        Tied: {view.entrants.map((entrant) => entrant.name).join(', ')}. The host is deciding.
      </p>
    );
  }
  if (view.order.length === 1) {
    return <p className={large ? 'display-lead' : undefined}>The tie stands: all level.</p>;
  }
  let place = 1;
  return (
    <ol aria-label="Tie-breaker outcome" className={large ? 'display-lead' : undefined}>
      {view.order.map((entry) => {
        const label = `${ordinal(place)}: ${entry.map((id) => names.get(id) ?? 'Someone').join(' and ')}${entry.length > 1 ? ' (level)' : ''}`;
        place += entry.length;
        return <li key={entry.join()}>{label}</li>;
      })}
    </ol>
  );
}

function HostView({ view, dispatch, busy }: Props) {
  const [places, setPlaces] = useState<Record<string, number>>(() => {
    const start: Record<string, number> = {};
    (view.order ?? view.entrants.map((entrant) => [entrant.id])).forEach((entry, index) => {
      for (const id of entry) start[id] = index + 1;
    });
    return start;
  });
  const [error, setError] = useState('');

  async function confirm() {
    const used = [...new Set(view.entrants.map((entrant) => places[entrant.id]))].sort(
      (a, b) => a - b,
    );
    const order = used.map((place) =>
      view.entrants.filter((entrant) => places[entrant.id] === place).map((entrant) => entrant.id),
    );
    try {
      await dispatch('decide', { order });
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the order.');
    }
  }

  return (
    <section className="panel stack" aria-label="Decide the tie">
      <h2>Put the tied entrants in order</h2>
      <p className="muted">Give entrants the same place to keep them level.</p>
      {view.entrants.map((entrant) => (
        <label key={entrant.id}>
          {entrant.name}
          <select
            value={places[entrant.id] ?? 1}
            onChange={(change) =>
              setPlaces((current) => ({ ...current, [entrant.id]: Number(change.target.value) }))
            }
          >
            {view.entrants.map((_, index) => (
              <option key={index} value={index + 1}>
                {ordinal(index + 1)}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button className="button" disabled={busy} onClick={() => void confirm()}>
        Save this order
      </button>
      {error && <p role="alert">{error}</p>}
      {view.order && (
        <>
          <Outcome view={view} />
          <p className="muted">Finish the tie-breaker to apply this order.</p>
        </>
      )}
    </section>
  );
}

function WatchView({ view }: Props) {
  return (
    <section className="panel stack" aria-label="Tie-breaker">
      <h2>Tie-breaker</h2>
      <Outcome view={view} />
    </section>
  );
}

function DisplayView({ view }: Props) {
  return (
    <section className="stack" aria-label="Tie-breaker">
      <h2 className="display-title">Tie-breaker</h2>
      <Outcome view={view} large />
    </section>
  );
}

export const hostDecides: ClientEventPlugin<HostDecidesView> = {
  key: 'host-decides',
  HostView,
  PlayerView: WatchView,
  DisplayView,
  SpectatorView: WatchView,
};
