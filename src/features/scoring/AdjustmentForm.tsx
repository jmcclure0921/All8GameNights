import { useState } from 'react';
import { randomId } from '../../lib/device';
import type { Participant } from '../tournament/types';
import { adjustmentProblem, scoringApi } from './scoring-api';

interface AdjustmentFormProps {
  code: string;
  participants: Participant[];
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}

/** The admin adds or takes away points for one player, with a reason. */
export function AdjustmentForm({ code, participants, onChanged, onError }: AdjustmentFormProps) {
  const [participantId, setParticipantId] = useState('');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  // Kept across retries of the same adjustment so it is applied once.
  const [idempotencyKey, setIdempotencyKey] = useState(() => randomId());
  const delta = Number(points);
  const problem = points.trim() === '' ? null : adjustmentProblem(delta, reason || ' ');
  const canSubmit =
    Boolean(participantId) && points.trim() !== '' && !adjustmentProblem(delta, reason) && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      await scoringApi.adjust(code, {
        participantId,
        delta,
        reason: reason.trim(),
        idempotencyKey,
      });
      setPoints('');
      setReason('');
      setIdempotencyKey(randomId());
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not adjust the score.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="adjust-heading">
      <div>
        <div className="eyebrow">Admin</div>
        <h2 id="adjust-heading">Adjust a score</h2>
        <p className="muted">Every adjustment is shown in the player&apos;s breakdown.</p>
      </div>
      <form className="stack" onSubmit={submit}>
        <label className="field-label" htmlFor="adjust-player">
          Player to adjust
        </label>
        <select
          id="adjust-player"
          className="field"
          value={participantId}
          disabled={busy}
          onChange={(event) => {
            setParticipantId(event.target.value);
            setIdempotencyKey(randomId());
          }}
        >
          <option value="">Choose a player</option>
          {participants.map((participant) => (
            <option key={participant.id} value={participant.id}>
              {participant.displayName}
            </option>
          ))}
        </select>
        <label className="field-label" htmlFor="adjust-points">
          Points to add (negative to take away)
        </label>
        <input
          id="adjust-points"
          className="field"
          type="number"
          inputMode="numeric"
          step={1}
          min={-10000}
          max={10000}
          value={points}
          disabled={busy}
          onChange={(event) => {
            setPoints(event.target.value);
            setIdempotencyKey(randomId());
          }}
        />
        <label className="field-label" htmlFor="adjust-reason">
          Reason
        </label>
        <input
          id="adjust-reason"
          className="field"
          maxLength={120}
          value={reason}
          disabled={busy}
          onChange={(event) => {
            setReason(event.target.value);
            setIdempotencyKey(randomId());
          }}
          placeholder="For example: bonus round"
        />
        {problem && <p className="muted">{problem}</p>}
        <button className="button" type="submit" disabled={!canSubmit}>
          Apply adjustment
        </button>
      </form>
    </section>
  );
}
