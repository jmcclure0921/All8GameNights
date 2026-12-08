// The built-in tie-breaker: the host puts the tied teams or players in order, or marks some
// or all of them level. Everyone else sees who is tied and then the outcome. It has no
// options, setup, library, or timers, and it takes its kind from the event it settles: the
// entrants are the roster's teams when there are any, otherwise its players.
import { EventError, type EventPlugin, type Roster } from '../types.ts';

export interface HostDecidesState {
  entrants: { id: string; name: string }[];
  /** First to last; entrants in the same inner array are level. Null until decided. */
  order: string[][] | null;
}

export interface HostDecidesView {
  entrants: { id: string; name: string }[];
  order: string[][] | null;
}

function entrantsOf(roster: Roster): { id: string; name: string }[] {
  if (roster.teams.length > 0)
    return roster.teams.map((team) => ({ id: team.id, name: team.name }));
  return roster.players.map((player) => ({
    id: player.participantId,
    name: player.displayName,
  }));
}

/** A complete ordering of exactly these entrants, each once, with no empty places. */
export function readOrder(input: unknown, ids: string[]): string[][] {
  const order = (input as { order?: unknown } | null)?.order;
  if (
    !Array.isArray(order) ||
    order.length < 1 ||
    !order.every(
      (place) =>
        Array.isArray(place) &&
        place.length > 0 &&
        place.every((id: unknown) => typeof id === 'string'),
    )
  ) {
    throw new EventError('INVALID_ACTION', 'Put every tied entrant in a place.');
  }
  const flat = (order as string[][]).flat();
  if (flat.length !== ids.length || new Set(flat).size !== flat.length) {
    throw new EventError('INVALID_ACTION', 'Put every tied entrant in exactly one place.');
  }
  if (!flat.every((id) => ids.includes(id))) {
    throw new EventError('INVALID_ACTION', 'Only the tied entrants can be placed.');
  }
  return (order as string[][]).map((place) => [...place]);
}

export const hostDecides: EventPlugin<null, null, HostDecidesState, HostDecidesView> = {
  key: 'host-decides',
  name: 'Host decides',
  description: 'The host puts the tied teams or players in order, or lets the tie stand.',
  kind: 'individual',
  minPlayers: 1,
  maxPlayers: 1000,
  minTeams: 0,
  maxTeams: 0,
  role: 'tiebreaker',
  hostCanPlay: true,
  needsPhones: false,
  defaultAllowLateJoin: false,
  defaultConfig: null,

  validateConfig() {
    return null;
  },

  init(roster) {
    return { entrants: entrantsOf(roster), order: null };
  },

  // The entrants are fixed when the tie-breaker starts; a player leaving changes nothing.
  addPlayer: (state) => state,
  removePlayer: (state) => state,

  reduce(state, action, actor) {
    if (action.type !== 'decide') throw new EventError('INVALID_ACTION', 'Unknown action.');
    if (actor.role !== 'host') {
      throw new EventError('ACTION_NOT_ALLOWED', 'Only the host decides the order.');
    }
    const order = readOrder(
      action.payload,
      state.entrants.map((entrant) => entrant.id),
    );
    return { ...state, order };
  },

  view(state) {
    return { entrants: state.entrants, order: state.order };
  },

  broadcast(state) {
    return { decided: state.order !== null };
  },

  results(state) {
    if (!state.order)
      throw new EventError('EVENT_NOT_READY', 'Put the tied entrants in order first.');
    return { players: {}, order: state.order };
  },
};
