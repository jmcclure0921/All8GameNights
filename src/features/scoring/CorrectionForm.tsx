// The admin corrects a finished event's result: for one player, or for every member of a
// team who played. Points possible and the event's own team result stay as they are.
import { useState, type FormEvent } from 'react';
import type { EventSummary, Participant } from '../tournament/types';
import { scoringApi } from './scoring-api';

export function CorrectionForm({
  code,
  events,
  participants,
  onChanged,
  onError,
}: {
  code: string;
  /** Finished events. */
  events: EventSummary[];
  participants: Participant[];
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const [eventId, setEventId] = useState('');
  const [target, setTarget] = useState('');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const event = events.find((entry) => entry.id === eventId) ?? null;
  const names = new Map(participants.map((person) => [person.id, person.displayName]));
  const players = event ? Object.keys(event.results?.players ?? {}) : [];
  const delta = Number(points);
  const valid =
    Boolean(event && target) &&
    Number.isInteger(delta) &&
    delta !== 0 &&
    Math.abs(delta) <= 10000 &&
    reason.trim().length <= 120;

  async function submit(submitted: FormEvent) {
    submitted.preventDefault();
    if (!event || !valid) return;
    const [kind, id] = target.split(':');
    const label =
      kind === 'team' ? event.teams.find((team) => team.id === id)?.name : names.get(id);
    const signed = delta > 0 ? `+${delta}` : String(delta);
    if (!window.confirm(`Correct “${event.title}” for ${label ?? 'them'} by ${signed}?`)) return;
    setBusy(true);
    setDone('');
    try {
      await scoringApi.correct(code, event.id, {
        ...(kind === 'team' ? { teamId: id } : { participantId: id }),
        delta,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      setPoints('');
      setReason('');
      setDone(`Corrected “${event.title}” for ${label ?? 'them'}.`);
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not correct the result.');
    } finally {
      setBusy(false);
    }
  }

  if (events.length === 0) return null;
  return (
    <section className="panel stack" aria-labelledby="correct-heading">
      <div>
        <div className="eyebrow">Admin</div>
        <h2 id="correct-heading">Correct an event result</h2>
        <p className="muted">
          A correction is added to the scores and shown in each player&apos;s breakdown. It does not
          change the points possible.
        </p>
      </div>
      <form className="stack" aria-label="Correct an event result" onSubmit={submit}>
        <label>
          Event
          <select
            className="field"
            value={eventId}
            onChange={(change) => {
              setEventId(change.target.value);
              setTarget('');
            }}
          >
            <option value="">Choose a finished event</option>
            {events.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
              </option>
            ))}
          </select>
        </label>
        {event && (
          <label>
            Who
            <select
              className="field"
              value={target}
              onChange={(change) => setTarget(change.target.value)}
            >
              <option value="">Choose a player or team</option>
              {event.kind === 'team' && event.teams.length > 0 && (
                <optgroup label="Whole team">
                  {event.teams.map((team) => (
                    <option key={team.id} value={`team:${team.id}`}>
                      {team.name} (every member who played)
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="One player">
                {players.map((id) => (
                  <option key={id} value={`player:${id}`}>
                    {names.get(id) ?? 'A player'}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        )}
        <label>
          Points to add (negative to take away)
          <input
            className="field"
            type="number"
            inputMode="numeric"
            value={points}
            onChange={(change) => setPoints(change.target.value)}
          />
        </label>
        <label>
          Reason (optional)
          <input
            className="field"
            maxLength={120}
            value={reason}
            onChange={(change) => setReason(change.target.value)}
          />
        </label>
        <button className="button" type="submit" disabled={busy || !valid}>
          Apply correction
        </button>
        {done && <p role="status">{done}</p>}
      </form>
    </section>
  );
}
