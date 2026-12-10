import type { EventSummary, Participant } from '../features/tournament/types';

const STATUS_LABELS: Record<EventSummary['status'], string> = {
  pending: 'Not started',
  forming: 'Forming teams',
  active: 'In progress',
  tiebreak: 'Breaking a tie',
  finished: 'Finished',
  cancelled: 'Cancelled',
};

/** Shown for an event type this app has no screens for. */
export function FallbackCard({
  event,
  participants,
}: {
  event: EventSummary;
  participants: Participant[];
}) {
  const names = new Map(
    participants.map((participant) => [participant.id, participant.displayName]),
  );
  const playing = event.players.filter((player) => !player.left);
  return (
    <section className="panel stack" aria-label={`${event.title} (${event.name})`}>
      <div>
        <div className="eyebrow">{event.name}</div>
        <h2>{event.title}</h2>
        <p className="muted">{STATUS_LABELS[event.status]}</p>
      </div>
      {event.teams.length > 0 && (
        <ul aria-label="Teams">
          {event.teams.map((team) => (
            <li key={team.id}>
              {team.name}:{' '}
              {playing
                .filter((player) => player.teamId === team.id)
                .map((player) => names.get(player.participantId) ?? 'A player')
                .join(', ')}
            </li>
          ))}
        </ul>
      )}
      {event.teams.length === 0 && playing.length > 0 && (
        <p>
          Players:{' '}
          {playing.map((player) => names.get(player.participantId) ?? 'A player').join(', ')}
        </p>
      )}
    </section>
  );
}
