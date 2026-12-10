// The shared screen and the onlooker's phone: the buzzer check, the board with the picking
// team, the question with buzzers shown open on the question itself, the buzz order with
// the answering team large, the answer, wager squares, round changes, the final question,
// and the winner. The shared screen also flashes and plays tones.
import { useEffect, useState } from 'react';
import type { EventViewProps } from '../types';
import { Board } from './parts/Board';
import { BuzzOrder } from './parts/BuzzOrder';
import { Countdown } from './parts/Countdown';
import { MediaPlayer } from './parts/MediaPlayer';
import { ScoreStrip } from './parts/ScoreStrip';
import { RecapPanel } from './ResultsView';
import { points, RULES, signed, standingsLowFirst, teamName, withLive } from './shared';
import { useQuizTones } from './sounds';
import type { FinalView, QuizView } from './types';

type Props = EventViewProps<QuizView>;

function Adjustment({ view }: { view: QuizView }) {
  const last = view.lastAdjustment;
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!last) return;
    setShown(last.count);
    const timer = window.setTimeout(() => setShown(null), 6000);
    return () => window.clearTimeout(timer);
  }, [last?.count]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!last || shown !== last.count) return null;
  return (
    <p className="quiz-adjustment" role="status">
      Score adjusted: {teamName(view, last.teamId)} {signed(last.delta)}
    </p>
  );
}

function FinalPanel({
  view,
  final,
  serverNow,
  large,
}: {
  view: QuizView;
  final: FinalView;
  serverNow(): number;
  large: boolean;
}) {
  const phones =
    (final.stage === 'wagers' && final.wagersOn === 'phones') ||
    (final.stage === 'answers' && final.answersOn === 'phones');
  const waiting = view.teams.filter((team) => {
    const flags = final.teams[team.id];
    return final.stage === 'wagers' ? !flags?.wagerLocked : !flags?.answerLocked;
  });
  return (
    <section className="panel stack" aria-label="Final question">
      <div className="eyebrow">Final question</div>
      {final.stage === 'settings' && <h2>The final question is coming up.</h2>}
      {final.category && <h2>Category: {final.category}</h2>}
      {final.stage === 'wagers' && (
        <p>
          {final.wagersOn === 'phones'
            ? `Set your team’s wager on a phone and lock it in: 0 up to your score or ${points(final.guaranteedStake)}, whichever is more.`
            : `Write your team’s wager on paper and keep it hidden: 0 up to your score or ${points(final.guaranteedStake)}, whichever is more.`}
        </p>
      )}
      {final.text && (
        <h2 className={large ? 'quiz-question-text large' : 'quiz-question-text'}>{final.text}</h2>
      )}
      {final.stage !== 'settings' && final.stage !== 'wagers' && (
        <MediaPlayer
          media={final.media}
          playback={final.playback}
          serverNow={serverNow}
          mode={large ? 'display' : 'phone'}
        />
      )}
      {final.stage === 'answers' && (
        <p>
          {final.answersOn === 'phones'
            ? 'Type your team’s answer on a phone and lock it in.'
            : 'Write your team’s answer on paper.'}
        </p>
      )}
      {phones && (
        <>
          <Countdown deadline={final.deadline} serverNow={serverNow} />
          <ul className="quiz-tiles" aria-label="Teams locked in">
            {view.teams.map((team) => {
              const flags = final.teams[team.id];
              const ready = final.stage === 'wagers' ? flags?.wagerLocked : flags?.answerLocked;
              return (
                <li key={team.id} className={ready ? 'ready' : ''}>
                  {team.name}: {ready ? 'ready ✓' : 'still deciding'}
                </li>
              );
            })}
          </ul>
          {waiting.length > 0 && (
            <p>Still to lock in: {waiting.map((team) => team.name).join(', ')}</p>
          )}
        </>
      )}
      {(final.stage === 'reveal' || final.stage === 'done') && (
        <ol aria-label="Reveal">
          {final.order
            .filter((id) => final.revealed[id])
            .map((id) => {
              const shown = final.revealed[id];
              return (
                <li key={id}>
                  <strong>{teamName(view, id)}</strong>
                  {shown.answer !== null && `: “${shown.answer}”`}
                  {shown.ruling && ` · ${shown.ruling === 'right' ? 'right ✓' : 'wrong ✗'}`}
                  {shown.wager !== null &&
                    ` · wagered ${points(shown.wager)} · ${signed(shown.delta ?? 0)}`}
                </li>
              );
            })}
        </ol>
      )}
      {final.answer && (
        <p role="status">
          The answer: <strong>{final.answer}</strong>
        </p>
      )}
    </section>
  );
}

export function Screen({
  view,
  participants,
  serverNow,
  large,
}: {
  view: QuizView;
  participants: Props['participants'];
  serverNow(): number;
  large: boolean;
}) {
  const question = view.question;
  const wager = view.wager;
  return (
    <div className="stack">
      {view.phase === 'check' && (
        <section className="panel stack" aria-label="Buzzer check">
          <h2>Buzzer check</h2>
          <ol>
            {RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ol>
          <p>Buzz once from each team to check your phones.</p>
          <ul className="quiz-tiles" aria-label="Teams checked">
            {view.teams.map((team) => (
              <li key={team.id} className={view.checkBuzzed.includes(team.id) ? 'ready' : ''}>
                {team.name}: {view.checkBuzzed.includes(team.id) ? 'phones work ✓' : 'waiting'}
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.phase === 'board' && view.board && (
        <section className="stack" aria-label={`Round ${view.round + 1}`}>
          <div className="eyebrow">
            Round {view.round + 1} of {view.roundCount} · {teamName(view, view.picking)} picks next
          </div>
          <Board board={view.board} large={large} />
        </section>
      )}
      {question && (
        <section
          className={`panel stack quiz-question${question.stage === 'open' ? ' open' : ''}`}
          aria-label="Question"
        >
          <div className="eyebrow">
            {question.category} · {points(question.value)}
          </div>
          {question.stage === 'open' && (
            <p className="quiz-open-flag" role="status">
              Buzzers open
            </p>
          )}
          <h2 className={large ? 'quiz-question-text large' : 'quiz-question-text'}>
            {question.text}
          </h2>
          <MediaPlayer
            media={question.media}
            playback={question.playback}
            serverNow={serverNow}
            mode={large ? 'display' : 'phone'}
          />
          <BuzzOrder view={view} question={question} participants={participants} large={large} />
          {question.answer && (
            <div role="status" className="quiz-reveal">
              <p>
                The answer: <strong>{question.answer}</strong>
              </p>
              {question.answerImage?.url && (
                <MediaPlayer
                  media={{ kind: 'image', file: question.answerImage }}
                  playback={null}
                  serverNow={serverNow}
                  mode="phone"
                />
              )}
              {question.rulings.map((ruling, index) => (
                <p key={index} className="small-text">
                  {ruling.kind === 'nobody'
                    ? 'Nobody got it.'
                    : `${teamName(view, ruling.teamId)}: ${ruling.kind} ${signed(ruling.delta)}`}
                </p>
              ))}
            </div>
          )}
        </section>
      )}
      {wager && (
        <section className="panel stack" aria-label="Wager square">
          <div className="eyebrow">Wager square · {wager.category}</div>
          <h2>{wager.teamId ? `${teamName(view, wager.teamId)} wagers` : 'A wager square!'}</h2>
          {wager.range && wager.teamId && (
            <p>
              Score {points(view.teams.find((team) => team.id === wager.teamId)?.score ?? 0)} · may
              stake {points(wager.range.min)} to {points(wager.range.max)}
              {wager.stake !== null && ` · stake ${points(wager.stake)}`}
            </p>
          )}
          {wager.text && (
            <h2 className={large ? 'quiz-question-text large' : 'quiz-question-text'}>
              {wager.text}
            </h2>
          )}
          <MediaPlayer
            media={wager.media}
            playback={wager.playback}
            serverNow={serverNow}
            mode={large ? 'display' : 'phone'}
          />
          {wager.answer && (
            <p role="status">
              The answer: <strong>{wager.answer}</strong>
              {wager.ruling && ` · ${wager.ruling.kind} ${signed(wager.ruling.delta)}`}
            </p>
          )}
        </section>
      )}
      {view.phase === 'roundChange' && (
        <section className="panel stack" aria-label="Round change">
          <h2>
            {view.round < view.roundCount
              ? `Round ${view.round + 1}`
              : 'The final question is next'}
          </h2>
          <ol aria-label="Standings, lowest first">
            {standingsLowFirst(view.teams).map((team) => (
              <li key={team.id}>
                {team.name}: {points(team.score)}
              </li>
            ))}
          </ol>
          {view.board && (
            <p>
              Categories: {view.board.categories.join(', ')}. Squares are worth{' '}
              {view.board.values.map(points).join(', ')}.
            </p>
          )}
        </section>
      )}
      {view.final && (
        <FinalPanel view={view} final={view.final} serverNow={serverNow} large={large} />
      )}
      {view.phase === 'done' && view.recap && (
        <RecapPanel recap={view.recap} teams={view.teams} participants={participants} />
      )}
      <Adjustment view={view} />
      <ScoreStrip view={view} />
    </div>
  );
}

export function DisplayView({ view: loaded, live, participants, serverNow }: Props) {
  const view = withLive(loaded, live);
  const flashAt = useQuizTones(view, true);
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    if (!flashAt) return;
    setFlashing(true);
    const timer = window.setTimeout(() => setFlashing(false), 700);
    return () => window.clearTimeout(timer);
  }, [flashAt]);
  return (
    <div className={`quiz-display${flashing ? ' flash' : ''}`} aria-label="Quiz Board">
      <Screen view={view} participants={participants} serverNow={serverNow} large />
    </div>
  );
}
