import { useState } from 'react';
import { CheckInPanel } from '../check-in/CheckInPanel';
import { DisplayShell } from '../display/DisplayShell';
import { LeaderboardPage } from '../history/LeaderboardPage';
import { PlayersPanel } from '../roster/PlayersPanel';
import { FixedTeamsPanel } from '../teams/Forming';
import { HostOfferControls } from '../hosts/HostControls';
import { AdjustmentForm } from '../scoring/AdjustmentForm';
import { CorrectionForm } from '../scoring/CorrectionForm';
import { Scoreboard } from '../scoring/Scoreboard';
import { AdminClaim, AdminSettings } from './AdminClaim';
import { EventHost } from './EventHost';
import { EventList } from './EventList';
import { gameNightApi } from './game-night-api';
import { HostControls } from './HostControls';
import { JoinPanel } from './JoinPanel';
import { PlayerHome } from './PlayerHome';
import { DisplayLink, Housekeeping, TieChoice, WifiSettings } from './Settings';
import { TieBreak } from './TieBreak';
import { listedEvents, liveEventOf } from './live-event';
import { ApiRequestError } from '../../lib/api-client';
import { SpectatorHome } from './SpectatorHome';
import { defaultTab, TAB_LABELS, tabsFor, type ScreenRole, type TournamentTab } from './tabs';
import { useTournament } from './useTournament';
import { ErrorState, LoadingState } from '../../components/Feedback';

interface GameNightPageProps {
  spectatorCode: string;
  hostCapability: string | null;
  /** The shared display: read-only, sends no credentials, no tabs. */
  display?: boolean;
  onAdminClaimed?: (adminToken: string) => void;
  onLeave: () => void;
}

export function GameNightPage({
  spectatorCode,
  hostCapability,
  display = false,
  onAdminClaimed,
  onLeave,
}: GameNightPageProps) {
  const { gameNight, error, loading, refresh, refreshEvent, liveFor, setError, realtimeConnected } =
    useTournament(spectatorCode, display);
  const [busyAction, setBusyAction] = useState('');
  // Ending with players level on the top score asks how to settle it.
  const [tieQuestion, setTieQuestion] = useState('');
  // The chosen tab holds until the tournament starts or ends, or a new event starts; then
  // the screen opens the right tab again. A tab that goes away falls back the same way.
  const [choice, setChoice] = useState<{
    tab: TournamentTab;
    status: string;
    liveEventId: string | null;
  } | null>(null);
  const isHost = Boolean(hostCapability) && !display;
  const self =
    !display && gameNight?.viewer?.role === 'player'
      ? (gameNight.participants.find(({ id }) => id === gameNight.viewer?.participantId) ?? null)
      : null;
  const adminPlayer =
    isHost && gameNight?.adminParticipantId
      ? (gameNight.participants.find(({ id }) => id === gameNight.adminParticipantId) ?? null)
      : null;
  const standings = gameNight?.participants.filter((participant) => !participant.removed) ?? [];
  const liveEvent = liveEventOf(gameNight?.events);
  const role: ScreenRole = isHost ? 'admin' : self ? 'player' : 'spectator';

  async function completeGame(ties?: 'joint' | 'tiebreak') {
    if (!hostCapability) return;
    if (!ties && !window.confirm('End this tournament and save the final scores?')) return;
    setBusyAction('complete');
    try {
      await gameNightApi.complete(spectatorCode, hostCapability, ties);
      setTieQuestion('');
      await refresh();
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.code === 'TIE_UNDECIDED') {
        setTieQuestion(cause.message);
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not complete this tournament.');
      }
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

  const context = { role, status: gameNight.status, hasLiveEvent: Boolean(liveEvent) };
  const tabs = tabsFor(context);
  const liveEventId = liveEvent?.id ?? null;
  const tab =
    !choice ||
    choice.status !== gameNight.status ||
    (liveEventId !== null && liveEventId !== choice.liveEventId) ||
    !tabs.includes(choice.tab)
      ? defaultTab(context)
      : choice.tab;
  const selectTab = (next: TournamentTab) =>
    setChoice({ tab: next, status: gameNight.status, liveEventId });

  const liveEventPanel =
    liveEvent?.status === 'tiebreak' ? (
      <TieBreak
        code={spectatorCode}
        event={liveEvent}
        events={gameNight.events}
        participants={gameNight.participants}
        viewerParticipantId={display ? null : (gameNight.viewer?.participantId ?? null)}
        display={display}
        liveFor={liveFor}
        refreshEvent={refreshEvent}
        onChanged={refresh}
        onError={setError}
      />
    ) : (
      liveEvent && (
        <EventHost
          code={spectatorCode}
          event={liveEvent}
          participants={gameNight.participants}
          viewerParticipantId={display ? null : (gameNight.viewer?.participantId ?? null)}
          live={liveFor(liveEvent.id)}
          display={display}
          lateArrivals={display ? undefined : gameNight.pending?.lateArrivals}
          refresh={(loaded) => refreshEvent(liveEvent.id, loaded)}
          onChanged={refresh}
          onError={setError}
        />
      )
    );

  if (display) {
    return (
      <DisplayShell
        code={spectatorCode}
        gameNight={gameNight}
        liveEvent={liveEvent}
        liveEventPanel={liveEventPanel}
        connected={realtimeConnected}
      />
    );
  }

  // Something needs this screen's attention on another tab.
  const myId = self?.id ?? adminPlayer?.id ?? null;
  const eventNeedsMe = Boolean(
    liveEvent &&
    tab !== 'event' &&
    (liveEvent.viewerIsHost ||
      (myId !== null && liveEvent.attention?.participantIds.includes(myId))),
  );
  const waitingOnAdmin =
    (gameNight.pending?.moveRequests.length ?? 0) + (gameNight.pending?.lateArrivals.length ?? 0);

  return (
    <>
      <div className="host-toolbar">
        <div>
          <div className="eyebrow">
            {gameNight.status === 'completed'
              ? 'Tournament complete'
              : display
                ? 'Display'
                : isHost
                  ? 'Admin view'
                  : self
                    ? 'Player view'
                    : 'Spectator view'}
          </div>
          <h1>{gameNight.status === 'completed' ? 'Final standings' : 'Game night is on'}</h1>
        </div>
        {!display && (
          <button className="button secondary small" onClick={onLeave}>
            Leave board
          </button>
        )}
      </div>
      <p className="muted" role="status" style={{ maxWidth: 1000, margin: '0 auto 14px' }}>
        {realtimeConnected
          ? 'Live updates connected.'
          : 'Reconnecting to live updates; the board will refresh automatically.'}
      </p>
      {error && (
        <p className="alert" role="alert" style={{ maxWidth: 1000, margin: '0 auto 16px' }}>
          {error}
        </p>
      )}
      {!isHost && !display && (
        <div style={{ maxWidth: 1000, margin: '0 auto 18px' }}>
          <CheckInPanel
            code={spectatorCode}
            self={self}
            open={gameNight.status !== 'completed'}
            onChanged={refresh}
          />
        </div>
      )}

      {display ? (
        <SpectatorHome
          code={spectatorCode}
          gameNight={gameNight}
          tab={tab}
          liveEventPanel={liveEventPanel}
          display
        />
      ) : (
        <>
          {(eventNeedsMe || (isHost && waitingOnAdmin > 0 && tab !== 'players')) && (
            <div className="attention-prompt" role="alert">
              {eventNeedsMe && liveEvent && (
                <p>
                  {liveEvent.attention?.message ?? `${liveEvent.title} is running.`}{' '}
                  <button className="button small" onClick={() => selectTab('event')}>
                    Go to the event
                  </button>
                </p>
              )}
              {isHost && waitingOnAdmin > 0 && tab !== 'players' && (
                <p>
                  {waitingOnAdmin === 1
                    ? 'A player is waiting for you.'
                    : `${waitingOnAdmin} players are waiting for you.`}{' '}
                  <button className="button small" onClick={() => selectTab('players')}>
                    Go to Players
                  </button>
                </p>
              )}
            </div>
          )}
          <div className="tab-bar" role="tablist" aria-label="Tournament">
            {tabs.map((name) => (
              <button
                key={name}
                id={`tab-${name}`}
                role="tab"
                aria-selected={tab === name}
                aria-controls="tournament-tab-panel"
                className={tab === name ? 'tab active' : 'tab'}
                onClick={() => selectTab(name)}
              >
                {TAB_LABELS[name]}
              </button>
            ))}
          </div>
          <div id="tournament-tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'hall' ? (
              <LeaderboardPage />
            ) : isHost && hostCapability ? (
              <div className="game-layout">
                {tab === 'event' && liveEvent && (
                  <section className="panel">
                    <HostOfferControls
                      code={spectatorCode}
                      gameNight={gameNight}
                      event={liveEvent}
                      onChanged={refresh}
                      onError={setError}
                    />
                  </section>
                )}
                {tab === 'event' && liveEventPanel}
                {tab === 'events' && (
                  <>
                    {gameNight.status === 'setup' && (
                      <section className="panel">
                        <p className="muted">
                          Start the tournament on the Players tab, then add and run events here.
                        </p>
                      </section>
                    )}
                    {gameNight.status !== 'completed' && (
                      <EventList
                        code={spectatorCode}
                        gameNight={gameNight}
                        onChanged={refresh}
                        onError={setError}
                      />
                    )}
                    {gameNight.status === 'active' && (
                      <section className="panel stack">
                        <div>
                          <div className="eyebrow">Ready to call it?</div>
                          <h2>Finish the tournament</h2>
                        </div>
                        <button
                          className="button secondary"
                          disabled={busyAction === 'complete' || Boolean(liveEvent)}
                          onClick={() => void completeGame()}
                        >
                          End tournament
                        </button>
                      </section>
                    )}
                    {gameNight.status === 'active' && tieQuestion && !liveEvent && (
                      <TieChoice
                        question={tieQuestion}
                        busy={busyAction === 'complete'}
                        onChoose={(ties) => void completeGame(ties)}
                        onCancel={() => setTieQuestion('')}
                      />
                    )}
                  </>
                )}
                {tab === 'scores' && (
                  <>
                    {gameNight.status !== 'setup' && (
                      <Scoreboard code={spectatorCode} participants={standings} />
                    )}
                    {gameNight.status === 'active' && (
                      <CorrectionForm
                        code={spectatorCode}
                        events={listedEvents(gameNight.events).filter(
                          (event) => event.status === 'finished' && event.role !== 'tiebreaker',
                        )}
                        participants={gameNight.participants}
                        onChanged={refresh}
                        onError={setError}
                      />
                    )}
                    {gameNight.status === 'active' && (
                      <AdjustmentForm
                        code={spectatorCode}
                        participants={standings}
                        onChanged={refresh}
                        onError={setError}
                      />
                    )}
                  </>
                )}
                {tab === 'players' && (
                  <>
                    {gameNight.status !== 'completed' && <JoinPanel code={spectatorCode} />}
                    {gameNight.status === 'setup' && (
                      <HostControls
                        spectatorCode={spectatorCode}
                        hostCapability={hostCapability}
                        status="setup"
                        participants={standings}
                        onChanged={refresh}
                        onError={setError}
                      />
                    )}
                    {gameNight.status !== 'completed' && gameNight.fixedTeams && (
                      <FixedTeamsPanel
                        code={spectatorCode}
                        fixedTeams={gameNight.fixedTeams}
                        participants={gameNight.participants}
                        locked={Boolean(liveEvent)}
                        onChanged={refresh}
                        onError={setError}
                      />
                    )}
                    {gameNight.status !== 'completed' && (
                      <PlayersPanel
                        code={spectatorCode}
                        participants={gameNight.participants}
                        pending={gameNight.pending}
                        onChanged={refresh}
                        onError={setError}
                      />
                    )}
                  </>
                )}
                {tab === 'settings' && (
                  <>
                    {gameNight.status !== 'completed' && <JoinPanel code={spectatorCode} />}
                    {gameNight.status !== 'completed' && (
                      <>
                        <WifiSettings
                          code={spectatorCode}
                          wifi={gameNight.wifi ?? null}
                          onChanged={refresh}
                        />
                        <DisplayLink code={spectatorCode} />
                      </>
                    )}
                    <Housekeeping
                      code={spectatorCode}
                      completed={gameNight.status === 'completed'}
                      onChanged={refresh}
                      onDeleted={onLeave}
                    />
                    <AdminSettings
                      code={spectatorCode}
                      hasPlayer={Boolean(adminPlayer)}
                      sitsOut={Boolean(gameNight.adminSitsOut)}
                      completed={gameNight.status === 'completed'}
                      onChanged={refresh}
                    />
                    <section className="panel stack" aria-labelledby="admin-plays-heading">
                      <h2 id="admin-plays-heading">Play as well</h2>
                      <p className="muted">
                        Check in as a player on this device to play in events too.
                      </p>
                      <CheckInPanel
                        code={spectatorCode}
                        self={adminPlayer}
                        open={gameNight.status !== 'completed'}
                        onChanged={refresh}
                      />
                    </section>
                  </>
                )}
              </div>
            ) : self ? (
              <PlayerHome
                code={spectatorCode}
                gameNight={gameNight}
                self={self}
                tab={tab}
                liveEvent={liveEvent}
                liveEventPanel={liveEventPanel}
                onChanged={refresh}
                onError={setError}
              />
            ) : (
              <SpectatorHome
                code={spectatorCode}
                gameNight={gameNight}
                tab={tab}
                liveEventPanel={liveEventPanel}
                display={false}
              />
            )}
          </div>
          {gameNight.status === 'completed' && (
            <section className="panel" style={{ maxWidth: 1000, margin: '18px auto 0' }}>
              <div className="eyebrow">Winners</div>
              <h2>
                {(gameNight.winners ?? []).length > 0
                  ? (gameNight.winners ?? []).map(({ displayName }) => displayName).join(' & ')
                  : 'Nobody scored, so nobody won.'}
              </h2>
              <p className="muted">Final scores are saved to the Hall of Fame.</p>
            </section>
          )}
          {!isHost && onAdminClaimed && (
            <div style={{ maxWidth: 1000, margin: '18px auto 0' }}>
              <AdminClaim
                code={spectatorCode}
                onClaimed={(adminToken) => {
                  onAdminClaimed(adminToken);
                  // Reload as the admin: the snapshot now includes the admin-only parts.
                  void refresh().catch(() => undefined);
                }}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
