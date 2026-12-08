// A checked-in player's home: the running event, their team, the event list and their
// history, the scoreboard, and a switch to step away for a while.
import { useState, type ReactNode } from 'react';
import { HostOfferPrompt } from '../hosts/HostControls';
import { rosterApi } from '../roster/roster-api';
import { Scoreboard } from '../scoring/Scoreboard';
import { PendingEvent } from './EventList';
import { EventsOverview } from './SpectatorHome';
import type { EventSummary, GameNight, Participant } from './types';
import type { TournamentTab } from './tabs';

/** The player's team in the running event, once teams exist. */
function MyTeam({
  event,
  self,
  participants,
}: {
  event: EventSummary | null;
  self: Participant;
  participants: Participant[];
}) {
  const names = new Map(participants.map((person) => [person.id, person.displayName]));
  // While teams are formed and named, the player's team shows once the host confirms it.
  if (event?.status === 'forming') {
    const forming = event.teamSet?.teams.find(({ id }) => id === event.teamSet?.myTeam?.teamId);
    if (!forming) return null;
    const members = forming.memberIds.map((id) => names.get(id)).filter(Boolean);
    return (
      <section className="panel stack" aria-labelledby="my-team-heading">
        <h2 id="my-team-heading">Your team: {forming.name ?? forming.placeholder}</h2>
        {members.length > 0 && <p className="muted">{members.join(', ')}</p>}
      </section>
    );
  }
  const teamId = event?.players.find((player) => player.participantId === self.id)?.teamId;
  const team = teamId ? event?.teams.find(({ id }) => id === teamId) : undefined;
  if (!event || !team) return null;
  const mates = event.players
    .filter((player) => player.teamId === team.id && !player.left)
    .map((player) => names.get(player.participantId))
    .filter(Boolean);
  return (
    <section className="panel stack" aria-labelledby="my-team-heading">
      <h2 id="my-team-heading">Your team: {team.name}</h2>
      {mates.length > 0 && <p className="muted">{mates.join(', ')}</p>}
    </section>
  );
}

/** "I'm away for a bit": the player is left out of events that start meanwhile. */
function AwaySwitch({
  code,
  self,
  onChanged,
  onError,
}: {
  code: string;
  self: Participant;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  // Shows the new setting at once while it is being saved.
  const [saving, setSaving] = useState<boolean | null>(null);
  return (
    <label className="check-row">
      <input
        type="checkbox"
        checked={saving ?? Boolean(self.away)}
        disabled={saving !== null}
        onChange={async (event) => {
          const away = event.target.checked;
          setSaving(away);
          try {
            await rosterApi.setAway(code, self.id, away);
            await onChanged();
          } catch (cause) {
            onError(cause instanceof Error ? cause.message : 'Could not change that.');
          } finally {
            setSaving(null);
          }
        }}
      />
      I'm away for a bit (leave me out of events)
    </label>
  );
}

export function PlayerHome({
  code,
  gameNight,
  self,
  tab,
  liveEvent,
  liveEventPanel,
  onChanged,
  onError,
}: {
  code: string;
  gameNight: GameNight;
  self: Participant;
  tab: TournamentTab;
  liveEvent: EventSummary | null;
  liveEventPanel: ReactNode;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const standings = gameNight.participants.filter((participant) => !participant.removed);
  // While teams are formed nobody is listed as playing yet: during the host's draft every
  // player waits, and once teams are confirmed the player's own team says they are in.
  const forming =
    liveEvent?.status === 'forming' &&
    (liveEvent.teamSet?.stage === 'draft' || Boolean(liveEvent.teamSet?.myTeam));
  const playing =
    forming ||
    Boolean(liveEvent?.players.some((player) => player.participantId === self.id && !player.left));
  // Events this player hosts that have not started: theirs to set up and start.
  const hosting = gameNight.events.filter(
    (event) => event.status === 'pending' && event.viewerIsHost,
  );
  return (
    <div className="game-layout">
      <HostOfferPrompt
        code={code}
        gameNight={gameNight}
        participantId={self.id}
        onChanged={onChanged}
        onError={onError}
      />
      {gameNight.status !== 'completed' && (
        <section className="panel">
          <AwaySwitch code={code} self={self} onChanged={onChanged} onError={onError} />
        </section>
      )}
      {tab === 'event' && (
        <>
          {liveEvent && !playing && (
            <p className="muted" role="note">
              You are not in this event; you can follow along.
            </p>
          )}
          <MyTeam event={liveEvent} self={self} participants={gameNight.participants} />
          {liveEventPanel}
        </>
      )}
      {tab === 'events' && hosting.length > 0 && (
        <section className="panel stack" aria-labelledby="hosting-heading">
          <h2 id="hosting-heading">Events you host</h2>
          <ol className="stack" aria-label="Events you host">
            {hosting.map((event, index) => (
              <PendingEvent
                key={event.id}
                code={code}
                gameNight={gameNight}
                event={event}
                index={index}
                pending={hosting}
                playerHost
                onChanged={onChanged}
                onError={onError}
              />
            ))}
          </ol>
        </section>
      )}
      {tab === 'events' && <EventsOverview gameNight={gameNight} participantId={self.id} />}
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
