// A clock aligned to the server's, so countdowns on different devices agree to within a
// second whatever each device's own clock says (FR-029). Each snapshot carries `serverNow`;
// the offset is estimated from the request's round trip, preferring the fastest samples.

export interface ClockSample {
  /** The server's time as sent in the response (ISO 8601). */
  serverNow: string;
  /** Local time in milliseconds when the request was sent. */
  sentAt: number;
  /** Local time in milliseconds when the response arrived. */
  receivedAt: number;
}

/** Offset to add to local time to get server time, assuming a symmetric round trip. */
export function estimateOffset(sample: ClockSample): number {
  const server = Date.parse(sample.serverNow);
  if (Number.isNaN(server)) throw new Error('Invalid server time.');
  const midpoint = sample.sentAt + (sample.receivedAt - sample.sentAt) / 2;
  return server - midpoint;
}

export class ServerClock {
  private samples: Array<{ offset: number; roundTrip: number }> = [];

  constructor(
    private readonly localNow: () => number = () => Date.now(),
    private readonly maxSamples = 8,
  ) {}

  /** Adds a sample; samples with an impossible round trip are ignored. */
  update(sample: ClockSample): void {
    const roundTrip = sample.receivedAt - sample.sentAt;
    if (!(roundTrip >= 0)) return;
    let offset: number;
    try {
      offset = estimateOffset(sample);
    } catch {
      return;
    }
    this.samples.push({ offset, roundTrip });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  /** The current offset: the one measured with the shortest round trip, or 0 before any. */
  offset(): number {
    if (this.samples.length === 0) return 0;
    return this.samples.reduce((best, sample) =>
      sample.roundTrip < best.roundTrip ? sample : best,
    ).offset;
  }

  /** Server time now, in milliseconds. */
  now(): number {
    return this.localNow() + this.offset();
  }

  /** Milliseconds until a server deadline, never negative; null when there is none. */
  remainingMs(deadline: string | null | undefined): number | null {
    if (!deadline) return null;
    const at = Date.parse(deadline);
    if (Number.isNaN(at)) return null;
    return Math.max(0, at - this.now());
  }

  /** Whether a server time (such as an event's `wakeAt`) has passed. */
  hasPassed(at: string | null | undefined): boolean {
    const remaining = this.remainingMs(at);
    return remaining !== null && remaining === 0;
  }
}

/** The app-wide clock, fed by the API client from every response that carries serverNow. */
export const serverClock = new ServerClock();
