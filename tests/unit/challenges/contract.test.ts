// The platform's plugin contract suite, run against Challenges.
import { describeEventPluginContract } from '../../contract/event-plugin';
import type { EventPlugin } from '../../../supabase/functions/_shared/events/types.ts';
import { host, NOW, plugin, roster } from './builders';

describeEventPluginContract(plugin as unknown as EventPlugin, {
  invalidConfigs: [
    { passPoints: -5 },
    { teamBonus: 'lots' },
    { defaultTimeLimitSeconds: 3 },
    { defaultTimeLimitSeconds: 7200 },
  ],
  roster: roster(),
  now: NOW,
  play: [
    { actor: host, action: { type: 'openPlay', payload: null } },
    { actor: host, action: { type: 'lastCall', payload: { on: true } } },
  ],
});
