// The winner and a short recap: shown on every screen once the game is over, and again with
// the finished event's results after any tie-break.
import type { EventSummary, Participant } from '../../features/tournament/types';
import { personName, points } from './shared';
import type { Recap } from './types';

export function RecapPanel({
  recap,
  teams,
  participants,
}: {
  recap: Recap;
  teams: { id: string; name: string }[];
  participants: Participant[];
}) {
  const name = (id: string) => teams.find((team) => team.id === id)?.name ?? 'A team';
  return (
    <section className="panel stack quiz-recap" aria-label="Winner and recap">
      <h2 className="display-winners">
        {recap.winners.length === 0
          ? 'Nobody scored this time'
          : `${recap.winners.map(name).join(' and ')} win${recap.winners.length === 1 ? 's' : ''}!`}
      </h2>
      <ul className="plain-list">
        {recap.fastest && (
          <li>
            Fastest buzzer: {personName(participants, recap.fastest.participantId)} (first in{' '}
            {recap.fastest.count} time{recap.fastest.count === 1 ? '' : 's'})
          </li>
        )}
        {recap.mostSteals && (
          <li>
            Most steals: {recap.mostSteals.teamIds.map(name).join(' and ')} (
            {recap.mostSteals.count})
          </li>
        )}
        {recap.biggestStake && (
          <li>
            Biggest stake won: {name(recap.biggestStake.teamId)}, {points(recap.biggestStake.stake)}
          </li>
        )}
      </ul>
    </section>
  );
}

export function ResultsView({
  event,
  recap,
  participants,
}: {
  event: EventSummary;
  recap: unknown;
  participants: Participant[];
  display: boolean;
}) {
  const value = recap as Recap | null;
  const scores = event.results?.teams ?? {};
  return (
    <div className="stack">
      {value && Array.isArray(value.winners) && (
        <RecapPanel recap={value} teams={event.teams} participants={participants} />
      )}
      {Object.keys(scores).length > 0 && (
        <ol aria-label={`Scores in ${event.title}`}>
          {Object.entries(scores)
            .sort(([, a], [, b]) => b - a)
            .map(([id, score]) => (
              <li key={id}>
                {event.teams.find((team) => team.id === id)?.name ?? 'A team'}: {points(score)}
              </li>
            ))}
        </ol>
      )}
    </div>
  );
}
