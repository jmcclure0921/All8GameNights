// The admin's list of events: add, configure, reorder, duplicate, and delete events that
// have not started; see who would play and leave players out; start one. A running event
// is finished or cancelled from its own screen (EventHost).
import { useState, type FormEvent } from 'react';
import { clientEventPlugin } from '../../events/registry';
import { HostOfferControls } from '../hosts/HostControls';
import { hostLabel } from '../hosts/host-label';
import { TeamStartForm } from '../teams/Forming';
import { EventResults } from './EventHost';
import { EventSetup } from './EventSetup';
import { eventApi } from './event-api';
import { listedEvents, liveEventOf } from './live-event';
import type { EventSummary, EventTypeSummary, GameNight, RosterReason } from './types';

const REASONS: Record<RosterReason, string> = {
  excluded: 'left out',
  away: 'away',
  removed: 'removed',
  no_phone: 'no phone',
  barred: 'hosting',
  admin_sitting_out: 'sitting out',
};

const STATUS: Record<EventSummary['status'], string> = {
  pending: 'Not started',
  forming: 'Forming teams',
  active: 'Running',
  tiebreak: 'Breaking a tie',
  finished: 'Finished',
  cancelled: 'Cancelled',
};

interface EventListProps {
  code: string;
  gameNight: GameNight;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}

function ConfigEditor({
  type,
  value,
  onChange,
}: {
  type: EventTypeSummary | undefined;
  value: unknown;
  onChange(next: unknown): void;
}) {
  const plugin = type ? clientEventPlugin(type.key) : null;
  const [text, setText] = useState(() => JSON.stringify(value ?? {}, null, 2));
  if (plugin?.ConfigForm) {
    const Form = plugin.ConfigForm;
    return <Form value={value} onChange={onChange} />;
  }
  return (
    <label>
      Options (JSON)
      <textarea
        rows={4}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          try {
            onChange(JSON.parse(event.target.value));
          } catch {
            // Keep the last valid value until the text parses.
          }
        }}
      />
    </label>
  );
}

function AddEvent({ code, gameNight, onChanged, onError }: EventListProps) {
  const types = gameNight.eventTypes;
  const [typeKey, setTypeKey] = useState(types[0]?.key ?? '');
  const type = types.find((entry) => entry.key === typeKey);
  const [title, setTitle] = useState('');
  const [allowLateJoin, setAllowLateJoin] = useState<boolean | null>(null);
  const [config, setConfig] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (types.length === 0) {
    return <p className="muted">No event types are installed yet.</p>;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!type) return;
    setBusy(true);
    try {
      await eventApi.create(code, {
        typeKey: type.key,
        title: title.trim() || type.name,
        allowLateJoin: allowLateJoin ?? type.defaultAllowLateJoin,
        config: config ?? type.defaultConfig,
      });
      setTitle('');
      setConfig(null);
      setAllowLateJoin(null);
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not add the event.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit} aria-label="Add an event">
      <label>
        Event type
        <select
          value={typeKey}
          onChange={(event) => {
            setTypeKey(event.target.value);
            setConfig(null);
          }}
        >
          {types.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      {type && <p className="muted small-text">{type.description}</p>}
      <label>
        Title
        <input
          value={title}
          maxLength={60}
          placeholder={type?.name}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={allowLateJoin ?? type?.defaultAllowLateJoin ?? true}
          onChange={(event) => setAllowLateJoin(event.target.checked)}
        />
        Late arrivals can join
      </label>
      <ConfigEditor
        key={typeKey}
        type={type}
        value={config ?? type?.defaultConfig}
        onChange={setConfig}
      />
      <button className="button" type="submit" disabled={busy}>
        Add event
      </button>
    </form>
  );
}

/**
 * One event that has not started. `playerHost` is the screen of a player hosting it: their
 * own event's options, players and start, without the admin's list controls.
 */
export function PendingEvent({
  code,
  gameNight,
  event,
  index,
  pending,
  playerHost = false,
  onChanged,
  onError,
}: EventListProps & {
  event: EventSummary;
  index: number;
  pending: EventSummary[];
  playerHost?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [formingTeams, setFormingTeams] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [title, setTitle] = useState(event.title);
  const [allowLateJoin, setAllowLateJoin] = useState(event.allowLateJoin);
  const [config, setConfig] = useState<unknown>(event.config);
  const type = gameNight.eventTypes.find((entry) => entry.key === event.typeKey);
  const liveEvent = liveEventOf(gameNight.events) !== null;

  async function run(work: () => Promise<unknown>, failure: string) {
    setBusy(true);
    try {
      await work();
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : failure);
    } finally {
      setBusy(false);
    }
  }

  function move(offset: -1 | 1) {
    const other = pending[index + offset];
    if (!other) return;
    void run(async () => {
      await eventApi.update(code, event.id, { position: other.position });
      await eventApi.update(code, other.id, { position: event.position });
    }, 'Could not reorder the events.');
  }

  function toggleExcluded(participantId: string, excluded: boolean) {
    const current = (event.roster ?? [])
      .filter((row) => row.reason === 'excluded')
      .map((row) => row.participantId);
    const next = excluded
      ? [...current, participantId]
      : current.filter((id) => id !== participantId);
    void run(() => eventApi.setExcluded(code, event.id, next), 'Could not update the players.');
  }

  const playing = (event.roster ?? []).filter((row) => row.playing).length;
  return (
    <li className="stack panel" aria-label={event.title}>
      <div className="host-toolbar">
        <div>
          <strong>{event.title}</strong>
          <div className="muted small-text">
            {event.name} · {STATUS[event.status]}
            {event.roster ? ` · ${playing} playing` : ''}
            {hostLabel(event) ? ` · ${hostLabel(event)}` : ''}
          </div>
        </div>
        <div className="actions">
          {!playerHost && (
            <>
              <button
                className="button secondary small"
                aria-label={`Move ${event.title} up`}
                disabled={busy || index === 0}
                onClick={() => move(-1)}
              >
                Up
              </button>
              <button
                className="button secondary small"
                aria-label={`Move ${event.title} down`}
                disabled={busy || index === pending.length - 1}
                onClick={() => move(1)}
              >
                Down
              </button>
            </>
          )}
          {event.viewerIsHost && type?.hasSetup && (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => setSettingUp((value) => !value)}
            >
              {settingUp ? 'Close setup' : 'Setup'}
            </button>
          )}
          {event.viewerIsHost && (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => setEditing((value) => !value)}
            >
              {editing ? 'Close options' : 'Options'}
            </button>
          )}
          {!playerHost && (
            <>
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() =>
                  void run(() => eventApi.duplicate(code, event.id), 'Could not copy.')
                }
              >
                Duplicate
              </button>
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Delete “${event.title}”?`)) {
                    void run(() => eventApi.remove(code, event.id), 'Could not delete the event.');
                  }
                }}
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>
      {editing && (
        <form
          className="stack"
          aria-label={`Options for ${event.title}`}
          onSubmit={(submitted) => {
            submitted.preventDefault();
            void run(async () => {
              await eventApi.update(code, event.id, { title, allowLateJoin, config });
              setEditing(false);
            }, 'Could not save the options.');
          }}
        >
          <label>
            Title
            <input
              value={title}
              maxLength={60}
              onChange={(change) => setTitle(change.target.value)}
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={allowLateJoin}
              onChange={(change) => setAllowLateJoin(change.target.checked)}
            />
            Late arrivals can join
          </label>
          <ConfigEditor type={type} value={config} onChange={setConfig} />
          <button className="button" type="submit" disabled={busy}>
            Save options
          </button>
        </form>
      )}
      {!playerHost && (
        <HostOfferControls
          code={code}
          gameNight={gameNight}
          event={event}
          onChanged={onChanged}
          onError={onError}
        />
      )}
      {event.roster && (
        <details>
          <summary>Who plays</summary>
          <ul aria-label={`Players for ${event.title}`}>
            {event.roster.map((row) => (
              <li key={row.participantId}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={row.playing}
                    disabled={busy || (row.reason !== null && row.reason !== 'excluded')}
                    onChange={(change) => toggleExcluded(row.participantId, !change.target.checked)}
                  />
                  {row.displayName}
                  {row.reason && <span className="muted"> ({REASONS[row.reason]})</span>}
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
      {event.viewerIsHost && event.setupIncomplete && !settingUp && (
        <p className="muted">Setup not ready: {event.setupIncomplete}</p>
      )}
      {event.viewerIsHost && settingUp && (
        <EventSetup
          code={code}
          event={event}
          participants={gameNight.participants}
          onChanged={onChanged}
          onError={onError}
        />
      )}
      {event.viewerIsHost && formingTeams && type && (
        <TeamStartForm
          type={type}
          players={(event.roster ?? []).filter((row) => row.playing)}
          busy={busy}
          onClose={() => setFormingTeams(false)}
          onStart={(teams) =>
            void run(async () => {
              await eventApi.start(code, event.id, teams);
              setFormingTeams(false);
            }, 'Could not start the event.')
          }
        />
      )}
      {event.viewerIsHost && !formingTeams && (
        <button
          className="button"
          disabled={busy || liveEvent || gameNight.status !== 'active'}
          onClick={() => {
            // A team event forms its teams first, unless fixed teams already exist.
            if (
              type?.kind === 'team' &&
              !(gameNight.teamMode === 'fixed' && gameNight.fixedTeams)
            ) {
              setFormingTeams(true);
              return;
            }
            if (window.confirm(`Start “${event.title}” with ${playing} players?`)) {
              void run(async () => {
                const started = await eventApi.start(code, event.id);
                // The library may have changed since the setup was saved.
                if (started.setupChanges.length > 0) {
                  window.alert(`Started with these changes:\n${started.setupChanges.join('\n')}`);
                }
              }, 'Could not start the event.');
            }
          }}
        >
          Start {event.title}
        </button>
      )}
    </li>
  );
}

export function EventList(props: EventListProps) {
  const { gameNight } = props;
  const pending = gameNight.events.filter((event) => event.status === 'pending');
  const done = listedEvents(gameNight.events).filter(
    (event) => event.status === 'finished' || event.status === 'cancelled',
  );
  return (
    <section className="panel stack" aria-labelledby="events-heading">
      <div>
        <div className="eyebrow">Tonight’s programme</div>
        <h2 id="events-heading">Events</h2>
      </div>
      {pending.length > 0 && (
        <ol className="stack" aria-label="Upcoming events">
          {pending.map((event, index) => (
            <PendingEvent key={event.id} {...props} event={event} index={index} pending={pending} />
          ))}
        </ol>
      )}
      {done.length > 0 && (
        <ul className="stack" aria-label="Past events">
          {done.map((event) => (
            <li key={event.id}>
              <strong>{event.title}</strong> · {STATUS[event.status]}
              <EventResults event={event} participants={gameNight.participants} />
            </li>
          ))}
        </ul>
      )}
      <AddEvent {...props} />
    </section>
  );
}
