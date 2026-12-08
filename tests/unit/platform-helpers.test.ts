import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  earliestWake,
  fileIdsIn,
  itemsUsingFile,
} from '../../supabase/functions/_shared/events/helpers.ts';
import { msToNextSecond, secondsLeft } from '../../src/lib/countdown';
import {
  canVibrate,
  resetSoundForTests,
  soundUnlocked,
  unlockSound,
  vibrate,
} from '../../src/lib/sound';

describe('earliestWake', () => {
  it('picks the earliest of several clocks and skips missing ones', () => {
    const at = earliestWake(
      null,
      '2026-12-08T20:00:05.000Z',
      undefined,
      new Date('2026-12-08T20:00:02.000Z'),
      'not a time',
    );
    expect(at?.toISOString()).toBe('2026-12-08T20:00:02.000Z');
  });

  it('is null when no clock is running', () => {
    expect(earliestWake()).toBeNull();
    expect(earliestWake(null, undefined)).toBeNull();
  });
});

describe('itemsUsingFile', () => {
  const entry = (id: string, item: unknown) => ({
    id,
    item,
    used: false,
    archived: id === 'c',
    usage: [],
  });
  const entries = [
    entry('a', { media: { kind: 'audio', file: { $file: 'f1' } } }),
    entry('b', { answerImage: { $file: 'f2' } }),
    entry('c', { media: { kind: 'image', file: { $file: 'f1' } } }),
  ];

  it('finds every item referring to the file, archived ones included', () => {
    expect(itemsUsingFile(entries, 'f1').map((found) => found.id)).toEqual(['a', 'c']);
    expect(itemsUsingFile(entries, 'f3')).toEqual([]);
  });

  it('leaves out the item being edited', () => {
    expect(itemsUsingFile(entries, 'f1', 'a').map((found) => found.id)).toEqual(['c']);
  });

  it('reads file markers anywhere in a value', () => {
    expect([...fileIdsIn(entries.map((found) => found.item))].sort()).toEqual(['f1', 'f2']);
  });
});

describe('countdown', () => {
  const deadline = '2026-12-08T20:00:10.000Z';
  const base = Date.parse(deadline);

  it('rounds the seconds left up and stops at zero', () => {
    expect(secondsLeft(deadline, base - 9_200)).toBe(10);
    expect(secondsLeft(deadline, base - 1)).toBe(1);
    expect(secondsLeft(deadline, base + 500)).toBe(0);
    expect(secondsLeft(null, base)).toBeNull();
  });

  it('wakes just after the shown number changes', () => {
    expect(msToNextSecond(deadline, base - 9_200)).toBe(215);
    expect(msToNextSecond(deadline, base - 3_000)).toBe(1015);
    expect(msToNextSecond(deadline, base + 10)).toBe(1000);
  });
});

describe('sound and vibration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSoundForTests();
  });

  it('vibrates only where the device can', () => {
    const calls: unknown[] = [];
    vi.stubGlobal('navigator', {
      ...navigator,
      vibrate: (pattern: unknown) => calls.push(pattern) > 0,
    });
    expect(canVibrate()).toBe(true);
    expect(vibrate([30, 40, 30])).toBe(true);
    expect(calls).toEqual([[30, 40, 30]]);
    vi.stubGlobal('navigator', { userAgent: 'no vibration' });
    expect(canVibrate()).toBe(false);
    expect(vibrate(50)).toBe(false);
  });

  it('unlocks one shared audio context from a gesture', () => {
    const started: number[] = [];
    class FakeContext {
      state = 'suspended';
      destination = {};
      createBuffer() {
        return {};
      }
      createBufferSource() {
        return { connect() {}, start: (at: number) => started.push(at) };
      }
      resume() {
        this.state = 'running';
        return Promise.resolve();
      }
    }
    vi.stubGlobal('AudioContext', FakeContext);
    expect(soundUnlocked()).toBe(false);
    expect(unlockSound()).toBe(true);
    expect(unlockSound()).toBe(true);
    expect(started).toEqual([0, 0]);
    expect(soundUnlocked()).toBe(true);
  });

  it('reports no sound where the browser has no audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(unlockSound()).toBe(false);
    expect(soundUnlocked()).toBe(false);
  });
});
