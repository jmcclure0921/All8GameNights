// The Hall of Fame: every completed tournament with its winners, the all-time table, and
// the top performers per event type. Read from the hall_* views (migration 013).
import { errorResponse, jsonResponse, optionsResponse } from '../_shared/http.ts';
import { serviceClient } from '../_shared/client.ts';
import { organiserPinIsDefault } from '../_shared/auth.ts';
import { eventPlugin } from '../_shared/events/registry.ts';

/** How many top performers each event type lists. */
const RECORDS_PER_TYPE = 5;

type PlayerRow = {
  game_night_id: string;
  completed_at: string;
  participant_id: string;
  profile_id: string;
  display_name: string;
  score: number;
  winner: boolean;
};
type AllTimeRow = {
  profile_id: string;
  display_name: string;
  wins: number;
  tournaments_attended: number;
  points_earned: number;
  points_possible: number;
};
type RecordRow = {
  type_key: string;
  profile_id: string;
  display_name: string;
  events_played: number;
  points_earned: number;
  points_possible: number;
};

/** Earned as a share of possible; nothing possible ranks below any share. */
function share(earned: number, possible: number) {
  return possible > 0 ? earned / possible : -Infinity;
}

function byWinsThenShare(left: AllTimeRow, right: AllTimeRow) {
  return (
    right.wins - left.wins ||
    share(right.points_earned, right.points_possible) -
      share(left.points_earned, left.points_possible) ||
    right.points_earned - left.points_earned ||
    left.display_name.localeCompare(right.display_name)
  );
}

async function readAll<T>(
  client: ReturnType<typeof serviceClient>,
  view: string,
  order: string,
): Promise<T[]> {
  const rows: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await client
      .from(view)
      .select('*')
      .order(order)
      .range(from, from + page - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < page) return rows;
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return optionsResponse(request);
  try {
    if (request.method !== 'GET') {
      return jsonResponse(
        { error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET is supported.' } },
        405,
      );
    }
    const client = serviceClient();
    const [players, allTimeRows, recordRows] = await Promise.all([
      readAll<PlayerRow>(client, 'hall_tournament_players', 'participant_id'),
      readAll<AllTimeRow>(client, 'hall_all_time', 'profile_id'),
      readAll<RecordRow>(client, 'hall_event_records', 'profile_id'),
    ]);

    const nights = new Map<string, { date: string; players: PlayerRow[] }>();
    for (const row of players) {
      const night = nights.get(row.game_night_id) ?? { date: row.completed_at, players: [] };
      night.players.push(row);
      nights.set(row.game_night_id, night);
    }
    const entries = [...nights.entries()]
      .sort(([, left], [, right]) => right.date.localeCompare(left.date))
      .map(([gameNightId, night]) => {
        const ranked = [...night.players].sort(
          (left, right) =>
            right.score - left.score || left.display_name.localeCompare(right.display_name),
        );
        return {
          gameNightId,
          date: night.date,
          participants: ranked.map((row) => ({
            profileId: row.profile_id,
            displayName: row.display_name,
            score: row.score,
          })),
          winners: ranked
            .filter((row) => row.winner)
            .map((row) => ({
              profileId: row.profile_id,
              displayName: row.display_name,
              score: row.score,
            })),
        };
      });

    const allTime = [...allTimeRows].sort(byWinsThenShare).map((row) => ({
      profileId: row.profile_id,
      displayName: row.display_name,
      wins: row.wins,
      tournamentsAttended: row.tournaments_attended,
      pointsEarned: row.points_earned,
      pointsPossible: row.points_possible,
    }));

    const byType = new Map<string, RecordRow[]>();
    for (const row of recordRows) {
      byType.set(row.type_key, [...(byType.get(row.type_key) ?? []), row]);
    }
    const eventRecords = [...byType.entries()]
      .map(([typeKey, rows]) => ({
        typeKey,
        name: eventPlugin(typeKey)?.name ?? typeKey,
        top: rows
          .sort(
            (left, right) =>
              share(right.points_earned, right.points_possible) -
                share(left.points_earned, left.points_possible) ||
              right.points_earned - left.points_earned ||
              left.display_name.localeCompare(right.display_name),
          )
          .slice(0, RECORDS_PER_TYPE)
          .map((row) => ({
            profileId: row.profile_id,
            displayName: row.display_name,
            eventsPlayed: row.events_played,
            pointsEarned: row.points_earned,
            pointsPossible: row.points_possible,
          })),
      }))
      .sort((left, right) => left.name.localeCompare(right.name));

    // Lets screens that ask for the organiser PIN warn while it is still the default.
    return jsonResponse(
      { entries, allTime, eventRecords, organiserPinIsDefault: organiserPinIsDefault() },
      200,
      request,
    );
  } catch (error) {
    return errorResponse(error, request);
  }
});
