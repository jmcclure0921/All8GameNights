import { describe, expect, it } from 'vitest';
import {
  audienceKey,
  audienceTag,
  fingerprint,
  privatePart,
  withPrivatePart as serverMerge,
} from '../../supabase/functions/_shared/events/live.ts';
import {
  audienceTag as clientTag,
  fillFiles,
  rememberFiles,
  withPrivatePart,
} from '../../src/features/tournament/live-view';
import type { FileRef } from '../../src/lib/files';

const publicView = { role: 'viewer', index: 2, answeredIds: ['a', 'b'], correct: null, hint: 'x' };

describe('live views', () => {
  it('splits an own view into the public view and a private part, and joins them again', () => {
    const own = { role: 'player', index: 2, answeredIds: ['a', 'b'], correct: null, mine: 'hi' };
    const part = privatePart(own, publicView);
    expect(part).toEqual({ set: { role: 'player', mine: 'hi' }, omit: ['hint'] });
    expect(withPrivatePart(publicView, part)).toEqual(own);
    expect(serverMerge(publicView, part)).toEqual(own);
    // A later public view keeps the private part on top.
    const later = { ...publicView, answeredIds: ['a', 'b', 'c'] };
    expect(withPrivatePart(later, part)).toEqual({ ...own, answeredIds: ['a', 'b', 'c'] });
  });

  it('sends a whole view when either side is not a plain object, and nothing when equal', () => {
    expect(privatePart([1, 2], publicView)).toEqual({ whole: [1, 2] });
    expect(privatePart(publicView, { ...publicView })).toEqual({ set: {}, omit: [] });
    expect(withPrivatePart(publicView, { whole: [1] })).toEqual([1]);
    expect(withPrivatePart(publicView, null)).toBe(publicView);
  });

  it('fingerprints by value, whatever the key order', () => {
    expect(fingerprint({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(
      fingerprint({ b: [1, { d: 3, c: 2 }], a: 1 }),
    );
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
    expect(fingerprint({ set: {}, omit: [] })).not.toBe(fingerprint({ set: { x: 1 }, omit: [] }));
  });

  it('names audiences and tags them alike on both sides', () => {
    expect(audienceKey({ role: 'host', participantId: 'p1' })).toBe('host');
    expect(audienceKey({ role: 'player', participantId: 'p1' })).toBe('p1');
    expect(audienceKey({ role: 'viewer', participantId: 'p1' })).toBeNull();
    const id = '0123abcd-0000-4000-8000-000000000000';
    expect(audienceTag(id)).toBe('0123abcd');
    expect(clientTag(id)).toBe(audienceTag(id));
    expect(clientTag('host')).toBe('host');
  });

  it('fills file markers from addresses already held, or asks for a reload', () => {
    const files = new Map<string, FileRef>();
    rememberFiles({ image: { fileId: 'f1', url: '/storage/one' }, other: [{ x: 1 }] }, files);
    expect(fillFiles({ image: { $file: 'f1' }, n: 1 }, files)).toEqual({
      image: { fileId: 'f1', url: '/storage/one' },
      n: 1,
    });
    expect(fillFiles({ list: [{ $file: 'f2' }] }, files)).toBeUndefined();
  });
});
