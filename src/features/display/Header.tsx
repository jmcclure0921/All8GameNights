// The display's header, always on screen: the Wi-Fi code first (when the admin saved Wi-Fi
// details), then the join code, each labelled with its text beside it. Large in the lobby
// and between events so it scans from across the room; a slim strip while an event runs.
import { joinAddress } from '../../lib/join-link';
import { securityLabel, wifiCodeText, type WifiDetails } from '../../lib/wifi-code';
import { JoinQr } from '../tournament/JoinPanel';

export function DisplayHeader({
  code,
  wifi,
  slim,
}: {
  code: string;
  wifi: WifiDetails | null;
  slim: boolean;
}) {
  const address = joinAddress(code, window.location);
  return (
    <section
      className={slim ? 'display-header slim' : 'display-header'}
      aria-label="How to join"
      data-size={slim ? 'slim' : 'large'}
    >
      {wifi && (
        <div className="display-code" aria-label="Wi-Fi">
          <JoinQr address={wifiCodeText(wifi)} label={`Wi-Fi code for ${wifi.ssid}`} />
          <div className="display-code-text">
            <div className="eyebrow">{slim ? 'Wi-Fi' : 'Step 1 · Get on the Wi-Fi'}</div>
            <div>
              Network <strong>{wifi.ssid}</strong>
            </div>
            {wifi.security === 'nopass' || !wifi.password ? (
              <div className="muted">{securityLabel(wifi.security)}</div>
            ) : (
              <div>
                Password <strong className="display-secret">{wifi.password}</strong>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="display-code" aria-label="Join">
        <JoinQr address={address} label={`Join code ${code}`} />
        <div className="display-code-text">
          <div className="eyebrow">
            {slim ? 'Join' : wifi ? 'Step 2 · Join the tournament' : 'Join the tournament'}
          </div>
          <div>
            Open <strong>{window.location.host}</strong> and enter
          </div>
          <div className="display-join-code">{code}</div>
        </div>
      </div>
    </section>
  );
}
