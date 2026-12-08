// The host's screen: every board with answers and wager squares, a one-screen question card
// with one primary control in a fixed place, wager squares, the final question, score
// adjustments, sound, and a warning for teams without a working phone.
import { useState } from 'react';
import type { EventViewProps } from '../types';
import { Board } from './parts/Board';
import { BuzzOrder } from './parts/BuzzOrder';
import { Countdown } from './parts/Countdown';
import { MediaPlayer, MediaPreview } from './parts/MediaPlayer';
import { ScoreStrip } from './parts/ScoreStrip';
import { personName, points, RULES, signed, standingsLowFirst, teamName, withLive } from './shared';
import type { FinalView, QuestionView, QuizView, WagerView } from './types';

type Props = EventViewProps<QuizView>;
type Run = (type: string, payload?: unknown) => void;

function Primary({ children }: { children: React.ReactNode }) {
  return <div className="quiz-primary">{children}</div>;
}

function MediaControls({
  run,
  playHere,
  setPlayHere,
}: {
  run: Run;
  playHere: boolean;
  setPlayHere(next: boolean): void;
}) {
  return (
    <div className="form-row" aria-label="Sound and video">
      <button
        type="button"
        className="button secondary small"
        onClick={() => run('media', { op: 'play' })}
      >
        Play
      </button>
      <button
        type="button"
        className="button secondary small"
        onClick={() => run('media', { op: 'pause' })}
      >
        Pause
      </button>
      <button
        type="button"
        className="button secondary small"
        onClick={() => run('media', { op: 'restart' })}
      >
        Restart
      </button>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={playHere}
          onChange={(event) => setPlayHere(event.target.checked)}
        />
        Play on my device
      </label>
    </div>
  );
}

function QuestionCard({
  view,
  question,
  run,
  busy,
  participants,
  serverNow,
}: {
  view: QuizView;
  question: QuestionView;
  run: Run;
  busy: boolean;
  participants: Props['participants'];
  serverNow(): number;
}) {
  const [playHere, setPlayHere] = useState(false);
  const [other, setOther] = useState('');
  const answering = question.answering;
  const score = (teamId: string) => view.teams.find((team) => team.id === teamId)?.score ?? 0;
  const loss = answering ? Math.min(score(answering), question.value) : 0;
  const notInOrder = view.teams.filter(
    (team) =>
      !question.buzzes.some((buzz) => buzz.teamId === team.id) && !question.wrong.includes(team.id),
  );
  const ruleable = question.buzzes.filter((buzz) => !question.wrong.includes(buzz.teamId));
  return (
    <section className="panel stack quiz-card" aria-label="Question">
      <Primary>
        {question.stage === 'shown' && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => run('openBuzzers')}
          >
            Open buzzers
          </button>
        )}
        {(question.stage === 'open' || question.stage === 'rerule') && answering && (
          <div className="form-row">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => run('rule', { kind: 'right', teamId: answering })}
            >
              Right: {teamName(view, answering)} {signed(question.value)}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => run('rule', { kind: 'wrong', teamId: answering })}
            >
              Wrong: {teamName(view, answering)} {signed(-loss)}
            </button>
          </div>
        )}
        {question.stage === 'open' && !answering && (
          <p className="muted">Buzzers are open: waiting for a buzz.</p>
        )}
        {question.stage === 'rerule' && !answering && (
          <p className="muted">Every team in the order was marked wrong.</p>
        )}
        {question.stage === 'closed' && (
          <button type="button" className="button" disabled={busy} onClick={() => run('continue')}>
            Continue
          </button>
        )}
      </Primary>
      <div className="eyebrow">
        {question.category} · {points(question.value)}
        {question.stage === 'open'
          ? ' · buzzers open'
          : question.stage === 'shown'
            ? ' · buzzers closed'
            : ''}
      </div>
      <h2 className="quiz-question-text">{question.text}</h2>
      <p>
        Answer: <strong>{question.answer}</strong>
      </p>
      {question.media && (
        <>
          <MediaPlayer
            media={question.media}
            playback={question.playback}
            serverNow={serverNow}
            mode="host"
            playHere={playHere}
          />
          {question.media.kind !== 'image' && (
            <MediaControls run={run} playHere={playHere} setPlayHere={setPlayHere} />
          )}
        </>
      )}
      <BuzzOrder view={view} question={question} participants={participants} />
      <div className="form-row">
        {question.stage !== 'closed' && (
          <button
            type="button"
            className="button secondary small"
            disabled={busy}
            onClick={() => run('nobody')}
          >
            Nobody got it
          </button>
        )}
        {view.host?.canUndo && (
          <button
            type="button"
            className="button secondary small"
            disabled={busy}
            onClick={() => run('undo')}
          >
            Undo last ruling
          </button>
        )}
      </div>
      {(question.stage === 'open' || question.stage === 'rerule') && ruleable.length > 1 && (
        <div className="form-row" aria-label="Rule on another team">
          {ruleable
            .filter((buzz) => buzz.teamId !== answering)
            .map((buzz) => (
              <span key={buzz.teamId} className="form-row">
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => run('rule', { kind: 'right', teamId: buzz.teamId })}
                >
                  {teamName(view, buzz.teamId)} right
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => run('rule', { kind: 'wrong', teamId: buzz.teamId })}
                >
                  {teamName(view, buzz.teamId)} wrong
                </button>
              </span>
            ))}
        </div>
      )}
      {question.stage === 'open' && notInOrder.length > 0 && (
        <div className="form-row">
          <label>
            Add a team to the order
            <select
              className="field"
              value={other}
              onChange={(event) => setOther(event.target.value)}
            >
              <option value="">Choose a team</option>
              {notInOrder.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button secondary small"
            disabled={!other || busy}
            onClick={() => {
              run('addTeam', { teamId: other });
              setOther('');
            }}
          >
            Add
          </button>
        </div>
      )}
    </section>
  );
}

function WagerCard({
  view,
  wager,
  run,
  busy,
  serverNow,
}: {
  view: QuizView;
  wager: WagerView;
  run: Run;
  busy: boolean;
  serverNow(): number;
}) {
  const [team, setTeam] = useState(wager.teamId ?? '');
  const [stake, setStake] = useState('');
  const [playHere, setPlayHere] = useState(false);
  const range = wager.range;
  const quick = range
    ? [range.min, Math.max(range.min, Math.floor(range.max / 200) * 100), range.max]
    : [];
  return (
    <section className="panel stack quiz-card" aria-label="Wager square">
      <Primary>
        {(wager.stage === 'category' || wager.stage === 'team') && (
          <div className="form-row">
            <label>
              Wagering team
              <select
                className="field"
                value={team}
                onChange={(event) => setTeam(event.target.value)}
              >
                <option value="">Choose a team</option>
                {view.teams.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} ({points(entry.score)})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button"
              disabled={!team || busy}
              onClick={() => run('wagerTeam', { teamId: team })}
            >
              Confirm team
            </button>
          </div>
        )}
        {wager.stage === 'stake' && (
          <button type="button" className="button" disabled={busy} onClick={() => run('wagerShow')}>
            Show the question
          </button>
        )}
        {wager.stage === 'question' && (
          <div className="form-row">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => run('wagerRule', { kind: 'right' })}
            >
              Right {signed(wager.stake ?? 0)}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => run('wagerRule', { kind: 'wrong' })}
            >
              Wrong
            </button>
          </div>
        )}
        {wager.stage === 'result' && (
          <button type="button" className="button" disabled={busy} onClick={() => run('continue')}>
            Continue
          </button>
        )}
      </Primary>
      <div className="eyebrow">Wager square · {wager.category}</div>
      {wager.teamId && range && (
        <p>
          {teamName(view, wager.teamId)} may stake {points(range.min)} to {points(range.max)}.
          {wager.stake !== null && ` Stake: ${points(wager.stake)}.`}
        </p>
      )}
      {(wager.stage === 'team' || wager.stage === 'stake') && range && (
        <div className="form-row" aria-label="Stake">
          {quick.map((value, index) => (
            <button
              key={index}
              type="button"
              className="button secondary small"
              onClick={() => run('wagerStake', { stake: value })}
            >
              {['Minimum', 'Half', 'Maximum'][index]}: {points(value)}
            </button>
          ))}
          <label>
            Stake
            <input
              className="field"
              type="number"
              inputMode="numeric"
              step={100}
              min={range.min}
              max={range.max}
              value={stake}
              onChange={(event) => setStake(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="button secondary small"
            disabled={!stake}
            onClick={() => run('wagerStake', { stake: Number(stake) })}
          >
            Set stake
          </button>
        </div>
      )}
      <h2 className="quiz-question-text">{wager.text}</h2>
      <p>
        Answer: <strong>{wager.answer}</strong>
      </p>
      {wager.media && (wager.stage === 'question' || wager.stage === 'result') && (
        <>
          <MediaPlayer
            media={wager.media}
            playback={wager.playback}
            serverNow={serverNow}
            mode="host"
            playHere={playHere}
          />
          {wager.media.kind !== 'image' && (
            <MediaControls run={run} playHere={playHere} setPlayHere={setPlayHere} />
          )}
        </>
      )}
      {wager.ruling && (
        <p role="status">
          {wager.ruling.kind === 'right' ? 'Right' : 'Wrong'}: {signed(wager.ruling.delta)}
        </p>
      )}
      {view.host?.canUndo && (
        <button
          type="button"
          className="button secondary small"
          disabled={busy}
          onClick={() => run('undo')}
        >
          Undo the ruling
        </button>
      )}
    </section>
  );
}

function FinalCard({
  view,
  final,
  run,
  busy,
  participants,
  serverNow,
}: {
  view: QuizView;
  final: FinalView;
  run: Run;
  busy: boolean;
  participants: Props['participants'];
  serverNow(): number;
}) {
  const [stake, setStake] = useState(String(final.guaranteedStake));
  const [entryTeam, setEntryTeam] = useState('');
  const [entryValue, setEntryValue] = useState('');
  const [playHere, setPlayHere] = useState(false);
  const entries = final.entries ?? {};
  const phones =
    (final.stage === 'wagers' && final.wagersOn === 'phones') ||
    (final.stage === 'answers' && final.answersOn === 'phones');
  const locked = (id: string) =>
    final.stage === 'wagers' ? entries[id]?.wagerLocked : entries[id]?.answerLocked;
  const allLocked = phones && view.teams.every((team) => locked(team.id));
  const current = final.order[final.index];
  const currentEntry = current ? entries[current] : undefined;
  const takingWager =
    final.stage === 'wagers' || (final.stage === 'reveal' && final.wagersOn === 'inPerson');
  return (
    <section className="panel stack quiz-card" aria-label="Final question">
      <Primary>
        {final.stage === 'settings' && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => run('finalAdvance')}
          >
            Show the category
          </button>
        )}
        {final.stage === 'wagers' && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => run('finalAdvance')}
          >
            Close wagers and show the question
          </button>
        )}
        {final.stage === 'answers' && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => run('finalAdvance')}
          >
            Close answers and start the reveal
          </button>
        )}
        {final.stage === 'reveal' && current && final.step === 'answer' && (
          <div className="form-row">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => run('finalNext', { kind: 'right' })}
            >
              {teamName(view, current)} right
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => run('finalNext', { kind: 'wrong' })}
            >
              {teamName(view, current)} wrong
            </button>
          </div>
        )}
        {final.stage === 'reveal' && current && final.step !== 'answer' && (
          <button type="button" className="button" disabled={busy} onClick={() => run('finalNext')}>
            {final.step === 'ruling'
              ? 'Next: reveal the wager'
              : final.index + 1 < final.order.length
                ? 'Next team'
                : 'Finish the reveal'}
          </button>
        )}
      </Primary>
      <div className="eyebrow">Final question · {final.category}</div>
      {final.stage === 'settings' && (
        <div className="stack">
          <label>
            Guaranteed stake
            <input
              className="field"
              type="number"
              step={100}
              min={0}
              max={5000}
              value={stake}
              onChange={(event) => setStake(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="button secondary small"
            onClick={() => run('finalSettings', { guaranteedStake: Number(stake) })}
          >
            Set the guaranteed stake
          </button>
          {(['wagersOn', 'answersOn'] as const).map((key) => (
            <label key={key}>
              {key === 'wagersOn' ? 'Wagers' : 'Answers'}
              <select
                className="field"
                value={final[key]}
                onChange={(event) => run('finalSettings', { [key]: event.target.value })}
              >
                <option value="phones">On phones</option>
                <option value="inPerson">In person, on paper</option>
              </select>
            </label>
          ))}
        </div>
      )}
      <h2 className="quiz-question-text">{final.text}</h2>
      <p>
        Answer: <strong>{final.answer}</strong>
      </p>
      {final.media && final.stage !== 'settings' && final.stage !== 'wagers' && (
        <>
          <MediaPlayer
            media={final.media}
            playback={final.playback}
            serverNow={serverNow}
            mode="host"
            playHere={playHere}
          />
          {final.media.kind !== 'image' && (
            <MediaControls run={run} playHere={playHere} setPlayHere={setPlayHere} />
          )}
        </>
      )}
      {phones && (
        <div className="form-row">
          <button
            type="button"
            className="button secondary small"
            disabled={busy || final.deadline !== null}
            onClick={() => run('finalCountdown')}
          >
            Last 20 seconds
          </button>
          <Countdown deadline={final.deadline} serverNow={serverNow} />
          {allLocked && <p role="status">Every team has locked in.</p>}
        </div>
      )}
      <ul className="plain-list" aria-label="Teams’ entries">
        {view.teams.map((team) => {
          const entry = entries[team.id];
          return (
            <li key={team.id}>
              <strong>{team.name}</strong> ({points(team.score)}): wager {entry?.wager ?? '—'}
              {entry?.wagerLocked ? ' (locked)' : ''} · answer “{entry?.answer || '—'}”
              {entry?.answerLocked ? ' (locked)' : ''}
              {entry?.lastEditedBy && (
                <span className="muted">
                  {' '}
                  · last changed by{' '}
                  {entry.lastEditedBy === 'host'
                    ? 'you'
                    : personName(participants, entry.lastEditedBy)}
                </span>
              )}
              {final.revealed[team.id]?.delta !== null && final.revealed[team.id] && (
                <span> · {signed(final.revealed[team.id].delta ?? 0)}</span>
              )}
            </li>
          );
        })}
      </ul>
      {(takingWager || final.stage === 'answers') && (
        <div className="form-row" aria-label="Enter for a team">
          <label>
            Team
            <select
              className="field"
              value={entryTeam}
              onChange={(event) => setEntryTeam(event.target.value)}
            >
              <option value="">Choose a team</option>
              {view.teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {takingWager ? 'Wager' : 'Answer'}
            <input
              className="field"
              type={takingWager ? 'number' : 'text'}
              step={100}
              maxLength={80}
              value={entryValue}
              onChange={(event) => setEntryValue(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="button secondary small"
            disabled={!entryTeam || busy}
            onClick={() => {
              run(
                'finalHostEntry',
                takingWager
                  ? { teamId: entryTeam, wager: Number(entryValue) }
                  : { teamId: entryTeam, answer: entryValue },
              );
              setEntryValue('');
            }}
          >
            Enter for the team
          </button>
        </div>
      )}
      {final.stage === 'reveal' && current && (
        <p role="status">
          Revealing {teamName(view, current)}: answer “
          {currentEntry?.answer || (final.answersOn === 'inPerson' ? 'on paper' : 'none')}”, wager{' '}
          {currentEntry?.wager ?? (final.wagersOn === 'inPerson' ? 'not entered yet' : 0)}.
        </p>
      )}
      {view.host?.canUndo && (
        <button
          type="button"
          className="button secondary small"
          disabled={busy}
          onClick={() => run('undo')}
        >
          Undo this team’s ruling
        </button>
      )}
    </section>
  );
}

function Adjust({ view, run, busy }: { view: QuizView; run: Run; busy: boolean }) {
  const [team, setTeam] = useState('');
  const [amount, setAmount] = useState('100');
  const value = Number(amount);
  return (
    <details className="panel">
      <summary>Adjust a score</summary>
      <div className="form-row">
        <select
          className="field"
          aria-label="Team to adjust"
          value={team}
          onChange={(event) => setTeam(event.target.value)}
        >
          <option value="">Choose a team</option>
          {view.teams.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name} ({points(entry.score)})
            </option>
          ))}
        </select>
        <input
          className="field"
          aria-label="Amount"
          type="number"
          step={100}
          min={100}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <button
          type="button"
          className="button secondary small"
          disabled={!team || busy}
          onClick={() => run('adjust', { teamId: team, delta: value })}
        >
          Add
        </button>
        <button
          type="button"
          className="button secondary small"
          disabled={!team || busy}
          onClick={() => run('adjust', { teamId: team, delta: -value })}
        >
          Take away
        </button>
      </div>
    </details>
  );
}

export function HostView({ view: loaded, live, participants, serverNow, dispatch, busy }: Props) {
  const view = withLive(loaded, live);
  const [error, setError] = useState('');
  const run: Run = (type, payload) => {
    dispatch(type, payload).then(
      () => setError(''),
      (cause: Error) => setError(cause.message),
    );
  };
  const confirmRun = (question: string, type: string) => {
    if (window.confirm(question)) run(type, { confirm: true });
  };
  const host = view.host;
  const lastRound = view.round === view.roundCount - 1;
  const preview = host?.preview ?? null;
  return (
    <section className="stack quiz-host" aria-label="Quiz Board host controls">
      {error && <p role="alert">{error}</p>}
      {host && host.noPhone.length > 0 && (
        <p className="display-warning" role="status">
          No working phone: {host.noPhone.map((id) => teamName(view, id)).join(', ')}. Add them to
          the buzz order by hand.
        </p>
      )}
      <ScoreStrip view={view} />
      {view.phase === 'check' && (
        <section className="panel stack" aria-label="Buzzer check">
          <h2>Buzzer check</h2>
          <ul>
            {RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          <p>
            Teams whose buzz arrived:{' '}
            {view.checkBuzzed.length === 0
              ? 'none yet'
              : view.checkBuzzed.map((id) => teamName(view, id)).join(', ')}
          </p>
          <Primary>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => run('startRound')}
            >
              Start round 1
            </button>
          </Primary>
        </section>
      )}
      {view.phase === 'board' && view.board && (
        <section className="panel stack" aria-label={`Round ${view.round + 1} board`}>
          <div className="eyebrow">
            Round {view.round + 1} of {view.roundCount} · {teamName(view, view.picking)} picks
          </div>
          {preview ? (
            <div className="stack quiz-card" aria-label="Preview">
              <Primary>
                <div className="form-row">
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => run('show')}
                  >
                    Show to room
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() => run('closePreview')}
                  >
                    Close
                  </button>
                </div>
              </Primary>
              <div className="eyebrow">
                {preview.category} · {points(preview.value)}
                {preview.wager ? ' · wager square' : ''}
              </div>
              <h2 className="quiz-question-text">{preview.question}</h2>
              <p>
                Answer: <strong>{preview.answer}</strong>
              </p>
              <MediaPreview media={preview.media} />
            </div>
          ) : (
            <Board
              board={view.board}
              hostSquares={host?.boards[view.round]?.squares}
              disabled={busy}
              onPick={(category, level) => run('preview', { category, level })}
            />
          )}
          <div className="form-row">
            <label>
              Picking team
              <select
                className="field"
                value={view.picking ?? ''}
                onChange={(event) => run('setPicking', { teamId: event.target.value })}
              >
                {view.teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            {host?.canUndo && (
              <button
                type="button"
                className="button secondary small"
                disabled={busy}
                onClick={() => run('undo')}
              >
                Undo the last ruling
              </button>
            )}
            {view.round > 0 && (
              <button
                type="button"
                className="button secondary small"
                onClick={() => confirmRun('Go back to the previous round?', 'previousRound')}
              >
                Previous round
              </button>
            )}
            {lastRound && view.finalOn ? (
              <button
                type="button"
                className="button secondary small"
                onClick={() => window.confirm('Start the final question now?') && run('finalStart')}
              >
                Start the final question
              </button>
            ) : (
              <button
                type="button"
                className="button secondary small"
                onClick={() =>
                  confirmRun(
                    'Leave this round now? Its unplayed questions stay unused.',
                    'nextRound',
                  )
                }
              >
                {lastRound ? 'End the game' : 'Next round'}
              </button>
            )}
          </div>
        </section>
      )}
      {view.phase === 'question' && view.question && (
        <QuestionCard
          view={view}
          question={view.question}
          run={run}
          busy={busy}
          participants={participants}
          serverNow={serverNow}
        />
      )}
      {view.phase === 'wager' && view.wager && (
        <WagerCard view={view} wager={view.wager} run={run} busy={busy} serverNow={serverNow} />
      )}
      {view.phase === 'roundChange' && (
        <section className="panel stack" aria-label="Round change">
          <Primary>
            {view.round < view.roundCount ? (
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => run('startRound')}
              >
                Start round {view.round + 1}
              </button>
            ) : (
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => run('finalStart')}
              >
                Start the final question
              </button>
            )}
          </Primary>
          <h2>
            {view.round < view.roundCount
              ? `Round ${view.round + 1} is next`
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
              Categories: {view.board.categories.join(', ')} · values{' '}
              {view.board.values.map(points).join(', ')}
            </p>
          )}
          {host?.canUndo && (
            <button type="button" className="button secondary small" onClick={() => run('undo')}>
              Undo the last ruling
            </button>
          )}
          {view.round > 0 && (
            <button
              type="button"
              className="button secondary small"
              onClick={() => confirmRun('Go back to the previous round?', 'previousRound')}
            >
              Back to round {Math.min(view.round, view.roundCount)}
            </button>
          )}
        </section>
      )}
      {view.phase === 'final' && view.final && (
        <FinalCard
          view={view}
          final={view.final}
          run={run}
          busy={busy}
          participants={participants}
          serverNow={serverNow}
        />
      )}
      {view.phase === 'done' && (
        <section className="panel stack" aria-label="Game over">
          <h2>The game is over</h2>
          <p>Tap “Finish event” to record the results.</p>
          {host?.canUndo && (
            <button type="button" className="button secondary small" onClick={() => run('undo')}>
              Undo the last ruling
            </button>
          )}
        </section>
      )}
      {view.phase !== 'done' && <Adjust view={view} run={run} busy={busy} />}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={view.muted}
          onChange={(event) => run('mute', { muted: event.target.checked })}
        />
        Mute the shared screen’s sounds
      </label>
    </section>
  );
}
