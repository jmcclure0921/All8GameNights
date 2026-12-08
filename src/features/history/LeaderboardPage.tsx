// The Hall of Fame: the all-time table (wins, then points earned as a share of points
// possible), the top performers per event type, and every completed tournament.
import { useEffect, useState } from 'react';
import { gameNightApi } from '../tournament/game-night-api';
import type { AllTimeEntry, EventRecord, LeaderboardEntry } from '../tournament/types';
import { EmptyState, ErrorState, LoadingState } from '../../components/Feedback';
import { shareText, sortLeaderboardEntries } from './leaderboard-utils';

function AllTime({ rows }: { rows: AllTimeEntry[] }) {
  return (
    <section className="panel stack" aria-labelledby="all-time-heading">
      <h2 id="all-time-heading">All-time table</h2>
      <p className="muted">
        Ranked by tournaments won, then by points earned out of the points possible in the events
        each player took part in.
      </p>
      <div className="table-scroll">
        <table aria-labelledby="all-time-heading">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Player</th>
              <th scope="col">Won</th>
              <th scope="col">Attended</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.profileId}>
                <td>{index + 1}</td>
                <th scope="row">{row.displayName}</th>
                <td>{row.wins}</td>
                <td>{row.tournamentsAttended}</td>
                <td>{shareText(row.pointsEarned, row.pointsPossible)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function EventRecords({ records }: { records: EventRecord[] }) {
  return (
    <section className="panel stack" aria-labelledby="event-records-heading">
      <h2 id="event-records-heading">Top performers by event</h2>
      {records.map((record) => (
        <div key={record.typeKey}>
          <h3>{record.name}</h3>
          <ol aria-label={`Top performers in ${record.name}`}>
            {record.top.map((row) => (
              <li key={row.profileId}>
                <strong>{row.displayName}</strong>:{' '}
                {shareText(row.pointsEarned, row.pointsPossible)}{' '}
                <span className="muted">
                  over {row.eventsPlayed} event{row.eventsPlayed === 1 ? '' : 's'}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

export function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [allTime, setAllTime] = useState<AllTimeEntry[]>([]);
  const [records, setRecords] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    gameNightApi
      .leaderboard()
      .then((result) => {
        if (!active) return;
        setEntries(result.entries);
        setAllTime(result.allTime ?? []);
        setRecords(result.eventRecords ?? []);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : 'Could not load past winners.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <section className="page-heading">
        <div className="eyebrow">The bragging-rights archive</div>
        <h1>Hall of Fame</h1>
        <p>Every champion, every comeback, every unforgettable game night.</p>
      </section>
      {loading && <LoadingState message="Loading past winners…" />}
      {error && <ErrorState message={error} title="Past winners unavailable" />}
      {!loading && !error && entries.length === 0 && (
        <EmptyState
          title="No champions yet"
          message="Finish your first game night and its winners will be remembered here."
        />
      )}
      {allTime.length > 0 && <AllTime rows={allTime} />}
      {records.length > 0 && <EventRecords records={records} />}
      {entries.length > 0 && (
        <section className="history-list" aria-label="Previous game-night results">
          <h2>Tournaments</h2>
          {sortLeaderboardEntries(entries).map((entry) => (
            <article className="panel history-card" key={entry.gameNightId}>
              <div>
                <div className="eyebrow">{new Date(entry.date).toLocaleDateString()}</div>
                <h3 className="history-winner">
                  {entry.winners.length > 0
                    ? `🏆 ${entry.winners.map((winner) => winner.displayName).join(' & ')}`
                    : 'No winner: nobody scored'}
                </h3>
              </div>
              <div>
                {entry.winners.length > 0 && <strong>{entry.winners[0].score} points</strong>}
                <p className="muted">
                  {entry.participants
                    .map((participant) => `${participant.displayName}: ${participant.score}`)
                    .join(' · ')}
                </p>
              </div>
            </article>
          ))}
        </section>
      )}
    </>
  );
}
