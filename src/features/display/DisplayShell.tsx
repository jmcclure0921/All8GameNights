// The shared screen: no controls, and only what everyone in the room may see (it reads the
// tournament as an anonymous viewer). Below the header it follows the night by itself: the
// lobby with who is here and the standings, team forming and naming, the running event's
// display screen, the last event's results between events, and the winners at the end.
import type { ReactNode } from 'react';
import { clientEventPlugin } from '../../events/registry';
import { hostLabel } from '../hosts/host-label';
import { Scoreboard } from '../scoring/Scoreboard';
import { EventResults } from '../tournament/EventHost';
import type { EventSummary, GameNight, Participant } from '../tournament/types';
import { AttentionBanner, ConnectionWarning } from './Attention';
import { DisplayHeader } from './Header';
import { phoneCall } from './phone-call';
import { useSoundAllowed } from './sound';
import { SoundPrompt } from './SoundPrompt';

function LastResults({
  event,
  participants,
}: {
  event: EventSummary;
  participants: Participant[];
}) {
  const Recap = clientEventPlugin(event.typeKey)?.ResultsView;
  return (
    <section className="panel stack" aria-label={`Results of ${event.title}`}>
      <div className="eyebrow">Last event</div>
      <h2>{event.title}</h2>
      {Recap && event.results ? (
        <Recap event={event} recap={event.results.recap} participants={participants} display />
      ) : (
        <EventResults event={event} participants={participants} />
      )}
    </section>
  );
}

function Lobby({ code, gameNight }: { code: string; gameNight: GameNight }) {
  const present = gameNight.participants.filter((person) => !person.removed);
  const finished = gameNight.events.filter((event) => event.status === 'finished');
  const last = finished[finished.length - 1] ?? null;
  const next = gameNight.events.filter((event) => event.status === 'pending');
  return (
    <div className="display-grid">
      {last && <LastResults event={last} participants={gameNight.participants} />}
      {gameNight.status !== 'setup' && <Scoreboard code={code} participants={present} />}
      <section className="panel stack" aria-labelledby="display-here-heading">
        <h2 id="display-here-heading">Checked in ({present.length})</h2>
        {present.length === 0 ? (
          <p className="muted">Nobody yet. Scan the code to check in.</p>
        ) : (
          <ul className="display-names" aria-label="Checked-in players">
            {present.map((person) => (
              <li key={person.id}>
                {person.displayName}
                {person.away && <span className="muted"> (away)</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {next.length > 0 && (
        <section className="panel stack" aria-labelledby="display-next-heading">
          <h2 id="display-next-heading">Coming up</h2>
          <ol aria-label="Coming up">
            {next.map((event) => (
              <li key={event.id}>
                <strong>{event.title}</strong> <span className="muted">({event.name})</span>
                {hostLabel(event) && ` · ${hostLabel(event)}`}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Finale({ code, gameNight }: { code: string; gameNight: GameNight }) {
  const present = gameNight.participants.filter((person) => !person.removed);
  const winners = gameNight.winners ?? [];
  return (
    <div className="display-grid">
      <section className="panel stack" aria-label="Winners">
        <div className="eyebrow">Tournament complete</div>
        <h2 className="display-winners">
          {winners.length > 0
            ? `${winners.map(({ displayName }) => displayName).join(' & ')} win${winners.length === 1 ? 's' : ''}!`
            : 'Nobody scored tonight.'}
        </h2>
      </section>
      <Scoreboard code={code} participants={present} />
    </div>
  );
}

export function DisplayShell({
  code,
  gameNight,
  liveEvent,
  liveEventPanel,
  connected,
}: {
  code: string;
  gameNight: GameNight;
  liveEvent: EventSummary | null;
  liveEventPanel: ReactNode;
  connected: boolean;
}) {
  const call = phoneCall(liveEvent, gameNight.participants);
  const soundAllowed = useSoundAllowed();
  return (
    <section className="display-shell" aria-label="Shared display">
      <DisplayHeader code={code} wifi={gameNight.wifi ?? null} slim={Boolean(liveEvent)} />
      <SoundPrompt allowed={soundAllowed} />
      <ConnectionWarning connected={connected} />
      {call && <AttentionBanner call={call} />}
      {gameNight.status === 'completed' ? (
        <Finale code={code} gameNight={gameNight} />
      ) : liveEvent ? (
        <div className="display-event">{liveEventPanel}</div>
      ) : (
        <Lobby code={code} gameNight={gameNight} />
      )}
    </section>
  );
}
