// The admin's tournament settings for the shared screen: the Wi-Fi details its header shows
// as a scannable code, and the link that opens the display.
import { useState, type FormEvent } from 'react';
import { displayAddress } from '../../lib/join-link';
import { securityLabel, type WifiDetails } from '../../lib/wifi-code';
import { gameNightApi } from './game-night-api';

export function WifiSettings({
  code,
  wifi,
  onChanged,
}: {
  code: string;
  wifi: WifiDetails | null;
  onChanged(): Promise<void> | void;
}) {
  const [ssid, setSsid] = useState(wifi?.ssid ?? '');
  const [password, setPassword] = useState(wifi?.password ?? '');
  const [security, setSecurity] = useState(wifi?.security ?? 'WPA');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function save(next: WifiDetails | null, done: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await gameNightApi.setWifi(code, next);
      await onChanged();
      setMessage(done);
      if (!next) {
        setSsid('');
        setPassword('');
        setSecurity('WPA');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the Wi-Fi details.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save(
      { ssid, password: security === 'nopass' ? null : password, security },
      'The display now shows these Wi-Fi details.',
    );
  }

  return (
    <section className="panel stack" aria-labelledby="wifi-settings-heading">
      <h2 id="wifi-settings-heading">Wi-Fi for guests</h2>
      <p className="muted">
        The shared display shows a code that joins this network, before the join code. Anyone who
        can open this tournament can read these details, which is fine only because the site is
        reachable from the home network alone.
      </p>
      {wifi && (
        <p>
          Showing <strong>{wifi.ssid}</strong> ({securityLabel(wifi.security)}).
        </p>
      )}
      <form className="stack" aria-label="Wi-Fi details" onSubmit={submit}>
        <label>
          Network name
          <input
            className="field"
            value={ssid}
            maxLength={32}
            autoComplete="off"
            onChange={(change) => setSsid(change.target.value)}
          />
        </label>
        <label>
          Security
          <select
            className="field"
            value={security}
            onChange={(change) => setSecurity(change.target.value)}
          >
            <option value="WPA">WPA/WPA2</option>
            <option value="WEP">WEP</option>
            <option value="nopass">None (open network)</option>
          </select>
        </label>
        {security !== 'nopass' && (
          <label>
            Wi-Fi password
            <input
              className="field"
              value={password}
              maxLength={63}
              autoComplete="off"
              onChange={(change) => setPassword(change.target.value)}
            />
          </label>
        )}
        <div className="actions">
          <button className="button" type="submit" disabled={busy || !ssid.trim()}>
            Save Wi-Fi details
          </button>
          {wifi && (
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => void save(null, 'The display no longer shows Wi-Fi details.')}
            >
              Clear Wi-Fi details
            </button>
          )}
        </div>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </form>
    </section>
  );
}

export function DisplayLink({ code }: { code: string }) {
  const address = displayAddress(code, window.location);
  return (
    <section className="panel stack" aria-labelledby="display-link-heading">
      <h2 id="display-link-heading">Shared display</h2>
      <p className="muted">
        Open this on the TV. It needs no PIN or check-in and shows only what everyone in the room
        may see.
      </p>
      <a className="button secondary" href={address} target="_blank" rel="noreferrer">
        Open the display
      </a>
      <code className="small-text">{address}</code>
    </section>
  );
}

/** Reopening a completed tournament and deleting one, each behind the admin PIN. */
export function Housekeeping({
  code,
  completed,
  onChanged,
  onDeleted,
}: {
  code: string;
  completed: boolean;
  onChanged(): Promise<void> | void;
  onDeleted(): void;
}) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const validPin = /^\d{4,8}$/.test(pin);

  async function run(work: () => Promise<void>, failure: string) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack" aria-labelledby="housekeeping-heading">
      <h2 id="housekeeping-heading">Fix or remove this tournament</h2>
      <p className="muted">
        {completed
          ? 'Reopen it to correct results or play on; it leaves the Hall of Fame until it is ended again. '
          : ''}
        Deleting removes the tournament, its events, and its scores for good. Player profiles stay.
      </p>
      <label>
        Admin PIN
        <input
          className="field"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(change) => setPin(change.target.value)}
        />
      </label>
      <div className="actions">
        {completed && (
          <button
            className="button secondary"
            disabled={busy || !validPin}
            onClick={() => {
              if (!window.confirm('Reopen this tournament?')) return;
              void run(async () => {
                await gameNightApi.reopen(code, pin);
                setPin('');
                await onChanged();
              }, 'Could not reopen the tournament.');
            }}
          >
            Reopen tournament
          </button>
        )}
        <button
          className="button secondary"
          disabled={busy || !validPin}
          onClick={() => {
            if (
              !window.confirm(
                'Delete this tournament with all its events and scores? This cannot be undone.',
              )
            ) {
              return;
            }
            void run(async () => {
              await gameNightApi.remove(code, pin);
              onDeleted();
            }, 'Could not delete the tournament.');
          }}
        >
          Delete tournament
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

/**
 * Ending a tournament with players level on the top score: they share the win, or the
 * admin hosts a tie-breaker among them and the tournament ends when it reports.
 */
export function TieChoice({
  question,
  busy,
  onChoose,
  onCancel,
}: {
  question: string;
  busy: boolean;
  onChoose(ties: 'joint' | 'tiebreak'): void;
  onCancel(): void;
}) {
  return (
    <section className="panel stack" aria-label="Tie for the win">
      <h2>Tie for the win</h2>
      <p>{question}</p>
      <div className="actions">
        <button className="button" disabled={busy} onClick={() => onChoose('joint')}>
          Joint winners
        </button>
        <button className="button" disabled={busy} onClick={() => onChoose('tiebreak')}>
          Play a tie-breaker
        </button>
        <button className="button secondary" disabled={busy} onClick={onCancel}>
          Not yet
        </button>
      </div>
    </section>
  );
}
