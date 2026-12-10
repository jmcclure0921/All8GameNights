import { describe, expect, it } from 'vitest';
import { estimateOffset, ServerClock } from '../../src/lib/server-clock';

const iso = (ms: number) => new Date(ms).toISOString();

describe('server-aligned clock', () => {
  it('estimates the offset from the midpoint of the round trip', () => {
    // Local clock is 5 s behind; the server answered halfway through a 200 ms round trip.
    expect(
      estimateOffset({ serverNow: iso(10_100 + 5_000), sentAt: 10_000, receivedAt: 10_200 }),
    ).toBe(5_000);
  });

  it('reads local time plus the offset', () => {
    let local = 1_000_000;
    const clock = new ServerClock(() => local);
    expect(clock.now()).toBe(local);
    clock.update({ serverNow: iso(local - 3_000), sentAt: local, receivedAt: local });
    expect(clock.now()).toBe(local - 3_000);
    local += 500;
    expect(clock.now()).toBe(local - 3_000);
  });

  it('prefers the sample with the shortest round trip', () => {
    const local = 2_000_000;
    const clock = new ServerClock(() => local);
    clock.update({ serverNow: iso(local + 1_000), sentAt: local - 2_000, receivedAt: local });
    clock.update({ serverNow: iso(local + 400), sentAt: local - 20, receivedAt: local });
    expect(clock.offset()).toBe(410);
  });

  it('ignores impossible samples', () => {
    const clock = new ServerClock(() => 0);
    clock.update({ serverNow: iso(5_000), sentAt: 10, receivedAt: 5 });
    clock.update({ serverNow: 'not a date', sentAt: 0, receivedAt: 1 });
    expect(clock.offset()).toBe(0);
  });

  it('keeps countdowns on devices with different clocks in step', () => {
    const serverTime = 50_000_000;
    const deadline = iso(serverTime + 90_000);
    const fast = new ServerClock(() => serverTime + 7_000);
    const slow = new ServerClock(() => serverTime - 12_000);
    fast.update({
      serverNow: iso(serverTime),
      sentAt: serverTime + 7_000,
      receivedAt: serverTime + 7_000,
    });
    slow.update({
      serverNow: iso(serverTime),
      sentAt: serverTime - 12_000,
      receivedAt: serverTime - 12_000,
    });
    expect(fast.remainingMs(deadline)).toBe(90_000);
    expect(slow.remainingMs(deadline)).toBe(90_000);
  });

  it('never reports negative time remaining, and reports passed deadlines', () => {
    const clock = new ServerClock(() => 10_000);
    expect(clock.remainingMs(iso(9_000))).toBe(0);
    expect(clock.hasPassed(iso(9_000))).toBe(true);
    expect(clock.hasPassed(iso(11_000))).toBe(false);
    expect(clock.remainingMs(null)).toBeNull();
  });
});
