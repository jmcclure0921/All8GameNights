// A player's phone: a full-screen buzz button with three worded states (wait, buzz, in),
// acting on touch-down with no confirmation, an early-press lockout that sends nothing,
// sent and not-sent feedback, vibration where the phone allows, the team's place, and the
// final question's shared wager and answer with lock-in.
import { useEffect, useRef, useState } from 'react';
import { vibrate } from '../../lib/sound';
import type { EventViewProps } from '../types';
import { Countdown } from './parts/Countdown';
import { MediaPlayer } from './parts/MediaPlayer';
import { ScoreStrip } from './parts/ScoreStrip';
import { ordinal, personName, points, RULES, teamName, withLive } from './shared';
import { useWake } from './useWake';
import type { FinalView, QuizView } from './types';

type Props = EventViewProps<QuizView>;

export const EARLY_LOCK_MS = 500;
const SEND_TRIES = 3;

type Press = 'idle' | 'sending' | 'sent' | 'failed' | 'early';

/** The button's state for this player's team, from the view. */
export function buzzState(view: QuizView, teamId: string | null | undefined) {
  if (!teamId) return { kind: 'none' as const };
  if (view.phase === 'check') {
    return view.checkBuzzed.includes(teamId)
      ? { kind: 'checked' as const }
      : { kind: 'check' as const };
  }
  const question = view.question;
  if (view.phase !== 'question' || !question) return { kind: 'idle' as const };
  const place = question.buzzes.findIndex((buzz) => buzz.teamId === teamId);
  if (question.wrong.includes(teamId)) return { kind: 'wrong' as const };
  if (place !== -1) {
    return {
      kind: 'in' as const,
      place: place + 1,
      by: question.buzzes[place].participantId,
      answering: question.answering === teamId,
    };
  }
  if (question.stage === 'open') return { kind: 'open' as const };
  return { kind: 'closed' as const };
}

function useBuzz(dispatch: Props['dispatch']) {
  const [press, setPress] = useState<Press>('idle');
  const lockedUntil = useRef(0);
  const sending = useRef(false);
  async function buzz(open: boolean) {
    if (Date.now() < lockedUntil.current || sending.current) return;
    if (!open) {
      lockedUntil.current = Date.now() + EARLY_LOCK_MS;
      setPress('early');
      window.setTimeout(
        () => setPress((current) => (current === 'early' ? 'idle' : current)),
        EARLY_LOCK_MS,
      );
      return;
    }
    sending.current = true;
    setPress('sending');
    vibrate(40);
    for (let attempt = 1; attempt <= SEND_TRIES; attempt += 1) {
      try {
        await dispatch('buzz');
        setPress('sent');
        sending.current = false;
        return;
      } catch {
        if (attempt < SEND_TRIES)
          await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
      }
    }
    sending.current = false;
    setPress('failed');
  }
  return { press, setPress, buzz };
}

function BuzzButton({
  view,
  teamId,
  participants,
  dispatch,
}: Pick<Props, 'participants' | 'dispatch'> & { view: QuizView; teamId: string }) {
  const state = buzzState(view, teamId);
  const { press, setPress, buzz } = useBuzz(dispatch);
  const questionKey = view.question ? JSON.stringify(view.question.ref) : view.phase;
  useEffect(() => setPress('idle'), [questionKey, setPress]);
  const placed = state.kind === 'in';
  useEffect(() => {
    if (placed) vibrate([30, 40, 30]);
  }, [placed]);

  let label: string;
  let detail = '';
  let tone = 'closed';
  if (press === 'early') {
    label = 'Too early';
    detail = 'Wait for the host to open the buzzers.';
  } else if (state.kind === 'in') {
    tone = 'in';
    label = state.answering ? 'Your answer!' : `In: ${ordinal(state.place)}`;
    detail = `${personName(participants, state.by)} buzzed for ${teamName(view, teamId)}.`;
  } else if (state.kind === 'wrong') {
    label = 'Marked wrong';
    detail = 'Your team cannot buzz again on this question.';
  } else if (state.kind === 'checked') {
    tone = 'in';
    label = 'Working';
    detail = 'Your team’s buzz arrived.';
  } else if (press === 'sending' || press === 'sent') {
    tone = 'in';
    label = 'Sent';
    detail = 'Waiting for your place…';
  } else if (state.kind === 'open') {
    tone = 'open';
    label = 'Buzz';
    detail = 'Buzzers are open.';
  } else if (state.kind === 'check') {
    tone = 'open';
    label = 'Buzz';
    detail = 'Buzzer check: press to show your phone works.';
  } else {
    label = 'Wait';
    detail = view.phase === 'question' ? 'Buzzers are closed.' : 'No question is open.';
  }
  const canSend = state.kind === 'open' || state.kind === 'check';
  return (
    <div className="stack">
      <button
        type="button"
        className={`quiz-buzz ${tone}`}
        aria-label={`${label}. ${detail}`}
        onPointerDown={(event) => {
          event.preventDefault();
          void buzz(canSend);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            void buzz(canSend);
          }
        }}
      >
        <span className="quiz-buzz-label">{label}</span>
        <span className="quiz-buzz-detail">{detail}</span>
      </button>
      {press === 'failed' && (
        <p role="alert">Your buzz was not sent. Check your connection and press again.</p>
      )}
    </div>
  );
}

function FinalEntryForm({
  view,
  final,
  teamId,
  participants,
  dispatch,
  serverNow,
}: Pick<Props, 'participants' | 'dispatch' | 'serverNow'> & {
  view: QuizView;
  final: FinalView;
  teamId: string;
}) {
  const entry = final.entries?.[teamId];
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const wagering = final.stage === 'wagers' && final.wagersOn === 'phones';
  const answering = final.stage === 'answers' && final.answersOn === 'phones';
  const score = view.teams.find((team) => team.id === teamId)?.score ?? 0;
  const max = Math.max(score, final.guaranteedStake);
  const locked = wagering ? entry?.wagerLocked : entry?.answerLocked;
  const send = (type: string, payload: unknown) =>
    dispatch(type, payload).then(
      () => setError(''),
      (cause: Error) => setError(cause.message),
    );
  if (!wagering && !answering) return null;
  const current = wagering
    ? entry?.wager === null || entry?.wager === undefined
      ? 'none yet'
      : points(entry.wager)
    : entry?.answer || 'none yet';
  return (
    <section
      className="panel stack"
      aria-label={wagering ? 'Your team’s wager' : 'Your team’s answer'}
    >
      <p>
        Your team’s {wagering ? 'wager' : 'answer'}: <strong>{current}</strong>
        {entry?.lastEditedBy && (
          <span className="muted">
            {' '}
            (last changed by{' '}
            {entry.lastEditedBy === 'host'
              ? 'the host'
              : personName(participants, entry.lastEditedBy)}
            )
          </span>
        )}
        {locked && <strong> · locked in</strong>}
      </p>
      <Countdown deadline={final.deadline} serverNow={serverNow} />
      {!locked && (
        <form
          className="form-row"
          onSubmit={(event) => {
            event.preventDefault();
            void send(
              wagering ? 'finalWager' : 'finalAnswer',
              wagering ? { wager: Number(draft) } : { answer: draft },
            );
          }}
        >
          <label>
            {wagering ? `Wager (0 to ${points(max)}, in hundreds)` : 'Answer'}
            <input
              className="field"
              type={wagering ? 'number' : 'text'}
              inputMode={wagering ? 'numeric' : 'text'}
              step={wagering ? 100 : undefined}
              min={wagering ? 0 : undefined}
              max={wagering ? max : undefined}
              maxLength={80}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button type="submit" className="button secondary" disabled={draft.trim() === ''}>
            Save
          </button>
        </form>
      )}
      <button
        type="button"
        className="button"
        onClick={() =>
          void send('finalLock', { what: wagering ? 'wager' : 'answer', locked: !locked })
        }
      >
        {locked ? 'Unlock' : 'Lock in'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function PlayerView({
  view: loaded,
  live,
  participants,
  serverNow,
  dispatch,
  refresh,
}: Props) {
  const view = withLive(loaded, live);
  const teamId = view.myTeamId ?? null;
  useWake(refresh, view.phase === 'question' && view.question?.stage !== 'closed');
  const question = view.question;
  const wager = view.wager;
  const final = view.final;
  return (
    <section className="stack quiz-player" aria-label="Quiz Board">
      {!teamId && <p className="muted">You are not on a team in this game; you can watch.</p>}
      {view.phase === 'check' && (
        <ul className="small-text">
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      )}
      {question && (
        <div className="stack">
          <div className="eyebrow">
            {question.category} · {points(question.value)}
          </div>
          <p className="quiz-question-text">{question.text}</p>
          <MediaPlayer
            media={question.media}
            playback={question.playback}
            serverNow={serverNow}
            mode="phone"
          />
          {question.answer && (
            <p role="status">
              Answer: <strong>{question.answer}</strong>
            </p>
          )}
        </div>
      )}
      {teamId && (view.phase === 'check' || view.phase === 'question') && (
        <BuzzButton view={view} teamId={teamId} participants={participants} dispatch={dispatch} />
      )}
      {view.phase === 'board' && (
        <p className="quiz-wait">
          Look at the shared screen: {teamName(view, view.picking)} picks next.
        </p>
      )}
      {view.phase === 'roundChange' && (
        <p className="quiz-wait">
          {view.round < view.roundCount
            ? `Round ${view.round + 1} is next.`
            : 'The final question is next.'}
        </p>
      )}
      {wager && (
        <div className="stack">
          <div className="eyebrow">Wager square · {wager.category}</div>
          <p>
            {wager.teamId === teamId ? 'Your team is' : `${teamName(view, wager.teamId)} is`}{' '}
            wagering
            {wager.stake !== null ? ` ${points(wager.stake)}` : ''}. No buzzing on this one.
          </p>
          {wager.text && <p className="quiz-question-text">{wager.text}</p>}
          <MediaPlayer
            media={wager.media}
            playback={wager.playback}
            serverNow={serverNow}
            mode="phone"
          />
          {wager.answer && (
            <p role="status">
              Answer: <strong>{wager.answer}</strong>
            </p>
          )}
        </div>
      )}
      {final && (
        <div className="stack">
          <div className="eyebrow">
            Final question{final.category ? ` · ${final.category}` : ''}
          </div>
          {final.stage === 'wagers' && final.wagersOn === 'inPerson' && (
            <p>Write your team’s wager on paper and keep it hidden.</p>
          )}
          {final.text && <p className="quiz-question-text">{final.text}</p>}
          <MediaPlayer
            media={final.media}
            playback={final.playback}
            serverNow={serverNow}
            mode="phone"
          />
          {final.stage === 'answers' && final.answersOn === 'inPerson' && (
            <p>Write your team’s answer on paper.</p>
          )}
          {teamId && (
            <FinalEntryForm
              view={view}
              final={final}
              teamId={teamId}
              participants={participants}
              dispatch={dispatch}
              serverNow={serverNow}
            />
          )}
        </div>
      )}
      <ScoreStrip view={view} highlight={teamId} />
    </section>
  );
}
