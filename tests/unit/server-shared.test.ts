// Pure helpers from the Edge Functions' shared layer. Database-backed behaviour is covered
// by the integration tests against the local stack.
import { describe, expect, it } from 'vitest';
import { resolveEventActor } from '../../supabase/functions/_shared/auth.ts';
import { routeTemplate } from '../../supabase/functions/_shared/errors.ts';
import {
  deviceKey,
  rateBuckets,
  RATE_LIMITS,
} from '../../supabase/functions/_shared/rate-limit.ts';

describe('rejected-action route templates', () => {
  it('never keeps the join code or identifiers', () => {
    expect(
      routeTemplate(
        'post',
        '/functions/v1/game-nights/482731/participants/0f8fad5b-d9cb-469f-a165-70867728950e/away',
      ),
    ).toBe('POST /game-nights/:code/participants/:id/away');
    expect(routeTemplate('GET', '/game-nights/' + 'a'.repeat(64))).toBe('GET /game-nights/:code');
    expect(routeTemplate('POST', '/functions/v1/game-nights')).toBe('POST /game-nights');
  });
});

describe('rate-limit buckets', () => {
  const request = (headers: Record<string, string>) =>
    new Request('http://localhost/functions/v1/game-nights/123456/check-in', { headers });

  it('keys on the device id, falling back to the IP address', () => {
    expect(deviceKey(request({ 'x-device-id': 'abcdef0123456789' }))).toBe(
      'device:abcdef0123456789',
    );
    expect(
      deviceKey(request({ 'x-device-id': 'bad id!', 'x-forwarded-for': '10.0.0.9, 1.1.1.1' })),
    ).toBe('ip:10.0.0.9');
  });

  it('counts per device and per tournament, not per IP', () => {
    const buckets = rateBuckets(
      'checkIn',
      request({ 'x-device-id': 'abcdef0123456789', 'x-forwarded-for': '10.0.0.9' }),
      'night-1',
      RATE_LIMITS.checkIn,
    );
    expect(buckets.map(({ bucket }) => bucket)).toEqual([
      'checkIn:night-1:device:abcdef0123456789',
      'checkIn:night-1:tournament',
    ]);
    expect(buckets[0].rule).toEqual({ limit: 6, windowSeconds: 300 });
    expect(buckets[1].rule).toEqual({ limit: 150, windowSeconds: 900 });
  });
});

describe('event roles', () => {
  const event = (host: string | null, status = 'active') => ({ host_participant_id: host, status });

  it('makes the admin host of events not handed to a player', () => {
    expect(resolveEventActor({ isAdmin: true, participantId: null }, event(null), [])).toBe('host');
  });

  it('gives a delegated host the role and the admin only a player or viewer view', () => {
    expect(resolveEventActor({ isAdmin: false, participantId: 'p2' }, event('p2'), [])).toBe(
      'host',
    );
    expect(resolveEventActor({ isAdmin: true, participantId: 'p1' }, event('p2'), ['p1'])).toBe(
      'player',
    );
    expect(resolveEventActor({ isAdmin: true, participantId: null }, event('p2'), ['p1'])).toBe(
      'viewer',
    );
  });

  it('ends the host role with the event', () => {
    expect(
      resolveEventActor({ isAdmin: false, participantId: 'p2' }, event('p2', 'finished'), []),
    ).toBe('viewer');
    expect(
      resolveEventActor({ isAdmin: true, participantId: null }, event(null, 'cancelled'), []),
    ).toBe('viewer');
  });
});
