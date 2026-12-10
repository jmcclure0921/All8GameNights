// The client registry of event types. Adding an event type means adding its folder and one
// line here; nothing else may refer to a specific type. The practice event is a test
// fixture: it is loaded only when the app is built with VITE_ENABLE_TEST_EVENTS=1, and is
// left out of other builds entirely.
import { challenges } from './challenges';
import { hostDecides } from './host-decides';
import { quizBoard } from './quiz-board';
import type { ClientEventPlugin } from './types';

const builtIn: ClientEventPlugin[] = [
  quizBoard as ClientEventPlugin,
  challenges as ClientEventPlugin,
  hostDecides as ClientEventPlugin,
];

const plugins = new Map<string, ClientEventPlugin>(builtIn.map((plugin) => [plugin.key, plugin]));

const testEvents: Promise<void> =
  import.meta.env.VITE_ENABLE_TEST_EVENTS === '1'
    ? import('../../tests/fixtures/events/practice/index.tsx').then((module) => {
        for (const plugin of module.testEventPlugins) plugins.set(plugin.key, plugin);
      })
    : Promise.resolve();

/** Resolves once every event type's screens are available. */
export function eventPluginsReady(): Promise<void> {
  return testEvents;
}

/** The screens for an event type, or null to show the fallback card. */
export function clientEventPlugin(key: string): ClientEventPlugin | null {
  return plugins.get(key) ?? null;
}
