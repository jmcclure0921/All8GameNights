import type { EventSummary } from '../tournament/types';

/** "Hosted by …" for any viewer, or nothing while the admin hosts. */
export function hostLabel(event: EventSummary) {
  if (event.host.participantId && event.host.displayName) {
    return `Hosted by ${event.host.displayName}`;
  }
  return null;
}
