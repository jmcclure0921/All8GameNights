import { useEffect, useState } from 'react';
import { onCredentialRejected } from '../lib/api-client';
import { credentials } from '../lib/device';
import { codeFromAddress } from '../lib/join-link';
import { GameNightPage } from '../features/tournament/GameNightPage';
import { HostSetup } from '../features/tournament/HostSetup';
import { LeaderboardPage } from '../features/history/LeaderboardPage';
import { LibraryPage } from '../features/library/LibraryPage';

type Page = 'home' | 'leaderboard' | 'library' | 'game';

function clearCodeFromAddress() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code')) return;
  url.searchParams.delete('code');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

/** `?display=1`: the shared screen, read-only and without this device's credentials. */
function displayFromAddress(search: string) {
  return new URLSearchParams(search).get('display') === '1';
}

export function App() {
  const [initialCode] = useState(() => codeFromAddress(window.location.search));
  const [display] = useState(
    () => Boolean(initialCode) && displayFromAddress(window.location.search),
  );
  const [page, setPage] = useState<Page>(initialCode ? 'game' : 'home');
  const [spectatorCode, setSpectatorCode] = useState<string | null>(initialCode);
  const [hostCapability, setHostCapability] = useState<string | null>(() =>
    initialCode && !display ? credentials.getAdminToken(initialCode) : null,
  );

  // A rejected admin token has been discarded by the API client; drop admin controls too.
  useEffect(
    () =>
      onCredentialRejected((rejection) => {
        if (rejection.credential === 'admin') setHostCapability(null);
      }),
    [],
  );

  return (
    <div className="site-shell">
      {/* The shared display has no controls: its own header replaces this bar. */}
      {!display && (
        <header className="topbar">
          <button className="brand" onClick={() => setPage(spectatorCode ? 'game' : 'home')}>
            <span className="brand-mark" aria-hidden="true">
              ★
            </span>
            <span>
              Game Night <strong>Showdown</strong>
            </span>
          </button>
          <nav aria-label="Main navigation">
            <button
              className={page === 'home' || page === 'game' ? 'nav-link active' : 'nav-link'}
              onClick={() => setPage(spectatorCode ? 'game' : 'home')}
            >
              Play
            </button>
            <button
              className={page === 'leaderboard' ? 'nav-link active' : 'nav-link'}
              onClick={() => setPage('leaderboard')}
            >
              Hall of Fame
            </button>
            <button
              className={page === 'library' ? 'nav-link active' : 'nav-link'}
              onClick={() => setPage('library')}
            >
              Libraries
            </button>
          </nav>
        </header>
      )}

      <main>
        {page === 'home' && !spectatorCode && (
          <HostSetup
            onCreated={(code, capability) => {
              setSpectatorCode(code);
              setHostCapability(capability);
              setPage('game');
            }}
            onJoin={(code) => {
              setSpectatorCode(code);
              // A device that created or claimed this tournament keeps admin control.
              setHostCapability(credentials.getAdminToken(code));
              setPage('game');
            }}
          />
        )}
        {page === 'game' && spectatorCode && (
          <GameNightPage
            spectatorCode={spectatorCode}
            hostCapability={hostCapability}
            display={display}
            onAdminClaimed={setHostCapability}
            onLeave={() => {
              clearCodeFromAddress();
              setSpectatorCode(null);
              setHostCapability(null);
              setPage('home');
            }}
          />
        )}
        {page === 'leaderboard' && <LeaderboardPage />}
        {page === 'library' && !display && <LibraryPage />}
      </main>
    </div>
  );
}
