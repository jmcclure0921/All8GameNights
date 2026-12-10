// Who must act on their phones right now, for the display's banner.
import type { EventSummary, Participant } from '../tournament/types';

export interface PhoneCall {
  message: string;
  names: string[];
  deadline: string | null;
}

/** Who must act on their phones in the live event, from what every viewer is sent. */
export function phoneCall(
  event: EventSummary | null,
  participants: Participant[],
): PhoneCall | null {
  if (!event) return null;
  const nameOf = new Map(participants.map((person) => [person.id, person.displayName]));
  if (event.status === 'forming') {
    const teamSet = event.teamSet;
    if (teamSet?.stage !== 'naming') return null;
    const waiting = teamSet.teams.flatMap((team) =>
      team.eligible.filter((id) => !team.lockedIn.includes(id)),
    );
    if (waiting.length === 0) return null;
    return {
      message: 'Name your team: vote on your phone.',
      names: waiting.map((id) => nameOf.get(id) ?? 'A player'),
      deadline: teamSet.namingDeadline,
    };
  }
  const attention = event.attention;
  if (event.status !== 'active' || !attention) return null;
  const teamName = new Map(event.teams.map((team) => [team.id, team.name]));
  const names = attention.teamIds?.length
    ? attention.teamIds.map((id) => teamName.get(id) ?? 'A team')
    : attention.participantIds.map((id) => nameOf.get(id) ?? 'A player');
  return { message: attention.message, names, deadline: attention.deadline };
}
