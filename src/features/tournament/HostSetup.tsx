import { useState } from 'react';
import { CreateTournament } from './CreateTournament';
import { displayAddress } from '../../lib/join-link';

interface HostSetupProps {
  onCreated: (spectatorCode: string, adminToken: string) => void;
  onJoin: (spectatorCode: string) => void;
}

export function HostSetup({ onCreated, onJoin }: HostSetupProps) {
  const [spectatorCode, setSpectatorCode] = useState('');
  const normalizedJoinCode = spectatorCode.trim();
  const validJoinCode =
    /^\d{6}$/.test(normalizedJoinCode) || /^[a-f0-9]{64}$/i.test(normalizedJoinCode);

  return (
    <>
      <section className="page-heading">
        <div className="eyebrow">Ready, set, play</div>
        <h1>Make game night legendary.</h1>
        <p>Keep the events, scores, and bragging rights all in one place.</p>
      </section>
      <div className="setup-grid">
        <CreateTournament onCreated={onCreated} />
        <section className="panel stack" aria-labelledby="join-heading">
          <div>
            <div className="eyebrow">Joining in?</div>
            <h2 id="join-heading">Watch the live board</h2>
            <p className="muted">Enter the read-only code from your host to follow along.</p>
          </div>
          <form
            className="form-row"
            onSubmit={(event) => {
              event.preventDefault();
              if (validJoinCode) onJoin(normalizedJoinCode);
            }}
          >
            <label className="sr-only" htmlFor="spectator-code">
              6-digit join code
            </label>
            <input
              id="spectator-code"
              className="field"
              value={spectatorCode}
              inputMode="numeric"
              maxLength={64}
              onChange={(event) => setSpectatorCode(event.target.value.replace(/\s/g, ''))}
              placeholder="Enter 6-digit code"
              autoComplete="off"
            />
            <button className="button secondary" type="submit" disabled={!validJoinCode}>
              Join
            </button>
          </form>
          <button
            className="button secondary"
            type="button"
            disabled={!/^\d{6}$/.test(normalizedJoinCode)}
            onClick={() =>
              // The display reads the tournament anonymously; it opens from its own address.
              window.location.assign(displayAddress(normalizedJoinCode, window.location))
            }
          >
            Open as TV display
          </button>
        </section>
      </div>
    </>
  );
}
