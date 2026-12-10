// Every team's score, with the team that picks next marked in words.
import { points } from '../shared';
import type { QuizView } from '../types';

export function ScoreStrip({ view, highlight }: { view: QuizView; highlight?: string | null }) {
  return (
    <ul className="quiz-scores" aria-label="Scores">
      {view.teams.map((team) => (
        <li
          key={team.id}
          className={`${team.id === view.picking ? 'picking' : ''}${team.id === highlight ? ' mine' : ''}`}
        >
          <span className="quiz-score-name">{team.name}</span>
          <span className="quiz-score-value">{points(team.score)}</span>
          {team.id === view.picking && view.phase !== 'final' && (
            <span className="quiz-score-tag">picks next</span>
          )}
          {team.id === highlight && <span className="quiz-score-tag">your team</span>}
        </li>
      ))}
    </ul>
  );
}
