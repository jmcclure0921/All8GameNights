import { useState } from 'react';
import { gameNightApi } from './game-night-api';
import type { Participant } from './types';

interface HostControlsProps {
  spectatorCode: string;
  hostCapability: string;
  status: 'setup' | 'active';
  participants: Participant[];
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}

export function HostControls({
  spectatorCode,
  hostCapability,
  status,
  participants,
  onChanged,
  onError,
}: HostControlsProps) {
  const [busy, setBusy] = useState(false);

  async function startGame() {
    setBusy(true);
    try {
      await gameNightApi.start(spectatorCode, hostCapability);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not start game night.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="setup-players-heading">
      <div>
        <div className="eyebrow">{status === 'setup' ? 'Before the first round' : 'Host controls'}</div>
        <h2 id="setup-players-heading">
          {status === 'setup' ? 'Start when everyone is in' : 'Game in progress'}
        </h2>
      </div>
      <p className="muted">
        {participants.length} player{participants.length === 1 ? '' : 's'} in this tournament.
        {status === 'setup' ? ' At least one is needed to begin.' : ''} Players check in by
        scanning the join code; add anyone without a phone in the Players list.
      </p>
      {status === 'setup' && (
        <button
          className="button secondary"
          onClick={startGame}
          disabled={busy || participants.length === 0}
        >
          Start game night
        </button>
      )}
    </section>
  );
}
