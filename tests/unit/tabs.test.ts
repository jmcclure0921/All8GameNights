import { describe, expect, it } from 'vitest';
import { defaultTab, tabsFor } from '../../src/features/tournament/tabs';

describe('tournament tabs', () => {
  it('gives the admin Players and Settings, and others only the shared tabs', () => {
    expect(tabsFor({ role: 'admin', status: 'active', hasLiveEvent: false })).toEqual([
      'events',
      'scores',
      'hall',
      'players',
      'settings',
    ]);
    expect(tabsFor({ role: 'player', status: 'active', hasLiveEvent: true })).toEqual([
      'event',
      'events',
      'scores',
      'hall',
    ]);
    expect(tabsFor({ role: 'spectator', status: 'setup', hasLiveEvent: false })).toEqual([
      'events',
      'scores',
      'hall',
    ]);
  });

  it('opens on the running event first, then by role and tournament status', () => {
    expect(defaultTab({ role: 'spectator', status: 'active', hasLiveEvent: true })).toBe('event');
    expect(defaultTab({ role: 'admin', status: 'setup', hasLiveEvent: false })).toBe('players');
    expect(defaultTab({ role: 'admin', status: 'active', hasLiveEvent: false })).toBe('events');
    expect(defaultTab({ role: 'player', status: 'active', hasLiveEvent: false })).toBe('events');
    expect(defaultTab({ role: 'spectator', status: 'active', hasLiveEvent: false })).toBe('scores');
    expect(defaultTab({ role: 'admin', status: 'completed', hasLiveEvent: false })).toBe('scores');
  });
});
