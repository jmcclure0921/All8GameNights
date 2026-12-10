// Keeps one tournament's snapshot current. The server sends live updates on a private
// channel that screens can only receive on: `{ scope: 'all' }` means refetch the snapshot,
// `{ scope: 'event', eventId, version, live?, public?, changed? }` means one event changed.
// A running event's message carries its public view: this device shows it at once (with
// its own private part laid over it, see live-view.ts) and reloads the event only when its
// own part changed (`changed` lists its audience), when it missed a message (it holds less
// than `since`, the version the previous message carried), or when the message has no
// public view. Messages keep to a pace (a change made too soon after the last message is
// carried by the next one); when this device's own action was held back it asks the
// server to send it (`flush`) a moment later. The snapshot is also
// refetched on (re)connecting, when the page becomes visible, and by a slow fallback poll,
// because a live message can be lost. When an event's wake time passes, this device asks
// the server to apply it (`tick`); the server decides by its own clock.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { CredentialRejectedError } from '../../lib/api-client';
import { getSupabaseConfig } from '../../lib/config';
import { serverClock } from '../../lib/server-clock';
import { sha256Hex } from '../../lib/sha256';
import { eventApi } from './event-api';
import { gameNightApi } from './game-night-api';
import { liveEventOf, runningTiebreaker } from './live-event';
import {
  audienceTag,
  fillFiles,
  rememberFiles,
  withPrivatePart,
  type PrivatePart,
  type PublicShown,
} from './live-view';
import type { EventAttention, EventSummary, GameNight } from './types';
import type { FileRef } from '../../lib/files';

const POLL_CONNECTED_MS = 60_000;
const POLL_DISCONNECTED_MS = 15_000;
const TICK_GRACE_MS = 300;
/** How long after a held-back action to ask for its live message (the server's pace). */
const FLUSH_AFTER_MS = 550;

export interface LiveValue {
  version: number;
  value: unknown;
}

interface EventMessage {
  scope: 'event';
  eventId: string;
  version: number;
  live?: unknown;
  /** A running event's public view, attention banner, and wake time. */
  public?: PublicShown;
  /** Audiences whose own view changed, by tag (`host`, or a participant id's first 8). */
  changed?: string[];
  /** The version the previous live message for this event carried. */
  since?: number;
}

/** What this device holds of an event, kept outside React state so messages see it at once. */
interface Held {
  version: number;
  status: EventSummary['status'];
  audience: string | null;
  privateView: PrivatePart | null;
}

/** A view as loaded or returned by an action, to merge into the event. */
export interface LoadedView {
  version: number;
  view: unknown;
  audience?: string | null;
  privateView?: unknown;
  wakeAt?: string | null;
  attention?: EventAttention | null;
  /** From an action: its live message was held back, so this device asks for it. */
  deferred?: boolean;
}

function isEventMessage(payload: unknown): payload is EventMessage {
  const message = payload as Partial<EventMessage> | null;
  return (
    message?.scope === 'event' &&
    typeof message.eventId === 'string' &&
    typeof message.version === 'number'
  );
}

/** `display` reads as an anonymous viewer: the shared screen sends no credentials. */
export function useTournament(spectatorCode: string, display = false) {
  const [gameNight, setGameNight] = useState<GameNight | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [lives, setLives] = useState<Record<string, LiveValue>>({});
  const connectedRef = useRef(false);
  const gameNightRef = useRef<GameNight | null>(null);
  gameNightRef.current = gameNight;
  const heldRef = useRef(new Map<string, Held>());
  const filesRef = useRef(new Map<string, FileRef>());
  const flushTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  /** Asks the server to send a held-back live message, again later if it says so. */
  const scheduleFlush = useCallback(
    (eventId: string, delay: number) => {
      if (flushTimers.current.has(eventId)) return;
      flushTimers.current.set(
        eventId,
        setTimeout(() => {
          flushTimers.current.delete(eventId);
          void eventApi
            .flush(spectatorCode, eventId)
            .then((result) => {
              if (result.retryInMs !== null) scheduleFlush(eventId, result.retryInMs + 50);
            })
            .catch(() => undefined);
        }, delay),
      );
    },
    [spectatorCode],
  );
  useEffect(() => {
    const timers = flushTimers.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const hold = useCallback(
    (
      event: Pick<EventSummary, 'id' | 'version' | 'status'> & {
        audience?: string | null;
        privateView?: unknown;
        view?: unknown;
      },
    ) => {
      heldRef.current.set(event.id, {
        version: event.version,
        status: event.status,
        audience: event.audience ?? null,
        privateView: (event.privateView as PrivatePart | null | undefined) ?? null,
      });
      rememberFiles([event.view, event.privateView], filesRef.current);
    },
    [],
  );

  const applySnapshot = useCallback(
    (next: GameNight) => {
      for (const event of next.events) hold(event);
      setGameNight(next);
      setError('');
      setLoading(false);
    },
    [hold],
  );

  /** Merges a view this device loaded (or got back from its own action) into the event. */
  const applyView = useCallback(
    (eventId: string, next: LoadedView & { teamSet?: EventSummary['teamSet'] }) => {
      if (next.deferred) scheduleFlush(eventId, FLUSH_AFTER_MS);
      const held = heldRef.current.get(eventId);
      if (held && next.version < held.version) return;
      if (held) {
        hold({
          id: eventId,
          version: next.version,
          status: held.status,
          audience: next.audience ?? null,
          privateView: next.privateView ?? null,
          view: next.view,
        });
      }
      setGameNight((current) => {
        if (!current) return current;
        return {
          ...current,
          events: current.events.map((event) =>
            event.id === eventId && next.version >= event.version
              ? {
                  ...event,
                  version: next.version,
                  ...(next.wakeAt !== undefined ? { wakeAt: next.wakeAt } : {}),
                  ...(next.attention !== undefined ? { attention: next.attention } : {}),
                  ...(next.teamSet !== undefined ? { teamSet: next.teamSet } : {}),
                  view: next.view,
                  audience: next.audience ?? null,
                  privateView: (next.privateView as PrivatePart | null | undefined) ?? null,
                }
              : event,
          ),
        };
      });
    },
    [hold, scheduleFlush],
  );

  const refresh = useCallback(async () => {
    try {
      applySnapshot((await loadSnapshot(spectatorCode, display)).gameNight);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the tournament.');
      setLoading(false);
      throw cause;
    }
  }, [spectatorCode, display, applySnapshot]);

  /**
   * Refetches one event's view for this caller and merges it into the snapshot; given the
   * view an action of this device returned, merges that instead of reloading.
   */
  const refreshEvent = useCallback(
    async (eventId: string, loaded?: LoadedView) => {
      if (loaded) {
        applyView(eventId, loaded);
        return;
      }
      const held = gameNightRef.current?.events.find((event) => event.id === eventId);
      if (!held) {
        await refresh();
        return;
      }
      const next = await eventApi.view(spectatorCode, eventId, display);
      if (next.status !== held.status) {
        await refresh();
        return;
      }
      applyView(eventId, next);
    },
    [spectatorCode, display, refresh, applyView],
  );

  useEffect(() => {
    let active = true;
    let snapshotTimer: ReturnType<typeof setTimeout> | undefined;
    const eventTimers = new Map<string, ReturnType<typeof setTimeout>>();
    let supabase: ReturnType<typeof createClient>;
    try {
      const config = getSupabaseConfig();
      supabase = createClient(config.url, config.publishableKey);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Live updates are not configured.');
      setLoading(false);
      return;
    }

    // A snapshot about to be fetched carries every event's latest view too, so it replaces
    // any event reload still waiting: a change that moves an event to another status sends
    // both kinds of message, and one fetch per screen is enough.
    const refetchSnapshot = () => {
      for (const timer of eventTimers.values()) clearTimeout(timer);
      eventTimers.clear();
      if (snapshotTimer) return;
      snapshotTimer = setTimeout(() => {
        snapshotTimer = undefined;
        void loadSnapshot(spectatorCode, display)
          .then((result) => active && applySnapshot(result.gameNight))
          .catch((cause: unknown) => {
            if (!active) return;
            setError(cause instanceof Error ? cause.message : 'Could not refresh the tournament.');
            setLoading(false);
          });
      }, 120);
    };

    const refetchEvent = (eventId: string) => {
      if (snapshotTimer || eventTimers.has(eventId)) return;
      eventTimers.set(
        eventId,
        setTimeout(() => {
          eventTimers.delete(eventId);
          if (active) void refreshEvent(eventId).catch(refetchSnapshot);
        }, 60),
      );
    };

    const onMessage = (payload: unknown) => {
      if (!isEventMessage(payload)) {
        refetchSnapshot();
        return;
      }
      if (payload.live !== undefined) {
        setLives((current) =>
          (current[payload.eventId]?.version ?? -1) >= payload.version
            ? current
            : { ...current, [payload.eventId]: { version: payload.version, value: payload.live } },
        );
      }
      if (!showPublic(payload)) refetchEvent(payload.eventId);
    };

    /**
     * Shows a running event's public view from the message. Returns false when this device
     * must reload instead; may also ask for a reload after showing what it could.
     */
    const showPublic = (payload: EventMessage): boolean => {
      const held = heldRef.current.get(payload.eventId);
      if (!payload.public || !held || held.status !== 'active') return false;
      if (payload.version <= held.version) return true;
      const publicView = fillFiles(payload.public.view, filesRef.current);
      if (publicView === undefined) return false;
      const missed = held.version < (payload.since ?? payload.version - 1);
      const mine =
        held.audience !== null && (payload.changed ?? []).includes(audienceTag(held.audience));
      heldRef.current.set(payload.eventId, { ...held, version: payload.version });
      const shown = payload.public;
      setGameNight((current) => {
        if (!current) return current;
        return {
          ...current,
          events: current.events.map((event) =>
            event.id === payload.eventId && payload.version > event.version
              ? {
                  ...event,
                  version: payload.version,
                  wakeAt: shown.wakeAt,
                  attention: shown.attention as EventAttention | null,
                  view: withPrivatePart(publicView, held.privateView),
                }
              : event,
          ),
        };
      });
      if (missed || mine) refetchEvent(payload.eventId);
      return true;
    };

    refetchSnapshot();

    let channel: RealtimeChannel | undefined;
    void Promise.resolve(sha256Hex(spectatorCode))
      .then((hashedCode) => {
        if (!active) return;
        channel = supabase
          .channel(`game-night:${hashedCode}`, { config: { private: true } })
          .on('broadcast', { event: 'state_changed' }, (message) => onMessage(message.payload))
          .subscribe((status) => {
            const connected = status === 'SUBSCRIBED';
            connectedRef.current = connected;
            setRealtimeConnected(connected);
            // Anything sent while disconnected was missed: start again from the snapshot.
            if (connected) refetchSnapshot();
          });
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Could not connect to live updates.');
        }
      });

    let lastPoll = Date.now();
    const poll = window.setInterval(() => {
      const interval = connectedRef.current ? POLL_CONNECTED_MS : POLL_DISCONNECTED_MS;
      if (Date.now() - lastPoll >= interval) {
        lastPoll = Date.now();
        refetchSnapshot();
      }
    }, 5_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refetchSnapshot();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // Back on the network: catch up at once rather than at the next poll.
    window.addEventListener('online', refetchSnapshot);

    return () => {
      active = false;
      if (snapshotTimer) clearTimeout(snapshotTimer);
      for (const timer of eventTimers.values()) clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', refetchSnapshot);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [spectatorCode, display, applySnapshot, refreshEvent]);

  // Ask the server to apply a passed wake time for the running event.
  // A forming event's wake time is its naming deadline.
  // While an event waits on a tie, its running tie-breaker is the one that may wake.
  const topLevel = liveEventOf(gameNight?.events);
  const liveEvent = runningTiebreaker(topLevel, gameNight?.events ?? []) ?? topLevel;
  const wakeEventId = liveEvent?.id ?? null;
  const wakeAt = liveEvent?.wakeAt ?? null;
  useEffect(() => {
    if (!wakeEventId || !wakeAt) return;
    const remaining = serverClock.remainingMs(wakeAt) ?? 0;
    const timer = setTimeout(() => {
      void eventApi
        .tick(spectatorCode, wakeEventId)
        .then((result) => {
          if (result.deferred) scheduleFlush(wakeEventId, FLUSH_AFTER_MS);
          // A running event's change arrives as a live message; anything else reloads.
          if (heldRef.current.get(wakeEventId)?.status !== 'active') {
            return refreshEvent(wakeEventId);
          }
        })
        .catch(() => undefined);
    }, remaining + TICK_GRACE_MS);
    return () => clearTimeout(timer);
  }, [spectatorCode, wakeEventId, wakeAt, refreshEvent, scheduleFlush]);

  /** The latest public broadcast for an event, while it is newer than the view held. */
  const liveFor = useCallback(
    (eventId: string): unknown | null => {
      const held = gameNight?.events.find((event) => event.id === eventId);
      const live = lives[eventId];
      return live && held && live.version > held.version ? live.value : null;
    },
    [gameNight, lives],
  );

  return {
    gameNight,
    error,
    loading,
    refresh,
    refreshEvent,
    liveFor,
    setError,
    realtimeConnected,
  };
}

/**
 * Loads the snapshot. If the server rejects a credential this device held, the client has
 * already discarded it; load once more as a viewer and surface the explanation.
 */
async function loadSnapshot(spectatorCode: string, anonymous: boolean) {
  try {
    return await gameNightApi.snapshot(spectatorCode, anonymous);
  } catch (cause) {
    if (cause instanceof CredentialRejectedError) {
      return gameNightApi.snapshot(spectatorCode);
    }
    throw cause;
  }
}
