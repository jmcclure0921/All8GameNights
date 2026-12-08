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
