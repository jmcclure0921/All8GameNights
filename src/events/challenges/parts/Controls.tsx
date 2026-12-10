// The buttons for one challenge: a player's (only what they may do now) and the host's
// overrides. Every tap also allows sound on the device, so the time-up tone can play.
import { useState } from 'react';
import { unlockSound } from '../../../lib/sound';
import { blockText, nameOf, playerCan, STARTED, teamOf } from '../shared';
import type { Challenge, ChallengesView } from '../types';
import { SidePicker } from './Board';

type Dispatch = (type: string, payload?: unknown) => Promise<void>;

function useSend(dispatch: Dispatch) {
  const [error, setError] = useState('');
  const send = (type: string, payload: unknown) => {
    unlockSound();
    setError('');
    void dispatch(type, payload).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'That did not work.'),
    );
  };
  return { error, send };
}

export function PlayerControls({
  view,
  challenge,
  me,
  now,
  busy,
  dispatch,
}: {
  view: ChallengesView;
  challenge: Challenge;
  me: string;
  now: number;
  busy: boolean;
  dispatch: Dispatch;
}) {
  const can = playerCan(view, challenge, me, now);
  const { error, send } = useSend(dispatch);
  const holder = challenge.holder;
  const own = holder === me;
  const holderName = own ? 'My side' : `${nameOf(view, holder)}’s side`;
  const mates = view.players
    .filter(
      (player) => player.teamId === teamOf(view, holder) && player.id !== holder && !player.left,
    )
    .map((player) => player.id);
  const oppMembers = view.players
    .filter((player) => player.teamId === challenge.oppTeam && !player.left)
    .map((player) => player.id);
  const blocked = Boolean(challenge.block);
  return (
    <div className="stack ch-controls">
      {can.partners && (
        <SidePicker
          view={view}
          label="Partners"
          choices={mates}
          current={challenge.partners}
          count={challenge.side - 1}
          busy={busy}
          onSave={(partners) => send('setPartners', { holder, partners })}
        />
      )}
      {can.opponents && (
        <SidePicker
          view={view}
          label="Opponents"
          choices={oppMembers}
          current={challenge.opponents}
          count={challenge.side}
          busy={busy}
          onSave={(opponents) => send('setOpponents', { holder, opponents })}
        />
      )}
      <div className="actions">
        {can.ready && (
          <button
            className="button secondary"
            disabled={busy || (challenge.readyAt === null && challenge.block?.kind === 'sides')}
            onClick={() => send('ready', { holder, ready: challenge.readyAt === null })}
          >
            {challenge.readyAt === null ? 'Ready' : 'Not ready yet'}
          </button>
        )}
        {can.start && view.open && (
          <button
            className="button ch-big"
            disabled={busy || blocked}
            onClick={() => send('start', { holder })}
          >
            {challenge.phase === 'between'
              ? `Start ${challenge.side > 0 ? 'next game' : 'next attempt'}`
              : own
                ? 'Start'
                : `Start ${nameOf(view, holder)}’s clock`}
          </button>
        )}
        {can.done && (
          <button
            className="button ch-big"
            disabled={busy}
            onClick={() => send('done', { holder })}
          >
            Done
          </button>
        )}
        {can.outcome && (
          <>
            <button
              className="button ch-pass"
              disabled={busy}
              onClick={() => send('outcome', { holder, passed: true })}
            >
              ✓ I passed
            </button>
            <button
              className="button secondary ch-fail"
              disabled={busy}
              onClick={() => send('outcome', { holder, passed: false })}
            >
              ✗ I failed
            </button>
          </>
        )}
        {can.answer && (
          <>
            <button
              className="button"
              disabled={busy}
              aria-pressed={challenge.answers[me]?.winner === 'holder'}
              onClick={() => send('answer', { holder, winner: 'holder' })}
            >
              {holderName} won
            </button>
            <button
              className="button secondary"
              disabled={busy}
              aria-pressed={challenge.answers[me]?.winner === 'opponents'}
              onClick={() => send('answer', { holder, winner: 'opponents' })}
            >
              {own ? 'Opponents won' : 'My side won'}
            </button>
            <button
              className="button secondary"
              disabled={busy}
              aria-pressed={challenge.answers[me]?.winner === 'draw'}
              onClick={() => send('answer', { holder, winner: 'draw' })}
            >
              Draw
            </button>
          </>
        )}
        {can.agreeEnd && (
          <>
            <button
              className="button"
              disabled={busy}
              onClick={() => send('agreeEnd', { holder, agree: true })}
            >
              Agree to end as a pass
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => send('agreeEnd', { holder, agree: false })}
            >
              Do not agree
            </button>
          </>
        )}
        {can.undo && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => send('undo', { holder })}
          >
            Undo
          </button>
        )}
      </div>
      {can.end && (
        <details>
          <summary>End this challenge now</summary>
          <div className="actions">
            <button
              className="button secondary small"
              disabled={busy || Boolean(challenge.endPass)}
              onClick={() => send('end', { holder, passed: true })}
            >
              End as a pass
            </button>
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => send('end', { holder, passed: false })}
            >
              End as a fail
            </button>
          </div>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function HostControls({
  view,
  challenge,
  busy,
  dispatch,
}: {
  view: ChallengesView;
  challenge: Challenge;
  busy: boolean;
  dispatch: Dispatch;
}) {
  const { error, send } = useSend(dispatch);
  const [seconds, setSeconds] = useState(String(Math.round(challenge.timeLimitMs / 1000)));
  const holder = challenge.holder;
  const phase = challenge.phase;
  const waiting = phase === 'waiting';
  const holderTeam = teamOf(view, holder);
  const mates = view.players
    .filter((player) => player.teamId === holderTeam && player.id !== holder && !player.left)
    .map((player) => player.id);
  const others = view.players
    .filter((player) => player.teamId && player.teamId !== holderTeam && !player.left)
    .map((player) => player.id);
  const name = nameOf(view, holder);
  return (
    <div className="stack ch-controls">
      <div className="actions">
        {(waiting || phase === 'between') && (
          <button
            className="button"
            disabled={busy}
            title={blockText(view, challenge.block) ?? undefined}
            onClick={() => send('start', { holder })}
          >
            Start {name}’s clock
          </button>
        )}
        {phase === 'running' && (
          <>
            <button className="button" disabled={busy} onClick={() => send('done', { holder })}>
              Stop {name}’s clock
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => send('pause', { holder })}
            >
              Pause
            </button>
          </>
        )}
        {phase === 'paused' && (
          <button className="button" disabled={busy} onClick={() => send('resume', { holder })}>
            Resume
          </button>
        )}
        {(phase === 'stopped' || phase === 'disputed') && (
          <>
            <button
              className="button ch-pass"
              disabled={busy}
              onClick={() => send('outcome', { holder, passed: true })}
            >
              ✓ {challenge.side > 0 ? `${name}’s side won` : `${name} passed`}
            </button>
            <button
              className="button secondary ch-fail"
              disabled={busy}
              onClick={() => send('outcome', { holder, passed: false })}
            >
              ✗ {challenge.side > 0 ? 'Not won' : `${name} failed`}
            </button>
          </>
        )}
      </div>
      <details>
        <summary>More for {name}</summary>
        <div className="stack">
          {phase !== 'withdrawn' && (
            <div className="actions">
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => send('setResult', { holder, passed: true })}
              >
                {phase === 'done' ? 'Change to pass' : 'Record a pass'}
              </button>
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => send('setResult', { holder, passed: false })}
              >
                {phase === 'done' ? 'Change to fail' : 'Record a fail'}
              </button>
            </div>
          )}
          {STARTED.has(phase) || phase === 'done' ? (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => send('reset', { holder })}
            >
              Reset (start again)
            </button>
          ) : null}
          {challenge.endPass && (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => send('agreeEnd', { holder, agree: true })}
            >
              End as a pass, as asked
            </button>
          )}
          {waiting && (
            <>
              <form
                className="actions"
                onSubmit={(submitted) => {
                  submitted.preventDefault();
                  send('setTimeLimit', { holder, seconds: Number(seconds) });
                }}
              >
                <label>
                  Time limit in seconds
                  <input
                    className="field"
                    type="number"
                    min={5}
                    max={3600}
                    value={seconds}
                    onChange={(change) => setSeconds(change.target.value)}
                  />
                </label>
                <button className="button secondary small" type="submit" disabled={busy}>
                  Set time limit
                </button>
              </form>
              <div className="actions">
                <button
                  className="button secondary small"
                  disabled={busy}
                  onClick={() => send('replace', { holder })}
                >
                  Replace with a new challenge
                </button>
                <button
                  className="button secondary small"
                  disabled={busy}
                  onClick={() => send('sitOut', { holder })}
                >
                  Withdraw (sits out)
                </button>
                {challenge.side > 0 && (
                  <button
                    className="button secondary small"
                    disabled={busy}
                    onClick={() => send('redrawOpponents', { holder })}
                  >
                    Draw new opponents
                  </button>
                )}
                {mates
                  .filter((mate) =>
                    view.challenges.some((one) => one.holder === mate && one.phase === 'waiting'),
                  )
                  .map((mate) => (
                    <button
                      key={mate}
                      className="button secondary small"
                      disabled={busy}
                      onClick={() => send('swap', { a: holder, b: mate })}
                    >
                      Swap with {nameOf(view, mate)}
                    </button>
                  ))}
              </div>
              {challenge.side > 1 && (
                <SidePicker
                  view={view}
                  label="Partners"
                  choices={mates}
                  current={challenge.partners}
                  count={challenge.side - 1}
                  busy={busy}
                  onSave={(partners) => send('setPartners', { holder, partners })}
                />
              )}
              {challenge.side > 0 && (
                <SidePicker
                  view={view}
                  label="Opponents"
                  choices={others}
                  current={challenge.opponents}
                  count={challenge.side}
                  busy={busy}
                  onSave={(opponents) => send('setOpponents', { holder, opponents })}
                />
              )}
            </>
          )}
          {phase === 'withdrawn' && (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => send('replace', { holder })}
            >
              Deal a new challenge
            </button>
          )}
          {view.equipment
            .filter((unit) => unit.holds.includes(holder))
            .map((unit) => (
              <button
                key={unit.key}
                className="button secondary small"
                disabled={busy}
                onClick={() => send('freeEquipment', { key: unit.key, holder })}
              >
                Free the {unit.name}
              </button>
            ))}
        </div>
      </details>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
