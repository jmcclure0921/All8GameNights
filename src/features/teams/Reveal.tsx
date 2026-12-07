// The teams and their names, once decided: shown to everyone before the event begins.
import type { Participant, TeamSetView } from '../tournament/types';

export function Reveal({
  teamSet,
  participants,
  myTeamId,
}: {
  teamSet: TeamSetView;
  participants: Participant[];
  myTeamId?: string | null;
}) {
  const names = new Map(participants.map((person) => [person.id, person.displayName]));
  return (
    <section className="panel stack" aria-label="The teams">
      <h2>The teams</h2>
      <ul className="team-list">
        {teamSet.teams.map((team) => (
          <li key={team.id} aria-label={team.name ?? team.placeholder}>
            <strong>{team.name ?? team.placeholder}</strong>
            {team.id === myTeamId && <span className="muted"> (your team)</span>}
            <div className="muted">
              {team.memberIds.map((id) => names.get(id) ?? 'A player').join(', ')}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
