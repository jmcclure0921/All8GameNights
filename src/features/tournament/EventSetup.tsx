// The setup shell: hosts an event type's SetupView for the event's host before it starts,
// with the type's library (and when each item was used) and saving in as many sittings as
// needed. The event type checks every save against its library.
import { useCallback, useEffect, useState } from 'react';
import { clientEventPlugin } from '../../events/registry';
import { asEntry, type LibraryItemRecord } from '../library/library-api';
import { eventApi } from './event-api';
import type { EventSummary, Participant } from './types';

export function EventSetup({
  code,
  event,
  participants,
  onChanged,
  onError,
}: {
  code: string;
  event: EventSummary;
  participants: Participant[];
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const plugin = clientEventPlugin(event.typeKey);
  const [items, setItems] = useState<LibraryItemRecord[] | null>(null);
  const [lists, setLists] = useState<Record<string, string[]>>({});
  const [changes, setChanges] = useState<string[]>([]);
  const load = useCallback(async () => {
    try {
      const library = await eventApi.library(code, event.id);
      setLists(library.lists ?? {});
      setItems(library.items);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not load the library.');
    }
  }, [code, event.id, onError]);
  useEffect(() => {
    void load();
  }, [load]);

  const SetupView = plugin?.SetupView;
  if (!SetupView) {
    return <p className="muted">This event type’s setup screen is not available on this device.</p>;
  }
  if (items === null) return <p className="muted">Loading the library…</p>;
  return (
    <div className="stack" aria-label={`Setup for ${event.title}`}>
      {event.setupIncomplete && (
        <p className="muted" role="status">
          Not ready yet: {event.setupIncomplete}
        </p>
      )}
      {changes.length > 0 && (
        <ul aria-label="Changes from the library">
          {changes.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      )}
      <SetupView
        setup={event.setup}
        incomplete={event.setupIncomplete ?? null}
        checkedIn={participants.filter((person) => !person.removed && !person.away).length}
        save={async (next) => {
          const saved = await eventApi.saveSetup(code, event.id, next);
          setChanges(saved.changes);
          await onChanged();
        }}
        library={{
          items: items.map((record) => asEntry(record)),
          lists,
          add: async (item) => {
            await eventApi.addLibraryItem(code, event.id, item);
            await load();
          },
        }}
      />
    </div>
  );
}
