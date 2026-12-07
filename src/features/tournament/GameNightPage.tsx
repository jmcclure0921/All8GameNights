import { useCallback, useState } from 'react';
import { ChallengePanel } from '../challenge/ChallengePanel';
import { CheckInPanel } from '../check-in/CheckInPanel';
import { PlayersPanel } from '../roster/PlayersPanel';
import { ChallengeTimer } from '../timer/ChallengeTimer';
import { gameNightApi } from './game-night-api';
import { HostControls } from './HostControls';
import { JoinPanel } from './JoinPanel';
import { Scoreboard } from './Scoreboard';
import { TeamControls } from './TeamControls';
import { useLiveGameNight } from './useLiveGameNight';
import { ErrorState, LoadingState } from '../../components/Feedback';
import { deriveWinners } from '../history/leaderboard-utils';

interface GameNightPageProps {
  spectatorCode: string;
  hostCapability: string | null;
  onLeave: () => void;
}

export function GameNightPage({ spectatorCode, hostCapability, onLeave }: GameNightPageProps) {
  const { gameNight, error, loading, refresh, setError, realtimeConnected } =
    useLiveGameNight(spectatorCode);
  const [busyAction, setBusyAction] = useState('');
  const isHost = Boolean(hostCapability);
  const self =
    gameNight?.viewer?.role === 'player'
      ? (gameNight.participants.find(({ id }) => id === gameNight.viewer?.participantId) ?? null)
      : null;
  const standings = gameNight?.participants.filter((participant) => !participant.removed) ?? [];
  const exhausted = Boolean(
    gameNight && gameNight.challengeRounds.length >= gameNight.availableChallengeCount,
  );

  const onScore = useCallback(
    async (participantId: string, delta: number) => {
      try {
        await gameNightApi.updateScore(spectatorCode, participantId, delta);
        await refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not update score.');
      }
    },
    [refresh, setError, spectatorCode],
  );

  async function drawChallenge(participantId: string) {
    if (!hostCapability) return;
    setBusyAction(`draw:${participantId}`);
    try {
      await gameNightApi.drawChallenge(spectatorCode, hostCapability, participantId);
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not draw a challenge.';
      setError(message);
    } finally {
      setBusyAction('');
    }
  }

  async function timerAction(
    roundId: string,
    action: 'start' | 'pause' | 'resume' | 'reset' | 'finish',
    durationSeconds?: number,
  ) {
    if (!hostCapability) return;
    setBusyAction(`timer:${roundId}`);
    try {
      await gameNightApi.timer(spectatorCode, hostCapability, roundId, action, durationSeconds);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the timer.');
    } finally {
      setBusyAction('');
    }
  }

  async function completeGame() {
    if (!hostCapability || !window.confirm('End this game night and save the final scores?'))
      return;
    setBusyAction('complete');
    try {
      await gameNightApi.complete(spectatorCode, hostCapability);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete this game night.');
    } finally {
      setBusyAction('');
    }
  }

  if (loading) return <LoadingState message="Loading game night…" />;
  if (!gameNight) {
    return (
      <section className="panel stack">
        <ErrorState
          title="Game night unavailable"
          message={error || 'This game night could not be found.'}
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
              ? 'Game complete'
              : isHost
                ? 'Host view'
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
      {gameNight.status === 'setup' && isHost && hostCapability && (
        <div className="game-layout">
          <HostControls
            spectatorCode={spectatorCode}
            hostCapability={hostCapability}
            status="setup"
            participants={standings}
            onChanged={refresh}
            onError={setError}
          />
          <PlayersPanel
            code={spectatorCode}
            participants={gameNight.participants}
            pending={gameNight.pending}
            onChanged={refresh}
            onError={setError}
          />
          <TeamControls
            spectatorCode={spectatorCode}
            hostCapability={hostCapability}
            participants={standings}
            teams={gameNight.teams}
            onChanged={refresh}
            onError={setError}
          />
        </div>
      )}
      {gameNight.status === 'setup' && !isHost && (
        <section className="panel" style={{ maxWidth: 1000, margin: '0 auto 18px' }}>
          <p className="muted">
            The host is setting up the players. The live board will appear when the game starts.
          </p>
        </section>
      )}
      {gameNight.status !== 'setup' && (
        <div className="game-layout">
          {gameNight.status === 'active' && isHost && hostCapability && (
            <>
              <PlayersPanel
                code={spectatorCode}
                participants={gameNight.participants}
                pending={gameNight.pending}
                onChanged={refresh}
                onError={setError}
              />
              <TeamControls
                spectatorCode={spectatorCode}
                hostCapability={hostCapability}
                participants={standings}
                teams={gameNight.teams}
                onChanged={refresh}
                onError={setError}
              />
            </>
          )}
          <Scoreboard
            participants={standings}
            teams={gameNight.teams}
            hostCapability={gameNight.status === 'active' ? hostCapability : null}
            canSubmitScores={gameNight.status === 'active'}
            onScore={onScore}
          />
          {gameNight.status === 'active' &&
            standings.map((participant) => {
              const rounds = gameNight.challengeRounds.filter(
                (round) => round.participantId === participant.id,
              );
              const currentRound = rounds.at(-1) ?? null;
              const hasUnfinishedRound = rounds.some((round) => !round.finishedAt);
              return (
                <div className="player-round" key={participant.id}>
                  <ChallengePanel
                    playerName={participant.displayName}
                    currentRound={currentRound}
                    canControl={isHost}
                    canDraw={!hasUnfinishedRound}
                    exhausted={exhausted}
                    catalogEmpty={gameNight.availableChallengeCount === 0}
                    catalogAvailable={gameNight.challengeCatalogAvailable}
                    busy={busyAction === `draw:${participant.id}`}
                    onDraw={() => void drawChallenge(participant.id)}
                  />
                  {hasUnfinishedRound && currentRound && (
                    <ChallengeTimer
                      playerName={participant.displayName}
                      round={currentRound}
                      canControl={isHost}
                      busy={busyAction === `timer:${currentRound.id}`}
                      onAction={(action, durationSeconds) =>
                        void timerAction(currentRound.id, action, durationSeconds)
                      }
                    />
                  )}
                </div>
              );
            })}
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
                <h2>Finish the showdown</h2>
              </div>
              <button
                className="button secondary"
                disabled={busyAction === 'complete'}
                onClick={completeGame}
              >
                End game night
              </button>
            </section>
          )}
        </div>
      )}
    </>
  );
}
