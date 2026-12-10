// The shared screen (and, phone-sized and silent, the onlooker's): up to six clocks with
// holder, challenge, sides and time left, rotating every eight seconds beyond six while
// clocks awaiting a result stay in view; otherwise team columns, equipment and shares.
import { useEffect, useState } from 'react';
import type { EventViewProps } from '../types';
import { EquipmentStrip, Notice, TeamColumns } from './parts/Board';
import { ClockFace, StatusBadge } from './parts/ChallengeCard';
import { allChallenges, nameOf, RULES } from './shared';
import { useTimeUpSignal } from './sounds';
import type { Challenge, ChallengesView } from './types';
import { useClocks } from './useClocks';

const SHOWN = 6;
const ROTATE_MS = 8000;

/** The clocks to show now: awaiting a result first (always), then a page of the running. */
export function clocksShown(
  challenges: Challenge[],
  page: number,
): { shown: Challenge[]; pages: number } {
  const awaiting = challenges.filter(
    (challenge) => challenge.phase === 'stopped' || challenge.phase === 'disputed',
  );
  const running = challenges.filter(
    (challenge) => challenge.phase === 'running' || challenge.phase === 'paused',
  );
  const room = Math.max(1, SHOWN - Math.min(awaiting.length, SHOWN - 1));
  const pages = Math.max(1, Math.ceil(running.length / room));
  const at = page % pages;
  return {
    shown: [...awaiting.slice(0, SHOWN - 1), ...running.slice(at * room, at * room + room)].slice(
      0,
      SHOWN,
    ),
    pages,
  };
}

function ClockTile({
  view,
  challenge,
  now,
}: {
  view: ChallengesView;
  challenge: Challenge;
  now: number;
}) {
  return (
    <article
      className="panel stack ch-tile"
      aria-label={`${nameOf(view, challenge.holder)}: ${challenge.name}`}
    >
      <div className="ch-card-head">
        <h3 className="ch-name">{challenge.name}</h3>
        <StatusBadge challenge={challenge} now={now} />
      </div>
      <p className="ch-holder">
        {[challenge.holder, ...challenge.partners].map((id) => nameOf(view, id)).join(' & ')}
        {challenge.opponents.length > 0 &&
          ` against ${challenge.opponents.map((id) => nameOf(view, id)).join(' & ')}`}
      </p>
      <ClockFace challenge={challenge} now={now} large />
    </article>
  );
}

export function Screen({
  view,
  now,
  large,
}: {
  view: ChallengesView;
  now: number;
  large: boolean;
}) {
  const [page, setPage] = useState(0);
  const challenges = allChallenges(view);
  const { shown, pages } = clocksShown(challenges, page);
  useEffect(() => {
    if (pages <= 1) return;
    const timer = window.setInterval(() => setPage((current) => current + 1), ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [pages]);
  const ready = challenges.filter(
    (challenge) =>
      challenge.phase === 'waiting' && challenge.readyAt !== null && challenge.opponents.length > 0,
  );
  return (
    <div className={`stack ch-screen${large ? ' large' : ''}`}>
      <Notice view={view} />
      {!view.open && (
        <section className="panel stack" aria-label="How it works">
          <h2>Challenges: play opens soon</h2>
          <ul>
            {RULES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {shown.length > 0 && (
        <section className="ch-tiles" aria-label="Clocks">
          {shown.map((challenge) => (
            <ClockTile key={challenge.holder} view={view} challenge={challenge} now={now} />
          ))}
        </section>
      )}
      {ready.length > 0 && (
        <section aria-label="Waiting to start">
          <ul className="plain-list">
            {ready.map((challenge) => (
              <li key={challenge.holder}>
                {nameOf(view, challenge.holder)} is ready for {challenge.name}: waiting for{' '}
                {challenge.opponents.map((id) => nameOf(view, id)).join(' or ')} to start the clock.
              </li>
            ))}
          </ul>
        </section>
      )}
      {shown.length === 0 && <TeamColumns view={view} now={now} />}
      <EquipmentStrip view={view} />
      {shown.length > 0 && (
        <p className="ch-shares">
          {view.teams
            .map((team) => `${team.name}: ${team.passed} of ${team.recorded} passed`)
            .join(' · ')}
        </p>
      )}
    </div>
  );
}

export function DisplayView({ view, serverNow, refresh }: EventViewProps<ChallengesView>) {
  const now = useClocks(view, serverNow, refresh);
  useTimeUpSignal(view, now, null, false);
  return (
    <div className="ch-display" aria-label="Challenges">
      <Screen view={view} now={now} large />
    </div>
  );
}
