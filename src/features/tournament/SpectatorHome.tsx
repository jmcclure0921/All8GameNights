// What a phone that is only watching sees, and the shared display: the running event,
// the event list with results, and the scoreboard. Nothing here changes anything.
import { hostLabel } from '../hosts/host-label';
import type { ReactNode } from 'react';
import { Scoreboard } from '../scoring/Scoreboard';
import { EventResults } from './EventHost';
import type { EventSummary, GameNight } from './types';
import { listedEvents } from './live-event';
import type { TournamentTab } from './tabs';

const STATUS_LABEL: Record<EventSummary['status'], string> = {
  pending: 'Coming up',
  forming: 'Forming teams',
  active: 'Playing now',
  tiebreak: 'Breaking a tie',
  finished: 'Finished',
  cancelled: 'Cancelled',
};

/** Upcoming and running events, then finished events with their results. */
export function EventsOverview({
  gameNight,
  participantId = null,
}: {
  gameNight: GameNight;
  /** The viewing player, to say which upcoming events they are in. */
  participantId?: string | null;
}) {
  const upcoming = listedEvents(gameNight.events).filter(
    (event) => event.status !== 'finished' && event.status !== 'cancelled',
  );
  const finished = listedEvents(gameNight.events).filter((event) => event.status === 'finished');
  return (
    <>
      <section className="panel stack" aria-labelledby="upcoming-events-heading">
        <h2 id="upcoming-events-heading">Events</h2>
        {upcoming.length === 0 ? (
          <p className="muted">
            {gameNight.status === 'setup'
              ? 'The admin is setting up the tournament. Events will appear here when it starts.'
              : 'No events are lined up right now.'}
          </p>
        ) : (
          <ul className="plain-list" aria-label="Upcoming events">
            {upcoming.map((event) => {
              const mine =
                participantId !== null &&
                event.players.some(
                  (player) => player.participantId === participantId && !player.left,
                );
              return (
                <li key={event.id}>
                  <strong>{event.title}</strong> <span className="muted">({event.name})</span> ·{' '}
                  {STATUS_LABEL[event.status]}
                  {hostLabel(event) && ` · ${hostLabel(event)}`}
                  {mine && ' · you are playing'}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {finished.length > 0 && (
        <section className="panel stack" aria-labelledby="past-events-heading">
          <h2 id="past-events-heading">Event results</h2>
          {finished.map((event) => (
            <div key={event.id}>
              <strong>{event.title}</strong>
              {participantId && event.results?.players[participantId] && (
                <span className="muted">
                  {' '}
                  · you scored {event.results.players[participantId].points}
                </span>
              )}
              <EventResults event={event} participants={gameNight.participants} />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

export function SpectatorHome({
  code,
  gameNight,
  tab,
  liveEventPanel,
  display,
}: {
  code: string;
  gameNight: GameNight;
  tab: TournamentTab;
  liveEventPanel: ReactNode;
  /** The shared display shows everything at once, with no tabs. */
  display: boolean;
}) {
  const standings = gameNight.participants.filter((participant) => !participant.removed);
  if (display) {
    return (
      <div className="game-layout display-mode">
        {liveEventPanel}
        {gameNight.status !== 'setup' && <Scoreboard code={code} participants={standings} />}
        <EventsOverview gameNight={gameNight} />
      </div>
    );
  }
  return (
    <div className="game-layout">
      {tab === 'event' && liveEventPanel}
      {tab === 'events' && <EventsOverview gameNight={gameNight} />}
      {tab === 'scores' &&
        (gameNight.status === 'setup' ? (
          <section className="panel">
            <p className="muted">Scores appear here once the tournament starts.</p>
          </section>
        ) : (
          <Scoreboard code={code} participants={standings} />
        ))}
    </div>
  );
}
