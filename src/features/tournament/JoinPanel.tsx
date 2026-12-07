import { useMemo } from 'react';
import { encode } from 'uqr';
import { joinAddress, qrPath } from '../../lib/join-link';
import { LocalhostWarning } from './CreateTournament';

export function JoinQr({ address, label }: { address: string; label: string }) {
  const { size, path } = useMemo(() => {
    const result = encode(address, { ecc: 'M', border: 2 });
    return { size: result.size, path: qrPath(result.data) };
  }, [address]);
  return (
    <svg
      className="join-qr"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

/** The join QR code and six-digit code, encoding the address this screen is using. */
export function JoinPanel({ code }: { code: string }) {
  const address = joinAddress(code, window.location);
  return (
    <section className="panel join-panel" aria-labelledby="join-panel-heading">
      <JoinQr address={address} label={`QR code to join tournament ${code}`} />
      <div className="stack">
        <div>
          <div className="eyebrow">Join in</div>
          <h2 id="join-panel-heading">Scan to check in</h2>
        </div>
        <p className="muted">Or open {window.location.host} and enter the code:</p>
        <code className="share-code">{code}</code>
        <LocalhostWarning hostname={window.location.hostname} />
        <p className="muted">Admin control is remembered on this device.</p>
      </div>
    </section>
  );
}
