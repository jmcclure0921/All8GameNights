import type { EventSummary } from './types';

const LIVE: EventSummary['status'][] = ['forming', 'active', 'tiebreak'];

/**
 * The tournament's live event: the one top-level event forming, running, or waiting on a
 * tie. A running tie-breaker belongs to the event it settles.
 */
export function liveEventOf(events: EventSummary[] | undefined): EventSummary | null {
  return events?.find((event) => !event.parentEventId && LIVE.includes(event.status)) ?? null;
}

/** The running tie-breaker of an event waiting on a tie, if any. */
export function runningTiebreaker(
  event: EventSummary | null,
  events: EventSummary[],
): EventSummary | null {
  const running = event?.status === 'tiebreak' ? event.tie?.running : null;
  return running ? (events.find((entry) => entry.id === running) ?? null) : null;
}

/** Events shown in lists: tie-breakers of an event are shown with that event instead. */
export function listedEvents(events: EventSummary[]): EventSummary[] {
  return events.filter((event) => !event.parentEventId);
}
