// Challenges: every player is dealt a challenge, plays it against a clock when its
// equipment is free (alone, or as a side against opponents from another team), and records
// the result on their own phone; the host keeps every control. See specs/005-challenge-event/.
import type { EventPlugin } from '../types.ts';
import { earliestDeadline } from './clock.ts';
import {
  describeItem,
  EQUIPMENT,
  exportItem,
  fields,
  fieldValues,
  importColumns,
  listNames,
  MAX_EQUIPMENT_NAME,
  renameListName,
  validateItem,
} from './library.ts';
import { reduce } from './reduce.ts';
import { challengesResults, finishWarning } from './results.ts';
import {
  defaultConfig,
  initialSetup,
  setupIncomplete,
  validateConfig,
  validateSetup,
} from './setup.ts';
import { addPlayer, initState, removePlayer, returnPlayer } from './state.ts';
import type {
  ChallengeItem,
  ChallengesConfig,
  ChallengesSetup,
  ChallengesState,
  ChallengesView,
} from './types.ts';
import { challengesView, lastCallAttention } from './view.ts';

export const challenges: EventPlugin<
  ChallengesConfig,
  ChallengesSetup,
  ChallengesState,
  ChallengesView,
  ChallengeItem
> = {
  key: 'challenges',
  name: 'Challenges',
  description:
    'Everyone is dealt a challenge to play against the clock, alone or against another team.',
  kind: 'team',
  minPlayers: 2,
  maxPlayers: 200,
  minTeams: 2,
  maxTeams: 8,
  ties: 'self',
  hostCanPlay: true,
  needsPhones: false,
  defaultAllowLateJoin: true,
  defaultConfig: defaultConfig(),

  validateConfig,

  setup: {
    initial: () => initialSetup(),
    validate: validateSetup,
    incomplete: setupIncomplete,
  },

  library: {
    validateItem,
    importColumns,
    exportItem,
    fields,
    fieldValues,
    describeItem,
    lists: [{ key: EQUIPMENT, name: 'Equipment', maxLength: MAX_EQUIPMENT_NAME }],
    listNames,
    renameListName,
  },

  init: (roster, ctx) => initState(roster, ctx),
  addPlayer,
  removePlayer,
  returnPlayer,
  reduce,
  finishWarning,

  wakeAt(state) {
    const deadline = earliestDeadline(state);
    return deadline === null ? null : new Date(deadline);
  },

  attention: lastCallAttention,
  view: challengesView,
  usedItemIds: (state) => state.usedItemIds,
  results: (state, roster, ctx) => challengesResults(state, roster, ctx.config, ctx.setup),
};
