import { useEffect, useState } from 'react';
import type { Participant, Team } from '../tournament/types';
import { rankParticipants } from '../tournament/leaderboard-rank';
import { EmptyState } from '../../components/Feedback';
import { breakdownFor, scoringApi, type ScoreEntry } from './scoring-api';

interface ScoreboardProps {
  code: string;
  participants: Participant[];
  teams: Team[];
}

function formatPoints(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

/** The ledger behind the totals, reloaded whenever a total changes. */
function useScoreEntries(code: string, participants: Participant[]) {
  const [entries, setEntries] = useState<ScoreEntry[] | null>(null);
  const totals = participants.map(({ id, score }) => `${id}:${score}`).join(',');
  useEffect(() => {
    let current = true;
    void scoringApi
      .entries(code)
      .then((result) => {
        if (current) setEntries(result.entries);
      })
      .catch(() => {
        if (current) setEntries(null);
      });
    return () => {
      current = false;
    };
  }, [code, totals]);
  return entries;
}

function Breakdown({
  participant,
  entries,
}: {
  participant: Participant;
  entries: ScoreEntry[] | null;
}) {
  if (!entries) return <p className="muted small-text">The breakdown is loading.</p>;
  const lines = breakdownFor(participant.id, entries);
  if (lines.length === 0) return <p className="muted small-text">No points recorded yet.</p>;
  return (
    <ul className="breakdown" aria-label={`Points breakdown for ${participant.displayName}`}>
      {lines.map((line) => (
        <li key={line.key}>
          <span>
            {line.label}
            {line.detail && <span className="muted small-text"> · {line.detail}</span>}
          </span>
          <span>{formatPoints(line.points)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Scoreboard({ code, participants, teams }: ScoreboardProps) {
  const ranked = rankParticipants(participants);
  const entries = useScoreEntries(code, participants);
  let teamRank = 0;
  let previousTeamScore: number | null = null;
  const rankedTeams = [...teams]
    .sort((left, right) => right.score - left.score)
    .map((team, index) => {
      if (team.score !== previousTeamScore) teamRank = index + 1;
      previousTeamScore = team.score;
      return { ...team, rank: teamRank };
    });
  return (
    <section className="panel scoreboard" aria-labelledby="scoreboard-heading">
      <div className="host-toolbar">
        <div>
          <div className="eyebrow">The leaderboard</div>
          <h2 id="scoreboard-heading">Current standings</h2>
        </div>
        <span className="muted">
          {participants.length} player{participants.length === 1 ? '' : 's'}
        </span>
      </div>
      {ranked.length === 0 ? (
        <EmptyState title="No players yet" message="Add players to see the scoreboard." />
      ) : (
        <ol
          className="score-list"
          aria-label="Current standings"
          aria-live="polite"
          aria-atomic="false"
        >
          {ranked.map((participant) => (
            <li className="score-row" key={participant.id}>
              <span className="rank" aria-label={`Rank ${participant.rank}`}>
                {participant.rank}
              </span>
              <span className="score-name">
                {participant.displayName}
                {participant.teamId && (
                  <span className="muted">
                    {teams.find(({ id }) => id === participant.teamId)?.name}
                  </span>
                )}
              </span>
              <span className="score-value" aria-label={`${participant.score} points`}>
                {participant.score}
              </span>
              <details className="score-breakdown">
                <summary aria-label={`Breakdown for ${participant.displayName}`}>Breakdown</summary>
                <Breakdown participant={participant} entries={entries} />
              </details>
            </li>
          ))}
        </ol>
      )}
      {rankedTeams.length > 0 && (
        <section aria-labelledby="team-standings-heading">
          <h3 id="team-standings-heading">Team standings</h3>
          <ol className="score-list" aria-label="Team standings" aria-live="polite">
            {rankedTeams.map((team) => {
              const members = participants
                .filter((participant) => participant.teamId === team.id)
                .map((participant) => participant.displayName);
              return (
                <li className="score-row" key={team.id}>
                  <span className="rank" aria-label={`Rank ${team.rank}`}>
                    {team.rank}
                  </span>
                  <div className="score-name">
                    <span>{team.name}</span>
                    <span className="team-members">
                      {members.length > 0
                        ? `Players: ${members.join(', ')}`
                        : 'No players assigned'}
                    </span>
                  </div>
                  <span className="score-value" aria-label={`${team.score} points`}>
                    {team.score}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </section>
  );
}
