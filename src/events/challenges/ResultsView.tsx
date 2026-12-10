// The finish screen: every player's points, each team's share passed, the best team, and the
// fastest pass, on phones and on the shared screen.
import type { EventSummary, Participant } from '../../features/tournament/types';
import { formatTime } from './shared';
import type { ChallengesRecap } from './types';

export function ResultsView({
  recap,
  display,
}: {
  event: EventSummary;
  recap: unknown;
  participants: Participant[];
  display: boolean;
}) {
  const value = recap as ChallengesRecap | null;
  if (!value || !Array.isArray(value.teams)) return null;
  const teamName = (id: string) => value.teams.find((team) => team.teamId === id)?.name ?? 'A team';
  return (
    <section
      className={`panel stack ch-results${display ? ' large' : ''}`}
      aria-label="Challenges results"
    >
      <h2>
        {value.best.length === 0
          ? 'No challenge was recorded'
          : `Best team: ${value.best.map(teamName).join(' and ')}`}
      </h2>
      {value.fastest && (
        <p>
          Fastest pass: {value.fastest.name}, {value.fastest.challenge}, in{' '}
          {formatTime(value.fastest.ms)}
        </p>
      )}
      <ol aria-label="Teams by share passed">
        {value.teams.map((team) => (
          <li key={team.teamId}>
            {team.name}: {team.passed} of {team.recorded} passed{team.level ? ' (level)' : ''}
          </li>
        ))}
      </ol>
      <table className="ch-table">
        <caption>Points</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Challenge</th>
            <th scope="col">Result</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {value.players.map((player) => (
            <tr key={player.participantId}>
              <th scope="row">{player.name}</th>
              <td>{player.challenge}</td>
              <td>
                {player.passed === null
                  ? 'Not played'
                  : `${player.passed ? '✓ Passed' : '✗ Failed'}${
                      player.ms !== null ? ` in ${formatTime(player.ms)}` : ''
                    }${player.timedOut ? ', time ran out' : ''}`}
              </td>
              <td>{player.points ?? '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
