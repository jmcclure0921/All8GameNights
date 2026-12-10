import { apiRequest } from '../../lib/api-client';
import type { WifiDetails } from '../../lib/wifi-code';
import type { AllTimeEntry, EventRecord, GameNight, LeaderboardEntry } from './types';
import type { CreatedGameNightResponse, CreateTournamentRequest } from '../../lib/api-types';

export const gameNightApi = {
  create: (request: CreateTournamentRequest) =>
    apiRequest<CreatedGameNightResponse>('game-nights', { method: 'POST', body: request }),

  /** `anonymous` sends no admin or player token, as the shared display does. */
  snapshot: (spectatorCode: string, anonymous = false) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}`, {
      tournamentCode: spectatorCode,
      ...(anonymous ? { adminToken: null, playerToken: null } : {}),
    }),

  start: (spectatorCode: string, hostCapability: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}/start`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      adminToken: hostCapability,
      body: {},
    }),

  /**
   * Ends the tournament. Players level on the top score need `ties` (409 TIE_UNDECIDED
   * otherwise): joint winners, or a tie-breaker the admin hosts.
   */
  complete: (spectatorCode: string, hostCapability: string, ties?: 'joint' | 'tiebreak') =>
    apiRequest<{ gameNight: GameNight; tiebreakEventId?: string }>(
      `game-nights/${spectatorCode}/complete`,
      {
        method: 'POST',
        tournamentCode: spectatorCode,
        adminToken: hostCapability,
        body: ties ? { ties } : {},
      },
    ),

  /** Claims admin control on this device; nothing is stored unless the PIN is right. */
  claimAdmin: (spectatorCode: string, adminPin: string, adminTokenHash: string) =>
    apiRequest<{ admin: true }>(`game-nights/${spectatorCode}/admin/claim`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      body: { adminPin, adminTokenHash },
    }),

  changeAdminPin: (spectatorCode: string, adminPin: string) =>
    apiRequest<{ changed: true }>(`game-nights/${spectatorCode}/admin/pin`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      body: { adminPin },
    }),

  setAdminSitOut: (spectatorCode: string, sitOut: boolean) =>
    apiRequest<{ sitOut: boolean }>(`game-nights/${spectatorCode}/admin/sit-out`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      body: { sitOut },
    }),

  /** Reopens a completed tournament (completed → active); needs the admin PIN again. */
  reopen: (spectatorCode: string, adminPin: string) =>
    apiRequest<{ gameNight: GameNight }>(`game-nights/${spectatorCode}/reopen`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      body: { adminPin },
    }),

  /** Deletes the tournament and everything it owns; needs the admin PIN again. */
  remove: (spectatorCode: string, adminPin: string) =>
    apiRequest<{ deleted: true }>(`game-nights/${spectatorCode}/delete`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      body: { adminPin },
    }),

  /** Saves the Wi-Fi details shown on the display, or clears them with `null`. */
  setWifi: (spectatorCode: string, wifi: WifiDetails | null) =>
    apiRequest<{ wifi: WifiDetails | null }>(`game-nights/${spectatorCode}/wifi`, {
      method: 'POST',
      tournamentCode: spectatorCode,
      body: wifi ?? { ssid: null },
    }),

  /** Also says whether the organiser PIN is still the default (never the PIN itself). */
  leaderboard: () =>
    apiRequest<{
      entries: LeaderboardEntry[];
      allTime?: AllTimeEntry[];
      eventRecords?: EventRecord[];
      organiserPinIsDefault?: boolean;
    }>('leaderboard'),
};
