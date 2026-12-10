// The tie screen: an event whose results ended in a tie waits here. For each tied group the
// host starts a tie-breaker or lets the tie stand; while nothing is settled they can go
// back to the event. A running tie-breaker is shown here with its own screens, and
// everyone else sees who is tied and how each tie was settled.
import { useState } from 'react';
import { ApiRequestError } from '../../lib/api-client';
import { EventHost } from './EventHost';
import { eventApi } from './event-api';
import { runningTiebreaker } from './live-event';
import type { EventSummary, Participant } from './types';
import type { LoadedView } from './useTournament';

const ORDINALS = ['first', 'second', 'third'];
function placeName(place: number) {
  return ORDINALS[place - 1] ?? `${place}th`;
}

interface TieBreakProps {
  code: string;
  event: EventSummary;
  events: EventSummary[];
  participants: Participant[];
  viewerParticipantId: string | null;
  display?: boolean;
  liveFor(eventId: string): unknown | null;
  refreshEvent(eventId: string, loaded?: LoadedView): Promise<void>;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}

export function TieBreak({
  code,
  event,
  events,
  participants,
  viewerParticipantId,
  display = false,
  liveFor,
  refreshEvent,
  onChanged,
  onError,
}: TieBreakProps) {
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const tie = event.tie;
  const names = new Map<string, string>([
    ...participants.map((participant): [string, string] => [
      participant.id,
      participant.displayName,
    ]),
    ...event.teams.map((team): [string, string] => [team.id, team.name]),
  ]);
  const nameList = (ids: string[]) => ids.map((id) => names.get(id) ?? 'Someone').join(', ');
  const hosting = event.viewerIsHost && !display;
  const child = runningTiebreaker(event, events);
  const anySettled = tie?.groups.some((group) => group.settled) ?? false;

  async function act(work: () => Promise<unknown>, failure: string) {
    setBusy(true);
    try {
      await work();
      await onChanged();
    } catch (cause) {
      onError(cause instanceof ApiRequestError ? cause.message : failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" aria-label={`Tie in ${event.title}`}>
      <section className="panel stack">
        <div>
          <div className="eyebrow">
            {event.title} · {event.name}
            {hosting ? ' · You are hosting' : ''}
          </div>
          <h2 className={display ? 'display-title' : undefined}>This event ended in a tie</h2>
        </div>
        <ul aria-label="Tied places" className={display ? 'display-lead' : undefined}>
          {(tie?.groups ?? []).map((group, index) => (
            <li key={index}>
              Level for {placeName(group.place)} place: {nameList(group.ids)}
              {group.settled && group.order && (
                <span>
                  {' '}
                  —{' '}
                  {group.order.length === 1
                    ? 'the tie stands'
                    : `settled: ${group.order.map((entry) => nameList(entry)).join(', then ')}`}
                </span>
              )}
              {hosting && !group.settled && !child && (
                <div className="actions">
                  {(tie?.available.length ?? 0) > 1 && (
                    <label>
                      Tie-breaker
                      <select
                        value={choices[index] ?? tie?.available[0]?.key}
                        onChange={(change) =>
                          setChoices((current) => ({ ...current, [index]: change.target.value }))
                        }
                      >
                        {tie?.available.map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    className="button"
                    disabled={busy || !tie?.available.length}
                    onClick={() =>
                      void act(
                        () =>
                          eventApi.breakTie(
                            code,
                            event.id,
                            index,
                            choices[index] ?? tie?.available[0]?.key ?? null,
                          ),
                        'Could not start the tie-breaker.',
                      )
                    }
                  >
                    Start tie-breaker
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => eventApi.breakTie(code, event.id, index, null),
                        'Could not let the tie stand.',
                      )
                    }
                  >
                    Let it stand
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {hosting && !anySettled && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void act(
                () => eventApi.backFromTie(code, event.id),
                'Could not go back to the event.',
              )
            }
          >
            Back to game
          </button>
        )}
      </section>
      {child && (
        <EventHost
          code={code}
          event={child}
          participants={participants}
          viewerParticipantId={viewerParticipantId}
          live={liveFor(child.id)}
          display={display}
          refresh={(loaded) => refreshEvent(child.id, loaded)}
          onChanged={onChanged}
          onError={onError}
        />
      )}
    </div>
  );
}
