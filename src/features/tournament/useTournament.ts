// Keeps one tournament's snapshot current. The server sends live updates on a private
// channel that screens can only receive on: `{ scope: 'all' }` means refetch the snapshot,
// `{ scope: 'event', eventId, version, live? }` means one event changed, so apply its
// public `live` value at once and refetch just that event's view. The snapshot is also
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
import type { GameNight } from './types';

const POLL_CONNECTED_MS = 60_000;
const POLL_DISCONNECTED_MS = 15_000;
const TICK_GRACE_MS = 300;

export interface LiveValue {
  version: number;
  value: unknown;
}

interface EventMessage {
  scope: 'event';
  eventId: string;
  version: number;
  live?: unknown;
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

  const applySnapshot = useCallback((next: GameNight) => {
    setGameNight(next);
    setError('');
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    try {
      applySnapshot((await loadSnapshot(spectatorCode, display)).gameNight);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the tournament.');
      setLoading(false);
      throw cause;
    }
  }, [spectatorCode, display, applySnapshot]);

  /** Refetches one event's view for this caller and merges it into the snapshot. */
  const refreshEvent = useCallback(
    async (eventId: string) => {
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
      setGameNight((current) => {
        if (!current) return current;
        return {
          ...current,
          events: current.events.map((event) =>
            event.id === eventId && next.version >= event.version
              ? {
                  ...event,
                  version: next.version,
                  wakeAt: next.wakeAt,
                  attention: next.attention,
                  teamSet: next.teamSet,
                  view: next.view,
                }
              : event,
          ),
        };
      });
    },
    [spectatorCode, display, refresh],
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

    const refetchSnapshot = () => {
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
      if (eventTimers.has(eventId)) return;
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
      refetchEvent(payload.eventId);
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
        .then(() => refreshEvent(wakeEventId))
        .catch(() => undefined);
    }, remaining + TICK_GRACE_MS);
    return () => clearTimeout(timer);
  }, [spectatorCode, wakeEventId, wakeAt, refreshEvent]);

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
