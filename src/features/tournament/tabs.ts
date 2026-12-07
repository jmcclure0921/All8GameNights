// Which tabs a screen shows, and which one it opens on, by role and what is happening.

export type TournamentTab = 'event' | 'events' | 'scores' | 'hall' | 'players' | 'settings';

export type ScreenRole = 'admin' | 'player' | 'spectator';

export const TAB_LABELS: Record<TournamentTab, string> = {
  event: 'Event',
  events: 'Events',
  scores: 'Scores',
  hall: 'Hall of Fame',
  players: 'Players',
  settings: 'Settings',
};

export interface TabContext {
  role: ScreenRole;
  status: 'setup' | 'active' | 'completed';
  /** Whether an event is running or forming teams right now. */
  hasLiveEvent: boolean;
}

export function tabsFor({ role, hasLiveEvent }: TabContext): TournamentTab[] {
  const tabs: TournamentTab[] = [];
  if (hasLiveEvent) tabs.push('event');
  tabs.push('events', 'scores', 'hall');
  if (role === 'admin') tabs.push('players', 'settings');
  return tabs;
}

/**
 * The tab a screen opens on. A running event comes first for everyone; otherwise the admin
 * starts on Players while setting up and on Events after, a player on Events, and a phone
 * that is only watching on the scoreboard. A finished tournament opens on the final scores.
 */
export function defaultTab({ role, status, hasLiveEvent }: TabContext): TournamentTab {
  if (hasLiveEvent) return 'event';
  if (status === 'completed') return 'scores';
  if (role === 'admin') return status === 'setup' ? 'players' : 'events';
  if (role === 'player') return 'events';
  return 'scores';
}
