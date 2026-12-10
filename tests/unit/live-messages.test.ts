// How a screen turns live messages into requests: a change that moves an event to another
// status sends both an event message and a snapshot message, and the screen should fetch
// the snapshot once rather than also reloading the event.
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers: ((message: { payload: unknown }) => void)[] = [];

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    const channel = {
      on: (_type: string, _filter: unknown, handler: (message: { payload: unknown }) => void) => {
        handlers.push(handler);
        return channel;
      },
      subscribe: (callback: (status: string) => void) => {
        callback('SUBSCRIBED');
        return channel;
      },
    };
    return { channel: () => channel, removeChannel: () => Promise.resolve() };
  },
}));

vi.mock('../../src/lib/config', () => ({
  getSupabaseConfig: () => ({ url: 'http://localhost', publishableKey: 'key' }),
}));

const snapshot = vi.fn();
const view = vi.fn();
vi.mock('../../src/features/tournament/game-night-api', () => ({
  gameNightApi: { snapshot: (...args: unknown[]) => snapshot(...args) },
}));
vi.mock('../../src/features/tournament/event-api', () => ({
  eventApi: {
    view: (...args: unknown[]) => view(...args),
    flush: () => Promise.resolve({ retryInMs: null }),
    tick: () => Promise.resolve({ deferred: false }),
  },
}));

const { useTournament } = await import('../../src/features/tournament/useTournament');

const event = {
  id: 'event-1',
  version: 3,
  status: 'active',
  parentEventId: null,
  role: 'event',
  wakeAt: null,
  view: null,
  audience: null,
  privateView: null,
};

function send(payload: unknown) {
  act(() => {
    for (const handler of handlers) handler({ payload });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('live messages', () => {
  beforeEach(() => {
    handlers.length = 0;
    snapshot.mockReset();
    view.mockReset();
    snapshot.mockResolvedValue({ gameNight: { events: [event] } });
    view.mockResolvedValue({ status: 'active', version: 4, view: null });
  });
  afterEach(() => vi.clearAllTimers());

  async function connected() {
    const hook = renderHook(() => useTournament('ABC123'));
    await waitFor(() => expect(handlers.length).toBe(1));
    await waitFor(() => expect(snapshot).toHaveBeenCalledTimes(1));
    await act(() => sleep(300));
    snapshot.mockClear();
    return hook;
  }

  it.each([
    [
      'the event message first',
      [{ scope: 'event', eventId: event.id, version: 4 }, { scope: 'all' }],
    ],
    [
      'the snapshot message first',
      [{ scope: 'all' }, { scope: 'event', eventId: event.id, version: 4 }],
    ],
  ])('fetches only the snapshot for both kinds of message, %s', async (_label, messages) => {
    const hook = await connected();
    for (const message of messages) send(message);
    await act(() => sleep(400));
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(view).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('reloads only the event for an event message alone', async () => {
    const hook = await connected();
    send({ scope: 'event', eventId: event.id, version: 4 });
    await act(() => sleep(400));
    expect(view).toHaveBeenCalledTimes(1);
    expect(snapshot).not.toHaveBeenCalled();
    hook.unmount();
  });
});
