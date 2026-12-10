// The server half of an event type: its rules. See
// specs/003-modular-tournament-system/contracts/event-plugin.md. This file has no Deno or
// database dependencies, so plugins and their tests can run anywhere.

export type EventErrorCode =
  | 'ACTION_NOT_ALLOWED'
  | 'INVALID_ACTION'
  | 'EVENT_NOT_READY'
  | 'SETUP_INCOMPLETE'
  | 'ITEM_REFUSED'
  | 'VALIDATION_ERROR';

/** Thrown by a plugin to refuse something; the engine turns it into an API error. */
export class EventError extends Error {
  constructor(
    readonly code: EventErrorCode,
    message: string,
    /** For ITEM_REFUSED: the item is refused because the library already holds it. */
    readonly options: { present?: boolean } = {},
  ) {
    super(message);
    this.name = 'EventError';
  }
}

export interface RosterPlayer {
  participantId: string;
  displayName: string;
  teamId: string | null;
  joinedLate: boolean;
  hasDevice: boolean;
  left: boolean;
  /** Why a player who left did so: they went away, were removed, or became a host who may not play. */
  leftReason?: 'away' | 'removed' | 'host';
}

export interface Roster {
  players: RosterPlayer[];
  teams: { id: string; name: string }[];
}

export type Actor =
  | { role: 'host'; participantId: string | null }
  | { role: 'player'; participantId: string }
  | { role: 'viewer'; participantId: string | null }
  | { role: 'system' };

export interface EventAction {
  type: string;
  payload: unknown;
}

export interface EventContext<Config, Setup> {
  config: Config;
  setup: Setup;
  now: Date;
  random(): number;
}

export interface LibraryEntry<Item> {
  id: string;
  item: Item;
  used: boolean;
  archived: boolean;
  usage: { gameNightId: string; usedAt: string }[];
  /** When the item was added to the library (ISO time); absent outside the library. */
  addedAt?: string;
}

/**
 * Something the library area can sort and filter a type's items by, such as a quiz
 * question's category. The type gives each item's value with `library.fieldValues`.
 */
export interface LibraryField {
  key: string;
  /** What the library area calls it, e.g. "Difficulty". */
  label: string;
  /** Offer it as a filter (one value, or all); default true. */
  filter?: boolean;
  /** Offer it as a sort order; default true. */
  sort?: boolean;
  /**
   * Values to show first, in this order, in the filter and when sorting; other values
   * follow in natural order (so "2v2" comes after "1v1", and "10" after "9").
   */
  order?: string[];
}

/**
 * An item's value for a field: text, text that sorts by a number (a time limit shown as
 * "1:30" sorts by 90), several values (an item matches a filter by any of them), or none.
 */
export type LibraryFieldValue = string | { text: string; sort: number } | null;

export interface SetupContext<Item> {
  phase: 'save' | 'start';
  random(): number;
  library: {
    list(): Promise<LibraryEntry<Item>[]>;
    get(ids: string[]): Promise<LibraryEntry<Item>[]>;
    /** The type's name lists (see `library.lists`), by list key, sorted by name. */
    lists(): Promise<Record<string, string[]>>;
  };
}

/**
 * A list of plain names kept beside a library's items, such as equipment. Items refer to
 * names by spelling (see `listNames`); names are compared ignoring case and spacing.
 */
export interface LibraryList {
  key: string;
  /** What the library area calls the list, e.g. "Equipment". */
  name: string;
  /** Longest name allowed; default 40. */
  maxLength?: number;
}

export interface EventResults {
  players: Record<string, { points: number; possible: number | null }>;
  teams?: Record<string, number>;
  /** Optional text shown in place of a team's number, e.g. "3 of 5". */
  teamLabels?: Record<string, string>;
  usedItemIds?: string[];
  unresolved?: { place: number; ids: string[] }[];
  recap?: unknown;
  order?: string[][];
}

export interface TieBreak {
  ids: string[];
  order: string[][];
}

export interface Attention {
  message: string;
  participantIds: string[];
  teamIds?: string[];
  deadline?: Date;
}

export interface EventPlugin<
  Config = unknown,
  Setup = unknown,
  State = unknown,
  View = unknown,
  Item = unknown,
> {
  key: string;
  name: string;
  description: string;

  kind: 'individual' | 'team';
  minPlayers: number;
  maxPlayers: number;
  minTeams: number;
  maxTeams: number;
  role?: 'event' | 'tiebreaker';
  ties?: 'self' | 'tiebreaker';
  hostCanPlay: boolean;
  needsPhones: boolean;
  defaultAllowLateJoin: boolean;
  defaultConfig: Config;

  validateConfig(input: unknown): Config;

  setup?: {
    initial(config: Config): Setup;
    validate(input: unknown, ctx: SetupContext<Item>): Promise<{ setup: Setup; changes: string[] }>;
    incomplete(setup: Setup): string | null;
  };
  library?: {
    validateItem(
      input: unknown,
      ctx: {
        existing: LibraryEntry<Item>[];
        previous?: LibraryEntry<Item>;
        /** The current names of each of the type's lists, by list key. */
        lists?: Record<string, string[]>;
      },
    ): Item;
    importColumns?: string[];
    /**
     * The item as import columns (the inverse of a pasted line or CSV row), for "Download
     * CSV": importing the result into an empty library gives the same items back. Files
     * an item refers to are not carried. Needs `importColumns`.
     */
    exportItem?(item: Item): Record<string, string>;
    /** What the library area can sort and filter items by, besides use and date added. */
    fields?: LibraryField[];
    /** An item's value for each of `fields`, by field key. */
    fieldValues?(item: Item): Record<string, LibraryFieldValue | LibraryFieldValue[]>;
    describeItem(item: Item): string;
    /** Name lists kept beside the items. Each can be added to, renamed, merged and pruned. */
    lists?: LibraryList[];
    /**
     * The list names an item uses, by list key. A saved item's names join their lists, a
     * name in use by any item (archived ones too) cannot be removed, and the library area
     * shows how many items use each name.
     */
    listNames?(item: Item): Record<string, string[]>;
    /** The item with one list name replaced, for a rename or merge. */
    renameListName?(item: Item, list: string, from: string, to: string): Item;
  };

  init(roster: Roster, ctx: EventContext<Config, Setup>): State | Promise<State>;
  addPlayer(
    state: State,
    player: RosterPlayer,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;
  removePlayer(
    state: State,
    participantId: string,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;
  reduce(
    state: State,
    action: EventAction,
    actor: Actor,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State | Promise<State>;
  /** A player who left as away has come back. Without it a returning player stays out. */
  returnPlayer?(
    state: State,
    participantId: string,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
  ): State;
  /** A reason the host should think twice before finishing; the host can finish anyway. */
  finishWarning?(state: State, roster: Roster): string | null;
  /** The next time the event needs `@wake`; with several clocks, see `earliestWake` in helpers.ts. */
  wakeAt?(state: State): Date | null;
  attention?(state: State, roster: Roster): Attention | null;
  view(state: State, viewer: Actor, roster: Roster, ctx: EventContext<Config, Setup>): View;
  broadcast?(state: State, roster: Roster): unknown;
  /**
   * Library items this state has shown to anyone but the host. Read after every change of
   * a running event: ids that were not there before are recorded as used at once (and again
   * at finish and cancel). Only ever grows during an event.
   */
  usedItemIds?(state: State): string[];
  results(
    state: State,
    roster: Roster,
    ctx: EventContext<Config, Setup>,
    tieBreaks?: TieBreak[],
  ): EventResults;
}

/** What the snapshot lists about an event type for the admin's "add event" choice. */
export function describeEventType(plugin: EventPlugin) {
  return {
    key: plugin.key,
    name: plugin.name,
    description: plugin.description,
    kind: plugin.kind,
    minPlayers: plugin.minPlayers,
    maxPlayers: plugin.maxPlayers,
    minTeams: plugin.minTeams,
    maxTeams: plugin.maxTeams,
    hostCanPlay: plugin.hostCanPlay,
    needsPhones: plugin.needsPhones,
    defaultAllowLateJoin: plugin.defaultAllowLateJoin,
    defaultConfig: plugin.defaultConfig,
    hasSetup: Boolean(plugin.setup),
  };
}
