// The shell around one event's screens: picks the event type's view for this device's
// role (host, player, or onlooker; display mode shows the display view), wires dispatch,
// refresh, the live value, and the server clock, and gives the host finish and cancel.
import { useState } from 'react';
import { FallbackCard } from '../../events/FallbackCard';
import { clientEventPlugin } from '../../events/registry';
import type { EventViewer } from '../../events/types';
import { ApiRequestError } from '../../lib/api-client';
import { serverClock } from '../../lib/server-clock';
import { Forming, LatePlacement } from '../teams/Forming';
import { eventApi } from './event-api';
import type { EventSummary, Participant } from './types';
import type { LoadedView } from './useTournament';

interface EventHostProps {
  code: string;
  event: EventSummary;
  participants: Participant[];
  viewerParticipantId: string | null;
  live: unknown | null;
  display?: boolean;
  /** Admin: players who arrived during a running team event and wait for a team. */
  lateArrivals?: string[];
  /** Reloads the event's view, or merges the view an action of this device returned. */
  refresh(loaded?: LoadedView): Promise<void>;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}

export function eventViewerFor(event: EventSummary, participantId: string | null): EventViewer {
  if (event.viewerIsHost) return { role: 'host', participantId };
  const playing = event.players.some(
    (player) => player.participantId === participantId && !player.left,
  );
  return { role: playing ? 'player' : 'viewer', participantId };
}

export function EventResults({
  event,
  participants,
}: {
  event: EventSummary;
  participants: Participant[];
}) {
  if (!event.results) return null;
  const names = new Map(
    participants.map((participant) => [participant.id, participant.displayName]),
  );
  const rows = Object.entries(event.results.players).sort(
    ([, left], [, right]) => right.points - left.points,
  );
  return (
    <ol aria-label={`Results of ${event.title}`}>
      {rows.map(([id, result]) => (
        <li key={id}>
          {names.get(id) ?? 'A player'}: {result.points} of {result.possible}
        </li>
      ))}
    </ol>
  );
}

export function EventHost({
  code,
  event,
  participants,
  viewerParticipantId,
  live,
  display = false,
  lateArrivals = [],
  refresh,
  onChanged,
  onError,
}: EventHostProps) {
  const [busy, setBusy] = useState(false);
  const plugin = clientEventPlugin(event.typeKey);
  const viewer = eventViewerFor(event, viewerParticipantId);

  async function dispatch(type: string, payload?: unknown) {
    if (display || viewer.role === 'viewer') return;
    setBusy(true);
    try {
      // The answer carries this device's new view, so no reload is needed.
      const result = await eventApi.action(code, event.id, type, payload ?? null);
      await refresh(result).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(kind: 'finish' | 'cancel') {
    const question =
      kind === 'finish'
        ? `Finish “${event.title}” and add its results to the scores?`
        : `Cancel “${event.title}”? Nobody scores from it.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      if (kind === 'cancel') {
        await eventApi.cancel(code, event.id);
      } else {
        try {
          await eventApi.finish(code, event.id);
        } catch (cause) {
          // The event type asks the host to think twice; finishing anyway is their call.
          if (!(cause instanceof ApiRequestError && cause.code === 'FINISH_WARNING')) throw cause;
          if (!window.confirm(`${cause.message} Finish anyway?`)) return;
          await eventApi.finish(code, event.id, true);
        }
      }
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  }

  const toolbar = viewer.role === 'host' && !display && (
    <div className="host-toolbar">
      {event.status === 'active' && (
        <button className="button" disabled={busy} onClick={() => void lifecycle('finish')}>
          Finish event
        </button>
      )}
      <button className="button secondary" disabled={busy} onClick={() => void lifecycle('cancel')}>
        Cancel event
      </button>
    </div>
  );

  if (event.status === 'forming') {
    return (
      <div className="stack" aria-label={`Event: ${event.title}`}>
        <div className="eyebrow">
          {event.title} · {event.name}
          {viewer.role === 'host' ? ' · You are hosting' : ''}
        </div>
        <Forming
          code={code}
          event={event}
          participants={participants}
          isHost={viewer.role === 'host' && !display}
          onChanged={refresh}
          onError={onError}
        />
        {toolbar}
      </div>
    );
  }

  if (!plugin || event.view === null || event.view === undefined) {
    return <FallbackCard event={event} participants={participants} />;
  }
  const props = {
    event,
    view: event.view,
    viewer,
    participants,
    live,
    refresh,
    serverNow: () => serverClock.now(),
    dispatch,
    busy,
  };
  const Screen = display
    ? plugin.DisplayView
    : viewer.role === 'host'
      ? plugin.HostView
      : viewer.role === 'player'
        ? plugin.PlayerView
        : plugin.SpectatorView;
  return (
    <div className="stack" aria-label={`Event: ${event.title}`}>
      <div className="eyebrow">
        {event.title} · {event.name}
        {viewer.role === 'host' ? ' · You are hosting' : ''}
      </div>
      <Screen {...props} />
      {viewer.role === 'host' && !display && (
        <LatePlacement
          code={code}
          event={event}
          arrivals={lateArrivals}
          participants={participants}
          onChanged={onChanged}
          onError={onError}
        />
      )}
      {toolbar}
    </div>
  );
}
