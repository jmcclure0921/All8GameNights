// One challenge as every screen shows it: its words, form and sides, equipment, time limit
// and attempts, the clock, its state in a word and a symbol, and the result.
import type { ReactNode } from 'react';
import {
  attemptNumber,
  attemptText,
  blockText,
  equipmentName,
  formatLeft,
  formatTime,
  leftMs,
  nameOf,
  statusOf,
  teamName,
  teamOf,
} from '../shared';
import type { Challenge, ChallengesView, Winner } from '../types';

export function StatusBadge({ challenge, now }: { challenge: Challenge; now: number }) {
  const status = statusOf(challenge, now);
  return (
    <span className={`ch-badge ch-${status.tone}`}>
      <span aria-hidden="true">{status.symbol}</span> {status.word}
    </span>
  );
}

export function ClockFace({
  challenge,
  now,
  large = false,
}: {
  challenge: Challenge;
  now: number;
  large?: boolean;
}) {
  const running = challenge.phase === 'running' || challenge.phase === 'paused';
  if (running) {
    const left = leftMs(challenge, now);
    return (
      <div
        className={`ch-clock${large ? ' large' : ''}${left === 0 ? ' out' : ''}`}
        aria-label={left === 0 ? 'Time ran out' : `${formatLeft(left)} left`}
        role="timer"
      >
        {formatLeft(left)}
      </div>
    );
  }
  if (challenge.clock?.elapsedMs != null) {
    return (
      <p className="ch-taken">
        Time taken: {formatTime(challenge.clock.elapsedMs)}
        {challenge.clock.timedOut ? ' (time ran out)' : ''}
      </p>
    );
  }
  return null;
}

const WINNER: Record<Winner, string> = {
  holder: 'holder’s side won',
  opponents: 'opponents won',
  draw: 'a draw',
};

export function ChallengeCard({
  view,
  challenge,
  now,
  children,
  large = false,
  showInstructions = true,
  heading = 'h3',
}: {
  view: ChallengesView;
  challenge: Challenge;
  now: number;
  children?: ReactNode;
  large?: boolean;
  showInstructions?: boolean;
  heading?: 'h2' | 'h3';
}) {
  const Heading = heading;
  const holderTeam = teamOf(view, challenge.holder);
  const attempts = attemptText(challenge);
  const under = attemptNumber(challenge);
  const block =
    challenge.phase === 'waiting' || challenge.phase === 'between'
      ? blockText(view, challenge.block)
      : null;
  return (
    <article
      className={`panel stack ch-card${large ? ' large' : ''}`}
      aria-label={`${nameOf(view, challenge.holder)}: ${challenge.name}`}
    >
      <div className="ch-card-head">
        <Heading className="ch-name">{challenge.name}</Heading>
        <StatusBadge challenge={challenge} now={now} />
      </div>
      <p className="ch-holder">
        {nameOf(view, challenge.holder)} ({teamName(view, holderTeam)})
      </p>
      {showInstructions && challenge.instructions && <p>{challenge.instructions}</p>}
      <ul className="ch-facts">
        <li>
          {challenge.side === 0
            ? 'Solo'
            : `${challenge.side} against ${challenge.side}${challenge.oppTeam ? `, against ${teamName(view, challenge.oppTeam)}` : ''}`}
        </li>
        <li>Time limit: {formatTime(challenge.timeLimitMs)}</li>
        {challenge.equipment.length > 0 && (
          <li>Needs: {challenge.equipment.map((key) => equipmentName(view, key)).join(', ')}</li>
        )}
        {attempts && <li>{attempts}</li>}
      </ul>
      {challenge.side > 0 && (
        <p className="ch-sides">
          Side: {[challenge.holder, ...challenge.partners].map((id) => nameOf(view, id)).join(', ')}
          {challenge.side > 1 &&
            challenge.partners.length < challenge.side - 1 &&
            ' (partners to choose)'}
          <br />
          Opponents:{' '}
          {challenge.opponents.length
            ? challenge.opponents.map((id) => nameOf(view, id)).join(', ')
            : 'none yet'}
          {challenge.readyAt !== null && challenge.phase === 'waiting' && (
            <>
              <br />
              <strong>Ready</strong>: waiting for an opponent to start the clock.
            </>
          )}
        </p>
      )}
      {under && <p className="ch-attempt">{under}</p>}
      <ClockFace challenge={challenge} now={now} large={large} />
      {challenge.played.length > 1 && (
        <ol className="ch-attempts" aria-label="Attempts">
          {challenge.played.map((attempt, index) => (
            <li key={index}>
              {attempt.passed === null ? 'Cut short' : attempt.passed ? 'Passed' : 'Failed'},{' '}
              {formatTime(attempt.ms)}
              {attempt.timedOut ? ' (time ran out)' : ''}
            </li>
          ))}
        </ol>
      )}
      {Object.keys(challenge.answers).length > 0 && (
        <ul className="ch-answers" aria-label="Who won, as each side says">
          {Object.entries(challenge.answers).map(([id, answer]) => (
            <li key={id}>
              {nameOf(view, id)} says {WINNER[answer.winner]}
            </li>
          ))}
        </ul>
      )}
      {challenge.phase === 'disputed' && (
        <p className="ch-note" role="status">
          The answers differ. The host will settle it.
        </p>
      )}
      {challenge.endPass && (
        <p className="ch-note">
          {nameOf(view, challenge.holder)} asks to end this as a pass; an opponent must agree.
        </p>
      )}
      {challenge.result && (
        <p className="ch-result">
          <strong>{challenge.result.passed ? 'Passed' : 'Failed'}</strong>
          {challenge.played.length > 0 && ` in ${formatTime(challenge.result.ms)}`}
          {challenge.result.timedOut && ', time ran out'}
          {challenge.result.early && ', ended early'}
          {challenge.result.byHost && ' (set by the host)'}
        </p>
      )}
      {block && <p className="ch-block">{block}</p>}
      {children}
    </article>
  );
}
