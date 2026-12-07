import { useEffect, useState } from 'react';
import { onCredentialRejected } from '../lib/api-client';
import { credentials } from '../lib/device';
import { GameNightPage } from '../features/tournament/GameNightPage';
import { HostSetup } from '../features/tournament/HostSetup';
import { LeaderboardPage } from '../features/history/LeaderboardPage';

type Page = 'home' | 'leaderboard' | 'game';

export function App() {
  const [page, setPage] = useState<Page>('home');
  const [spectatorCode, setSpectatorCode] = useState<string | null>(null);
  const [hostCapability, setHostCapability] = useState<string | null>(null);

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
        </nav>
      </header>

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
            onLeave={() => {
              setSpectatorCode(null);
              setHostCapability(null);
              setPage('home');
            }}
          />
        )}
        {page === 'leaderboard' && <LeaderboardPage />}
      </main>
    </div>
  );
}
