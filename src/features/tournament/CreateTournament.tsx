import { useState } from 'react';
import type { TeamMode, TeamNameMode } from '../../lib/api-types';
import { isLoopbackHost } from '../../lib/config';
import { createToken, credentials, tokenHash } from '../../lib/device';
import { DefaultOrganiserPinNotice } from './DefaultOrganiserPinNotice';
import { gameNightApi } from './game-night-api';

interface CreateTournamentProps {
  onCreated: (spectatorCode: string, adminToken: string) => void;
}

/** Shown when the page was opened by a name guests' phones cannot reach. */
export function LocalhostWarning({ hostname }: { hostname: string }) {
  if (!isLoopbackHost(hostname)) return null;
  return (
    <p className="alert" role="alert">
      This page is open as “{hostname}”, which guests&apos; phones cannot reach, so the join code
      will not work for them. Open the app using this computer&apos;s network address instead (for
      example http://192.168.1.20:5173).
    </p>
  );
}

export function CreateTournament({ onCreated }: CreateTournamentProps) {
  const [organiserPin, setOrganiserPin] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [teamMode, setTeamMode] = useState<TeamMode>('fixed');
  const [teamNameMode, setTeamNameMode] = useState<TeamNameMode>('manual');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const adminPinValid = /^\d{4,8}$/.test(adminPin);
  const canSubmit = organiserPin.trim().length > 0 && adminPinValid && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      const adminToken = createToken();
      const result = await gameNightApi.create({
        organiserPin: organiserPin.trim(),
        adminPin,
        adminTokenHash: tokenHash(adminToken),
        teamMode,
        teamNameMode,
      });
      credentials.setAdminToken(result.spectatorCode, adminToken);
      setOrganiserPin('');
      setAdminPin('');
      onCreated(result.spectatorCode, adminToken);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the tournament.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="host-heading">
      <div>
        <div className="eyebrow">Host a tournament</div>
        <h2 id="host-heading">Start a tournament</h2>
        <p className="muted">
          You need the organiser PIN set up with this site. Choose an admin PIN so you can take
          control from another device if this one runs out of battery.
        </p>
      </div>
      <LocalhostWarning hostname={window.location.hostname} />
      <form className="stack" onSubmit={submit}>
        <label className="field-label" htmlFor="organiser-pin">
          Organiser PIN
        </label>
        <input
          id="organiser-pin"
          className="field"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={organiserPin}
          onChange={(event) => setOrganiserPin(event.target.value)}
        />
        <DefaultOrganiserPinNotice />
        <label className="field-label" htmlFor="admin-pin">
          Admin PIN (4 to 8 digits)
        </label>
        <input
          id="admin-pin"
          className="field"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={adminPin}
          aria-invalid={adminPin.length > 0 && !adminPinValid}
          onChange={(event) => setAdminPin(event.target.value.replace(/\D/g, ''))}
        />
        <fieldset className="stack">
          <legend>Teams</legend>
          <label>
            <input
              type="radio"
              name="team-mode"
              checked={teamMode === 'fixed'}
              onChange={() => setTeamMode('fixed')}
            />{' '}
            Fixed teams all night
          </label>
          <label>
            <input
              type="radio"
              name="team-mode"
              checked={teamMode === 'random'}
              onChange={() => setTeamMode('random')}
            />{' '}
            Random teams for each event
          </label>
        </fieldset>
        <fieldset className="stack">
          <legend>Team names</legend>
          <label>
            <input
              type="radio"
              name="team-name-mode"
              checked={teamNameMode === 'manual'}
              onChange={() => setTeamNameMode('manual')}
            />{' '}
            Teams vote on their own names
          </label>
          <label>
            <input
              type="radio"
              name="team-name-mode"
              checked={teamNameMode === 'random'}
              onChange={() => setTeamNameMode('random')}
            />{' '}
            Generated names
          </label>
        </fieldset>
        <p className="muted">Team settings cannot be changed after the tournament is created.</p>
        <button className="button" type="submit" disabled={!canSubmit}>
          {busy ? 'Setting up…' : 'Create tournament'}
        </button>
      </form>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
