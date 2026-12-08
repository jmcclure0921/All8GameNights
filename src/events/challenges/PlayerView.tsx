// A player's phone: what to do next, their own challenge with its controls, swaps, the
// challenges they are a partner or opponent on, their team, then everyone else.
import { useState } from 'react';
import { soundUnlocked, unlockSound } from '../../lib/sound';
import type { EventViewProps } from '../types';
import { nextStep } from './nextStep';
import { EquipmentStrip, LogList, Notice, TeamColumns } from './parts/Board';
import { ChallengeCard } from './parts/ChallengeCard';
import { PlayerControls } from './parts/Controls';
import { allChallenges, nameOf, onSides, RULES, teamOf } from './shared';
import { useTimeUpSignal } from './sounds';
import type { Challenge, ChallengesView } from './types';
import { useClocks } from './useClocks';

function SwapPanel({
  view,
  me,
  own,
  busy,
  dispatch,
}: {
  view: ChallengesView;
  me: string;
  own: Challenge;
  busy: boolean;
  dispatch: EventViewProps['dispatch'];
}) {
  const [error, setError] = useState('');
  const send = (type: string, payload?: unknown) => {
    setError('');
    void dispatch(type, payload).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'That did not work.'),
    );
  };
  const team = teamOf(view, me);
  const challenges = allChallenges(view);
  const mine = view.swaps.find((swap) => swap.from === me);
  const asked = view.swaps.filter((swap) => swap.to === me);
  const mates = challenges.filter(
    (challenge) =>
      challenge.holder !== me &&
      challenge.phase === 'waiting' &&
      teamOf(view, challenge.holder) === team &&
      !view.players.find((player) => player.id === challenge.holder)?.left,
  );
  return (
    <section className="stack" aria-label="Swaps">
      {asked.map((swap) => {
        const theirs = challenges.find((challenge) => challenge.holder === swap.from);
        return (
          <div
            className="panel stack ch-swap"
            key={swap.from}
            role="group"
            aria-label="Swap request"
          >
            <p>
              <strong>{nameOf(view, swap.from)}</strong> asks to swap: you would play{' '}
              <strong>{theirs?.name ?? 'their challenge'}</strong> and they would play{' '}
              <strong>{own.name}</strong>.
            </p>
            <div className="actions">
              <button
                className="button"
                disabled={busy}
                onClick={() => send('swapAnswer', { from: swap.from, accept: true })}
              >
                Accept the swap
              </button>
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => send('swapAnswer', { from: swap.from, accept: false })}
              >
                Decline
              </button>
            </div>
          </div>
        );
      })}
      {own.phase === 'waiting' && (
        <details>
          <summary>Swap with a teammate</summary>
          {mine && (
            <p>
              You asked {nameOf(view, mine.to)} to swap.{' '}
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => send('swapCancel')}
              >
                Cancel the request
              </button>
            </p>
          )}
          {mates.length === 0 ? (
            <p className="muted">No teammate can swap right now.</p>
          ) : (
            <ul className="plain-list">
              {mates.map((challenge) => (
                <li key={challenge.holder}>
                  {nameOf(view, challenge.holder)}: {challenge.name}{' '}
                  <button
                    className="button secondary small"
                    disabled={busy || mine?.to === challenge.holder}
                    onClick={() => send('swapRequest', { to: challenge.holder })}
                  >
                    Ask {nameOf(view, challenge.holder)} to swap
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function PlayerView({
  view,
  viewer,
  serverNow,
  refresh,
  dispatch,
  busy,
}: EventViewProps<ChallengesView>) {
  const now = useClocks(view, serverNow, refresh);
  const me = viewer.participantId ?? '';
  useTimeUpSignal(view, now, me, true);
  const [, setSound] = useState(0);
  const challenges = allChallenges(view);
  const own = challenges.find((challenge) => challenge.holder === me) ?? null;
  const team = teamOf(view, me);
  const onOthers = challenges.filter(
    (challenge) =>
      challenge.holder !== me &&
      (onSides(challenge, me) || (challenge.oppTeam !== null && challenge.oppTeam === team)) &&
      challenge.phase !== 'done' &&
      challenge.phase !== 'withdrawn',
  );
  const teamChallenges = challenges.filter(
    (challenge) =>
      challenge.holder !== me &&
      teamOf(view, challenge.holder) === team &&
      !onOthers.includes(challenge),
  );
  const needSound =
    !soundUnlocked() &&
    challenges.some((challenge) => challenge.holder !== me && onSides(challenge, me));
  const late = view.players.find((player) => player.id === me)?.late;
  return (
    <div className="stack ch-player" aria-label="Challenges">
      <Notice view={view} />
      <p className="ch-next" aria-live="polite">
        {nextStep(view, me, now)}
      </p>
      {needSound && (
        <button
          className="button secondary small ch-sound"
          onClick={() => {
            unlockSound();
            setSound((count) => count + 1);
          }}
        >
          🔈 Tap to turn on sound
        </button>
      )}
      {!view.open && (
        <section className="panel stack" aria-label="How it works">
          <h2>Play has not opened yet</h2>
          <ul>
            {RULES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {own && (
        <ChallengeCard view={view} challenge={own} now={now} heading="h2">
          <PlayerControls
            view={view}
            challenge={own}
            me={me}
            now={now}
            busy={busy}
            dispatch={dispatch}
          />
          {late && own.phase === 'waiting' && (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => void dispatch('sitOut').catch(() => undefined)}
            >
              Sit this one out
            </button>
          )}
        </ChallengeCard>
      )}
      {own && (own.phase === 'waiting' || view.swaps.some((swap) => swap.to === me)) && (
        <SwapPanel view={view} me={me} own={own} busy={busy} dispatch={dispatch} />
      )}
      {onOthers.length > 0 && (
        <section className="stack" aria-label="Challenges you are on">
          <h2>Challenges you are on</h2>
          {onOthers.map((challenge) => (
            <ChallengeCard key={challenge.holder} view={view} challenge={challenge} now={now}>
              <PlayerControls
                view={view}
                challenge={challenge}
                me={me}
                now={now}
                busy={busy}
                dispatch={dispatch}
              />
            </ChallengeCard>
          ))}
        </section>
      )}
      {teamChallenges.length > 0 && (
        <section className="stack" aria-label="Your team">
          <h2>Your team</h2>
          {teamChallenges.map((challenge) => (
            <ChallengeCard
              key={challenge.holder}
              view={view}
              challenge={challenge}
              now={now}
              showInstructions={false}
            >
              <PlayerControls
                view={view}
                challenge={challenge}
                me={me}
                now={now}
                busy={busy}
                dispatch={dispatch}
              />
            </ChallengeCard>
          ))}
        </section>
      )}
      <EquipmentStrip view={view} />
      <h2>Everyone</h2>
      <TeamColumns view={view} now={now} />
      <LogList view={view} />
    </div>
  );
}
