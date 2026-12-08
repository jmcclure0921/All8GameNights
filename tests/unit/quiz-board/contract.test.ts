// The platform's plugin contract suite, run against Quiz Board.
import { describeEventPluginContract } from '../../contract/event-plugin';
import type { EventPlugin } from '../../../supabase/functions/_shared/events/types.ts';
import { as, host, NOW, plugin, roster } from './builders';

describeEventPluginContract(plugin as unknown as EventPlugin, {
  invalidConfigs: [
    { placePoints: [1, 2, 3] },
    { placePoints: 'many' },
    { placePoints: [10_001, 0, 0] },
  ],
  roster: roster(),
  now: NOW,
  play: [
    { actor: as('r1'), action: { type: 'buzz', payload: null } },
    { actor: as('b1'), action: { type: 'buzz', payload: null } },
    { actor: host, action: { type: 'startRound', payload: null } },
    { actor: host, action: { type: 'adjust', payload: { teamId: 'red', delta: 300 } } },
    { actor: host, action: { type: 'mute', payload: { muted: true } } },
  ],
});
