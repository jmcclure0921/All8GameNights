// The host's screen: "Needs you" first, open play and last call, their own challenge when
// they play, the equipment, then every challenge by team with every override.
import { useState } from 'react';
import type { EventViewProps } from '../types';
import { EquipmentStrip, LogList, Notice } from './parts/Board';
import { ChallengeCard } from './parts/ChallengeCard';
import { HostControls, PlayerControls } from './parts/Controls';
import { allChallenges, nameOf, needsText, RULES } from './shared';
import { useTimeUpSignal } from './sounds';
import type { ChallengesView } from './types';
import { useClocks } from './useClocks';

export function HostView({
  view,
  viewer,
  serverNow,
  refresh,
  dispatch,
  busy,
}: EventViewProps<ChallengesView>) {
  const now = useClocks(view, serverNow, refresh);
  const me = viewer.participantId;
  useTimeUpSignal(view, now, me, true);
  const [error, setError] = useState('');
  const send = (type: string, payload?: unknown) => {
    setError('');
    void dispatch(type, payload).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'That did not work.'),
    );
  };
  const challenges = allChallenges(view);
  const needs = (view.host?.needsYou ?? []).filter((entry) => entry.due <= now);
  const own = me ? challenges.find((challenge) => challenge.holder === me) : undefined;
  return (
    <div className="stack ch-host" aria-label="Challenges, host">
      <Notice view={view} />
      {needs.length > 0 && (
        <section className="panel stack ch-needs" aria-label="Needs you">
          <h2>Needs you</h2>
          <ul>
            {needs.map((entry) => (
              <li key={`${entry.kind}-${entry.holder}`}>
                {needsText(view, entry)}
                {entry.kind === 'noChallenge' && (
                  <button
                    className="button secondary small"
                    disabled={busy}
                    onClick={() => send('replace', { holder: entry.holder })}
                  >
                    Deal {nameOf(view, entry.holder)} a challenge
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="panel stack" aria-label="Play">
        {!view.open ? (
          <>
            <p>Everyone can read their challenge and swap. Nobody can start until you open play.</p>
            <ul className="small-text">
              {RULES.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <button className="button ch-big" disabled={busy} onClick={() => send('openPlay')}>
              Open play
            </button>
          </>
        ) : (
          <div className="actions">
            <span>Play is open.</span>
            <button
              className="button secondary"
              disabled={busy}
              aria-pressed={view.lastCall}
              onClick={() => send('lastCall', { on: !view.lastCall })}
            >
              {view.lastCall ? 'End last call' : 'Last call'}
            </button>
          </div>
        )}
        {view.host && view.host.outstanding.length > 0 && (
          <p className="small-text">
            Still to play: {view.host.outstanding.map((id) => nameOf(view, id)).join(', ')}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
      {own && me && (
        <section className="stack" aria-label="Your challenge">
          <h2>Your challenge</h2>
          <ChallengeCard view={view} challenge={own} now={now}>
            <PlayerControls
              view={view}
              challenge={own}
              me={me}
              now={now}
              busy={busy}
              dispatch={dispatch}
            />
          </ChallengeCard>
        </section>
      )}
      {view.equipment.length > 0 && (
        <section className="panel stack" aria-label="Equipment on hand">
          <EquipmentStrip view={view} />
          <ul className="plain-list">
            {view.equipment.map((unit) => (
              <li key={unit.key} className="actions">
                <span>
                  {unit.name}: {unit.count === 0 ? 'unavailable' : `${unit.count} on hand`}
                </span>
                <button
                  className="button secondary small"
                  disabled={busy || unit.count === 0}
                  aria-label={`One fewer ${unit.name}`}
                  onClick={() => send('setEquipment', { key: unit.key, count: unit.count - 1 })}
                >
                  −
                </button>
                <button
                  className="button secondary small"
                  disabled={busy || unit.count >= 9}
                  aria-label={`One more ${unit.name}`}
                  onClick={() => send('setEquipment', { key: unit.key, count: unit.count + 1 })}
                >
                  +
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.teams.map((team) => {
        const theirs = challenges.filter(
          (challenge) =>
            view.players.find((player) => player.id === challenge.holder)?.teamId === team.id,
        );
        return (
          <section className="stack" key={team.id} aria-label={team.name}>
            <h2>
              {team.name}{' '}
              <span className="ch-share">
                {team.passed} of {team.recorded} passed
              </span>
            </h2>
            {theirs.map((challenge) => (
              <ChallengeCard
                key={challenge.holder}
                view={view}
                challenge={challenge}
                now={now}
                showInstructions={false}
              >
                <HostControls view={view} challenge={challenge} busy={busy} dispatch={dispatch} />
              </ChallengeCard>
            ))}
          </section>
        );
      })}
      <LogList view={view} limit={20} />
    </div>
  );
}
