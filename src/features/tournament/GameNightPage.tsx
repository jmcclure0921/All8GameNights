import { useState } from 'react';
import { CheckInPanel } from '../check-in/CheckInPanel';
import { PlayersPanel } from '../roster/PlayersPanel';
import { AdjustmentForm } from '../scoring/AdjustmentForm';
import { Scoreboard } from '../scoring/Scoreboard';
import { EventHost, EventResults } from './EventHost';
import { EventList } from './EventList';
import { gameNightApi } from './game-night-api';
import { HostControls } from './HostControls';
import { JoinPanel } from './JoinPanel';
import { useTournament } from './useTournament';
import { ErrorState, LoadingState } from '../../components/Feedback';
import { deriveWinners } from '../history/leaderboard-utils';

interface GameNightPageProps {
  spectatorCode: string;
  hostCapability: string | null;
  onLeave: () => void;
}

export function GameNightPage({ spectatorCode, hostCapability, onLeave }: GameNightPageProps) {
  const { gameNight, error, loading, refresh, refreshEvent, liveFor, setError, realtimeConnected } =
    useTournament(spectatorCode);
  const [busyAction, setBusyAction] = useState('');
  const isHost = Boolean(hostCapability);
  const self =
    gameNight?.viewer?.role === 'player'
      ? (gameNight.participants.find(({ id }) => id === gameNight.viewer?.participantId) ?? null)
      : null;
  const standings = gameNight?.participants.filter((participant) => !participant.removed) ?? [];
  const liveEvent =
    gameNight?.events.find((event) => event.status === 'active' || event.status === 'forming') ??
    null;
  const pastEvents =
    gameNight?.events.filter((event) => event.status === 'finished' && event.results) ?? [];

  async function completeGame() {
    if (!hostCapability || !window.confirm('End this tournament and save the final scores?'))
      return;
    setBusyAction('complete');
    try {
      await gameNightApi.complete(spectatorCode, hostCapability);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete this tournament.');
    } finally {
      setBusyAction('');
    }
  }

  if (loading) return <LoadingState message="Loading tournament…" />;
  if (!gameNight) {
    return (
      <section className="panel stack">
        <ErrorState
          title="Tournament unavailable"
          message={error || 'This tournament could not be found.'}
        />
        <button className="button secondary" onClick={onLeave}>
          Back to start
        </button>
      </section>
    );
  }

  return (
    <>
      <div className="host-toolbar">
        <div>
          <div className="eyebrow">
            {gameNight.status === 'completed'
              ? 'Tournament complete'
              : isHost
                ? 'Admin view'
                : self
                  ? 'Player view'
                  : 'Spectator view'}
          </div>
          <h1>{gameNight.status === 'completed' ? 'Final standings' : 'Game night is on'}</h1>
        </div>
        <button className="button secondary small" onClick={onLeave}>
          Leave board
        </button>
      </div>
      <p className="muted" role="status" style={{ maxWidth: 1000, margin: '0 auto 14px' }}>
        {realtimeConnected
          ? 'Live updates connected.'
          : 'Reconnecting to live updates; the board will refresh automatically.'}
      </p>
      {isHost && gameNight.status !== 'completed' && (
        <div style={{ maxWidth: 1000, margin: '0 auto 18px' }}>
          <JoinPanel code={spectatorCode} />
        </div>
      )}
      {error && (
        <p className="alert" role="alert" style={{ maxWidth: 1000, margin: '0 auto 16px' }}>
          {error}
        </p>
      )}
      {!isHost && (
        <div style={{ maxWidth: 1000, margin: '0 auto 18px' }}>
          <CheckInPanel
            code={spectatorCode}
            self={self}
            open={gameNight.status !== 'completed'}
            onChanged={refresh}
          />
        </div>
      )}
      {liveEvent && (
        <div style={{ maxWidth: 1000, margin: '0 auto 18px' }}>
          <EventHost
            code={spectatorCode}
            event={liveEvent}
            participants={gameNight.participants}
            viewerParticipantId={gameNight.viewer?.participantId ?? null}
            live={liveFor(liveEvent.id)}
            refresh={() => refreshEvent(liveEvent.id)}
            onChanged={refresh}
            onError={setError}
          />
        </div>
      )}
      <div className="game-layout">
        {gameNight.status === 'setup' && isHost && hostCapability && (
          <HostControls
            spectatorCode={spectatorCode}
            hostCapability={hostCapability}
            status="setup"
            participants={standings}
            onChanged={refresh}
            onError={setError}
          />
        )}
        {gameNight.status === 'setup' && !isHost && (
          <section className="panel">
            <p className="muted">
              The admin is setting up the tournament. Events will appear here when it starts.
            </p>
          </section>
        )}
        {gameNight.status !== 'completed' && isHost && (
          <>
            <PlayersPanel
              code={spectatorCode}
              participants={gameNight.participants}
              pending={gameNight.pending}
              onChanged={refresh}
              onError={setError}
            />
            <EventList
              code={spectatorCode}
              gameNight={gameNight}
              onChanged={refresh}
              onError={setError}
            />
          </>
        )}
        {gameNight.status !== 'setup' && (
          <Scoreboard code={spectatorCode} participants={standings} />
        )}
        {gameNight.status === 'active' && isHost && (
          <AdjustmentForm
            code={spectatorCode}
            participants={standings}
            onChanged={refresh}
            onError={setError}
          />
        )}
        {!isHost && pastEvents.length > 0 && (
          <section className="panel stack" aria-labelledby="past-events-heading">
            <h2 id="past-events-heading">Event results</h2>
            {pastEvents.map((event) => (
              <div key={event.id}>
                <strong>{event.title}</strong>
                <EventResults event={event} participants={gameNight.participants} />
              </div>
            ))}
          </section>
        )}
        {gameNight.status === 'completed' && (
          <section className="panel">
            <div className="eyebrow">Winners</div>
            <h2>
              {deriveWinners(gameNight.participants)
                .map(({ displayName }) => displayName)
                .join(' & ')}
            </h2>
            <p className="muted">Final scores are saved to the Hall of Fame.</p>
          </section>
        )}
        {isHost && gameNight.status === 'active' && hostCapability && (
          <section className="panel stack">
            <div>
              <div className="eyebrow">Ready to call it?</div>
              <h2>Finish the tournament</h2>
            </div>
            <button
              className="button secondary"
              disabled={busyAction === 'complete' || Boolean(liveEvent)}
              onClick={completeGame}
            >
              End tournament
            </button>
          </section>
        )}
      </div>
    </>
  );
}
