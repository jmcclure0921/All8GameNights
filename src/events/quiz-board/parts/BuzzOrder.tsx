// The buzz order: each team in the order its first buzz reached the server, with who
// buzzed. The answering team is shown large; teams marked wrong are struck out and labelled.
import type { Participant } from '../../../features/tournament/types';
import { ordinal, personName, teamName } from '../shared';
import type { QuestionView, QuizView } from '../types';

export function BuzzOrder({
  view,
  question,
  participants,
  large = false,
}: {
  view: QuizView;
  question: QuestionView;
  participants: Participant[];
  large?: boolean;
}) {
  if (question.buzzes.length === 0) return null;
  const answering = question.answering;
  return (
    <div className={`quiz-buzz-order${large ? ' large' : ''}`}>
      {answering && (
        <p className="quiz-answering" role="status">
          <span className="quiz-answering-team">{teamName(view, answering)}</span> to answer
        </p>
      )}
      <ol aria-label="Buzz order">
        {question.buzzes.map((buzz, index) => {
          const wrong = question.wrong.includes(buzz.teamId);
          return (
            <li
              key={buzz.teamId}
              className={`${wrong ? 'wrong' : ''}${buzz.teamId === answering ? ' answering' : ''}`}
            >
              {ordinal(index + 1)}: {teamName(view, buzz.teamId)}{' '}
              <span className="muted">
                ({buzz.byHost ? 'added by the host' : personName(participants, buzz.participantId)})
              </span>
              {wrong && <strong> · wrong</strong>}
              {buzz.teamId === answering && <strong> · answering</strong>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
