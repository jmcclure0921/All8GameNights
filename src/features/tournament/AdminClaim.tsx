// Admin control on any device: claim it with the admin PIN, and the admin's own settings
// (change the PIN, sit out of events).
import { useState, type FormEvent } from 'react';
import { ApiRequestError } from '../../lib/api-client';
import { createToken, credentials, tokenHash } from '../../lib/device';
import { gameNightApi } from './game-night-api';

const PIN = /^\d{4,8}$/;

function messageOf(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

/** "Take admin control" on a device that does not have it: enter the admin PIN. */
export function AdminClaim({
  code,
  onClaimed,
}: {
  code: string;
  onClaimed: (adminToken: string) => void;
}) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function claim(event: FormEvent) {
    event.preventDefault();
    if (!PIN.test(pin)) return;
    setBusy(true);
    setError('');
    try {
      const token = createToken();
      await gameNightApi.claimAdmin(code, pin, tokenHash(token));
      credentials.setAdminToken(code, token);
      setPin('');
      onClaimed(token);
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError && cause.code === 'WRONG_PIN'
          ? 'That is not the admin PIN.'
          : messageOf(cause, 'Could not take admin control.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="panel admin-claim">
      <summary>Are you the admin?</summary>
      <form className="stack" aria-label="Take admin control" onSubmit={claim}>
        <label htmlFor="admin-claim-pin">Admin PIN</label>
        <div className="form-row">
          <input
            id="admin-claim-pin"
            className="field"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
          />
          <button className="button" type="submit" disabled={busy || !PIN.test(pin)}>
            Take admin control
          </button>
        </div>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
      </form>
    </details>
  );
}

/** The admin's Settings tab: change the admin PIN and sit out of events. */
export function AdminSettings({
  code,
  hasPlayer,
  sitsOut,
  completed,
  onChanged,
}: {
  code: string;
  /** Whether the admin has checked in as a player from an admin device. */
  hasPlayer: boolean;
  sitsOut: boolean;
  completed: boolean;
  onChanged: () => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState('');
  // The sit-out switch shows its new setting at once while it is being saved.
  const [savingSitOut, setSavingSitOut] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function run(name: string, action: () => Promise<void>, done: string) {
    setBusy(name);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(done);
    } catch (cause) {
      setError(messageOf(cause, 'That did not work.'));
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="panel stack" aria-labelledby="admin-settings-heading">
      <h2 id="admin-settings-heading">Admin settings</h2>
      <form
        className="stack"
        aria-label="Change the admin PIN"
        onSubmit={(event) => {
          event.preventDefault();
          if (!PIN.test(pin)) return;
          void run(
            'pin',
            async () => {
              await gameNightApi.changeAdminPin(code, pin);
              setPin('');
            },
            'The admin PIN is changed.',
          );
        }}
      >
        <label htmlFor="admin-new-pin">New admin PIN (4 to 8 digits)</label>
        <div className="form-row">
          <input
            id="admin-new-pin"
            className="field"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
          />
          <button
            className="button secondary"
            type="submit"
            disabled={busy !== '' || !PIN.test(pin)}
          >
            Change PIN
          </button>
        </div>
      </form>
      {hasPlayer && !completed && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={savingSitOut ?? sitsOut}
            disabled={busy !== ''}
            onChange={(event) => {
              const sitOut = event.target.checked;
              setSavingSitOut(sitOut);
              void run(
                'sit-out',
                async () => {
                  await gameNightApi.setAdminSitOut(code, sitOut);
                  await onChanged();
                },
                sitOut
                  ? 'You sit out of events that start from now on.'
                  : 'You play in events that start from now on.',
              ).finally(() => setSavingSitOut(null));
            }}
          />
          Sit out of events (you still run them)
        </label>
      )}
      {message && (
        <p className="muted" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
