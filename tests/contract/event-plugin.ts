// A reusable test suite for the event plugin contract
// (specs/003-modular-tournament-system/contracts/event-plugin.md). Each event type runs it
// with a small fixture: a valid roster, some invalid options, and a short script of
// actions that brings the event to a point where it can finish.
import { describe, expect, it } from 'vitest';
import {
  type Actor,
  type EventAction,
  EventError,
  type EventPlugin,
  type Roster,
} from '../../supabase/functions/_shared/events/types.ts';

export interface ContractFixture {
  /** Options input; defaults to the type's defaultConfig. */
  config?: unknown;
  /** Options validateConfig must refuse. */
  invalidConfigs: unknown[];
  /** A roster within the type's limits (team events: with teams). */
  roster: Roster;
  /** Server time at init. */
  now: Date;
  /** Actions that bring the event to a state whose results can be taken. */
  play: { actor: Actor; action: EventAction; at?: Date }[];
}

const MAX_STATE_BYTES = 64 * 1024;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function roundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function expectSerializable(value: unknown) {
  expect(roundTrip(value)).toEqual(value);
}

function leaves(value: unknown, out: unknown[] = []): unknown[] {
  if (value === null || typeof value !== 'object') out.push(value);
  else for (const child of Object.values(value)) leaves(child, out);
  return out;
}

function expectEventError(run: () => unknown, codes: string[]) {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught, 'expected an EventError').toBeInstanceOf(EventError);
  expect(codes).toContain((caught as EventError).code);
}

export function describeEventPluginContract(plugin: EventPlugin, fixture: ContractFixture) {
  describe(`event plugin contract: ${plugin.key}`, () => {
    const config = plugin.validateConfig(fixture.config ?? plugin.defaultConfig);
    const setup = plugin.setup ? plugin.setup.initial(config) : null;
    const ctx = (now = fixture.now) => ({ config, setup, now, random: () => 0.42 });
    const roster = deepFreeze(roundTrip(fixture.roster));
    const host: Actor = { role: 'host', participantId: null };
    const viewer: Actor = { role: 'viewer', participantId: null };
    const players = roster.players.map((player): Actor => ({
      role: 'player',
      participantId: player.participantId,
    }));

    async function initial() {
      return deepFreeze(roundTrip(await plugin.init(roster, ctx())));
    }

    async function played() {
      let state = await initial();
      for (const step of fixture.play) {
        state = deepFreeze(
          roundTrip(await plugin.reduce(state, step.action, step.actor, roster, ctx(step.at))),
        );
      }
      return state;
    }

    it('declares its identity, kind, and limits', () => {
      expect(plugin.key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(plugin.name.trim()).not.toBe('');
      expect(plugin.description.trim()).not.toBe('');
      expect(['individual', 'team']).toContain(plugin.kind);
      expect(plugin.minPlayers).toBeGreaterThanOrEqual(1);
      expect(plugin.maxPlayers).toBeGreaterThanOrEqual(plugin.minPlayers);
      if (plugin.kind === 'team') {
        expect(plugin.minTeams).toBeGreaterThanOrEqual(1);
        expect(plugin.maxTeams).toBeGreaterThanOrEqual(plugin.minTeams);
      }
      expect(['event', 'tiebreaker', undefined]).toContain(plugin.role);
      expect(['self', 'tiebreaker', undefined]).toContain(plugin.ties);
      expect(typeof plugin.hostCanPlay).toBe('boolean');
      expect(typeof plugin.needsPhones).toBe('boolean');
      expect(typeof plugin.defaultAllowLateJoin).toBe('boolean');
    });

    it('accepts its default options and refuses invalid ones with an EventError', () => {
      const validated = plugin.validateConfig(plugin.defaultConfig);
      expectSerializable(validated);
      expect(plugin.validateConfig(validated)).toEqual(validated);
      for (const input of fixture.invalidConfigs) {
        expectEventError(() => plugin.validateConfig(input), ['VALIDATION_ERROR']);
      }
    });

    it('starts from a serialisable state of bounded size without changing the roster', async () => {
      const state = await initial();
      expectSerializable(state);
      expect(JSON.stringify(state).length).toBeLessThan(MAX_STATE_BYTES);
      if (plugin.setup) {
        const reason = plugin.setup.incomplete(setup);
        expect(reason === null || typeof reason === 'string').toBe(true);
      }
    });

    it('projects for every role, and broadcasts only what the viewer may see', async () => {
      for (const state of [await initial(), await played()]) {
        const viewerView = plugin.view(state, viewer, roster, ctx());
        expectSerializable(viewerView);
        expectSerializable(plugin.view(state, host, roster, ctx()));
        for (const actor of players) expectSerializable(plugin.view(state, actor, roster, ctx()));
        const outsider = plugin.view(
          state,
          { role: 'viewer', participantId: 'outsider' },
          roster,
          ctx(),
        );
        expect(outsider).toEqual(viewerView);
        if (plugin.broadcast) {
          const live = plugin.broadcast(state, roster);
          expectSerializable(live);
          const visible = leaves(viewerView);
          for (const leaf of leaves(live)) expect(visible).toContainEqual(leaf);
        }
      }
    });

    it('refuses unknown actions and actions from onlookers, without changing the state', async () => {
      const state = await initial();
      expectEventError(
        () => plugin.reduce(state, { type: 'no-such-action', payload: null }, host, roster, ctx()),
        ['INVALID_ACTION', 'ACTION_NOT_ALLOWED'],
      );
      for (const step of fixture.play.filter((entry) => entry.actor.role !== 'system')) {
        expectEventError(
          () => plugin.reduce(state, step.action, viewer, roster, ctx(step.at)),
          ['ACTION_NOT_ALLOWED', 'INVALID_ACTION'],
        );
      }
    });

    it('handles @wake idempotently and only once its time has passed', async () => {
      const state = await initial();
      const wake = plugin.wakeAt?.(state) ?? null;
      const system: Actor = { role: 'system' };
      const action = { type: '@wake', payload: null };
      if (!wake) return;
      const early = await plugin.reduce(
        state,
        action,
        system,
        roster,
        ctx(new Date(wake.getTime() - 1000)),
      );
      expect(roundTrip(early)).toEqual(state);
      const once = deepFreeze(
        roundTrip(await plugin.reduce(state, action, system, roster, ctx(wake))),
      );
      const twice = await plugin.reduce(
        once,
        action,
        system,
        roster,
        ctx(new Date(wake.getTime() + 1000)),
      );
      expect(roundTrip(twice)).toEqual(once);
    });

    it('lets players join late and leave without stopping the event', async () => {
      let state = await initial();
      const late = {
        participantId: 'late-joiner',
        displayName: 'Late',
        teamId: roster.teams[0]?.id ?? null,
        joinedLate: true,
        hasDevice: true,
        left: false,
      };
      const withLate = deepFreeze({ ...roster, players: [...roster.players, late] });
      state = deepFreeze(roundTrip(plugin.addPlayer(state, late, withLate, ctx())));
      expectSerializable(state);
      let current: Roster = withLate;
      for (const player of withLate.players) {
        current = deepFreeze({
          ...current,
          players: current.players.map((entry) =>
            entry.participantId === player.participantId ? { ...entry, left: true } : entry,
          ),
        });
        state = deepFreeze(
          roundTrip(plugin.removePlayer(state, player.participantId, current, ctx())),
        );
        expectSerializable(plugin.view(state, viewer, current, ctx()));
      }
    });

    it('produces complete, whole-number results once played', async () => {
      try {
        plugin.results(await initial(), roster, ctx());
      } catch (error) {
        expect(error).toBeInstanceOf(EventError);
      }
      const results = plugin.results(await played(), roster, ctx());
      expectSerializable(results);
      for (const player of roster.players) {
        const entry = results.players[player.participantId];
        expect(entry, `results for ${player.participantId}`).toBeDefined();
        expect(Number.isInteger(entry.points)).toBe(true);
        if (entry.possible !== null) {
          expect(Number.isInteger(entry.possible)).toBe(true);
          expect(entry.possible).toBeGreaterThanOrEqual(0);
        }
      }
      if (plugin.kind === 'team') {
        expect(Object.keys(results.teams ?? {}).sort()).toEqual(
          roster.teams.map((team) => team.id).sort(),
        );
      }
      if ((plugin.ties ?? 'self') === 'self') expect(results.unresolved ?? []).toEqual([]);
      if (plugin.usedItemIds) expect(Array.isArray(plugin.usedItemIds(await played()))).toBe(true);
    });
  });
}
