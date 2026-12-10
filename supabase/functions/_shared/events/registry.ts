// The server registry of event types. Adding an event type means adding its folder and one
// line here; nothing else may refer to a specific type. The practice event is a test
// fixture, registered only when ENABLE_TEST_EVENTS=1.
import type { EventPlugin } from './types.ts';
import { practice, practiceTeam } from './_practice/index.ts';
import { challenges } from './challenges/index.ts';
import { hostDecides } from './host-decides/index.ts';
import { quizBoard } from './quiz-board/index.ts';

const builtIn: EventPlugin[] = [
  quizBoard as EventPlugin,
  challenges as EventPlugin,
  hostDecides as EventPlugin,
];

function testEventsEnabled(): boolean {
  return Deno.env.get('ENABLE_TEST_EVENTS') === '1';
}

/** Every registered event type, in the order they are offered. */
export function eventPlugins(): EventPlugin[] {
  return testEventsEnabled() ? [...builtIn, practice, practiceTeam] : builtIn;
}

/** The registered event type with this key, or null when it is unknown or withdrawn. */
export function eventPlugin(key: string): EventPlugin | null {
  return eventPlugins().find((plugin) => plugin.key === key) ?? null;
}

/** Event types an admin may add to a tournament (tie-breakers are offered only for ties). */
export function addableEventPlugins(): EventPlugin[] {
  return eventPlugins().filter((plugin) => (plugin.role ?? 'event') === 'event');
}

/**
 * The tie-breaker that settles a tie for the tournament's win, hosted by the admin: the
 * built-in one. Tied events offer every tie-breaker (`tiebreakerPlugins`).
 */
export function tournamentTiebreakerPlugin(): EventPlugin {
  return hostDecides as EventPlugin;
}

/** Tie-breaker event types, offered when an event or the tournament ends in a tie. */
export function tiebreakerPlugins(): EventPlugin[] {
  return eventPlugins().filter((plugin) => plugin.role === 'tiebreaker');
}
