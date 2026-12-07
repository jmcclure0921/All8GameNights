// Handing an event's host role over: the admin offers it to a checked-in player with a
// phone, withdraws the offer, or takes the role back; the player offered accepts or
// declines on their own device. Where the event type's host may not play, the person
// becoming host is warned and confirms before leaving the event as a player.
import { useState } from 'react';
import { ApiRequestError } from '../../lib/api-client';
import { eventApi } from '../tournament/event-api';
import type { EventSummary, GameNight } from '../tournament/types';

/** Runs `attempt`; if the server says the host cannot play, asks and tries once more. */
async function withStopPlayingConfirmation(attempt: (confirm: boolean) => Promise<unknown>) {
  try {
    await attempt(false);
    return true;
  } catch (cause) {
    if (!(cause instanceof ApiRequestError && cause.code === 'HOST_CANNOT_PLAY')) throw cause;
    if (!window.confirm(`${cause.message} Host anyway?`)) return false;
    await attempt(true);
    return true;
  }
}

function useRun(onChanged: () => Promise<void> | void, onError: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<unknown>, failure: string) {
    setBusy(true);
    try {
      await work();
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : failure);
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** Admin: offer the host role, withdraw an offer, or take the role back. */
export function HostOfferControls({
  code,
  gameNight,
  event,
  onChanged,
  onError,
}: {
  code: string;
  gameNight: GameNight;
  event: EventSummary;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const { busy, run } = useRun(onChanged, onError);
  const [choice, setChoice] = useState('');
  const [reclaimed, setReclaimed] = useState(false);
  const names = new Map(gameNight.participants.map((person) => [person.id, person.displayName]));
  const candidates = gameNight.participants.filter(
    (person) =>
      person.hasDevice &&
      !person.removed &&
      person.id !== gameNight.adminParticipantId &&
      person.id !== event.host.participantId,
  );
  const offeredTo = event.host.pendingOfferTo;
  const hostedBy = event.host.participantId;
  return (
    <div className="stack" aria-label={`Host of ${event.title}`}>
      {hostedBy ? (
        <div className="host-toolbar">
          <span>{names.get(hostedBy) ?? 'A player'} is hosting. You see what a player sees.</span>
          <button
            className="button secondary small"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Take the host role for “${event.title}” back now?`)) return;
              void run(async () => {
                const done = await withStopPlayingConfirmation((confirm) =>
                  eventApi.reclaimHost(code, event.id, confirm),
                );
                if (done) setReclaimed(true);
              }, 'Could not take the role back.');
            }}
          >
            Take hosting back
          </button>
        </div>
      ) : (
        reclaimed && (
          <p role="status">You host this event again. You can also offer it to another player.</p>
        )
      )}
      {offeredTo ? (
        <div className="host-toolbar">
          <span>Waiting for {names.get(offeredTo) ?? 'a player'} to accept hosting.</span>
          <button
            className="button secondary small"
            disabled={busy}
            onClick={() =>
              void run(() => eventApi.offerHost(code, event.id, null), 'Could not withdraw.')
            }
          >
            Withdraw offer
          </button>
        </div>
      ) : (
        candidates.length > 0 && (
          <form
            className="inline-form"
            aria-label={`Offer hosting of ${event.title}`}
            onSubmit={(submitted) => {
              submitted.preventDefault();
              if (!choice) return;
              void run(async () => {
                await eventApi.offerHost(code, event.id, choice);
                setChoice('');
                setReclaimed(false);
              }, 'Could not offer the role.');
            }}
          >
            <label>
              Offer hosting to
              <select value={choice} onChange={(change) => setChoice(change.target.value)}>
                <option value="">Choose a player</option>
                {candidates.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName}
                  </option>
                ))}
              </select>
            </label>
            <button className="button secondary small" type="submit" disabled={busy || !choice}>
              Offer
            </button>
          </form>
        )
      )}
    </div>
  );
}

/** A player's prompts to host events the admin offered them. */
export function HostOfferPrompt({
  code,
  gameNight,
  participantId,
  onChanged,
  onError,
}: {
  code: string;
  gameNight: GameNight;
  participantId: string;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const { busy, run } = useRun(onChanged, onError);
  const offers = gameNight.events.filter(
    (event) =>
      event.host.pendingOfferTo === participantId &&
      event.status !== 'finished' &&
      event.status !== 'cancelled',
  );
  if (offers.length === 0) return null;
  return (
    <>
      {offers.map((event) => (
        <section key={event.id} className="panel stack" aria-label={`Host ${event.title}?`}>
          <h2>Will you host {event.title}?</h2>
          <p className="muted">
            The admin asks you to run this event. You can set it up, start it, and finish it.
          </p>
          <div className="actions">
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    withStopPlayingConfirmation((confirm) =>
                      eventApi.respondHost(code, event.id, true, confirm),
                    ),
                  'Could not accept.',
                )
              }
            >
              Accept
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void run(() => eventApi.respondHost(code, event.id, false), 'Could not decline.')
              }
            >
              Decline
            </button>
          </div>
        </section>
      ))}
    </>
  );
}
