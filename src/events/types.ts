// The client half of an event type: its screens. See
// specs/003-modular-tournament-system/contracts/event-plugin.md.
import type { ComponentType } from 'react';
import type { EventSummary, Participant } from '../features/tournament/types';

export interface EventViewer {
  role: 'host' | 'player' | 'viewer';
  participantId: string | null;
}

export interface EventViewProps<View = unknown> {
  event: EventSummary;
  /** The projection for this viewer. */
  view: View;
  viewer: EventViewer;
  participants: Participant[];
  /** The latest public broadcast value, which may be newer than `view`. */
  live: unknown | null;
  /** Fetches this viewer's projection now (for example on waking). */
  refresh(): Promise<void>;
  /** Server-aligned clock in milliseconds; use it for every countdown. */
  serverNow(): number;
  /** Sends an action; rejects with a message that can be shown as it is. */
  dispatch(type: string, payload?: unknown): Promise<void>;
  busy: boolean;
}

export interface LibraryEntry<Item> {
  id: string;
  item: Item;
  used: boolean;
  archived: boolean;
  usage: { gameNightId: string; usedAt: string }[];
}

export interface SetupViewProps<Setup, Item> {
  setup: Setup;
  save(next: Setup): Promise<void>;
  library: {
    items: LibraryEntry<Item>[];
    /** The type's name lists (such as equipment) by list key. */
    lists: Record<string, string[]>;
    add(item: Item): Promise<void>;
  };
  incomplete: string | null;
  /** Players currently checked in to the tournament. */
  checkedIn: number;
}

export interface ClientEventPlugin<
  View = unknown,
  Config = unknown,
  Setup = unknown,
  Item = unknown,
> {
  key: string;
  HostView: ComponentType<EventViewProps<View>>;
  PlayerView: ComponentType<EventViewProps<View>>;
  /** Shared screen: large, landscape, no controls. */
  DisplayView: ComponentType<EventViewProps<View>>;
  /** Phone-sized and read-only. */
  SpectatorView: ComponentType<EventViewProps<View>>;
  ConfigForm?: ComponentType<{ value: Config; onChange(next: Config): void }>;
  SetupView?: ComponentType<SetupViewProps<Setup, Item>>;
  LibraryItemForm?: ComponentType<{
    value: Item | null;
    existing: LibraryEntry<Item>[];
    /** The type's name lists (such as equipment) by list key. */
    lists: Record<string, string[]>;
    uploadFile(file: File): Promise<{ fileId: string }>;
    onSave(item: Item): Promise<void>;
  }>;
  LibraryView?: ComponentType<{
    items: LibraryEntry<Item>[];
    updateMany(changes: { id: string; item: Item }[]): Promise<void>;
  }>;
  /** Shown for the most recently finished event; receives `results.recap`. */
  ResultsView?: ComponentType<{
    event: EventSummary;
    recap: unknown;
    participants: Participant[];
    display: boolean;
  }>;
}
