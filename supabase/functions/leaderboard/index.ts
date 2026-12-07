import { errorResponse, jsonResponse, optionsResponse } from '../_shared/http.ts';
import { serviceClient } from '../_shared/client.ts';
import { organiserPinIsDefault } from '../_shared/auth.ts';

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
    const { data: nights, error } = await client
      .from('game_nights')
      .select(
        'id, completed_at, participants!participants_game_night_id_fkey(id, game_night_id, display_name, score, created_at)',
      )
      .eq('status', 'completed')
      .order('completed_at', { ascending: false });
    if (error) throw error;
    const entries = (nights ?? []).map((night) => {
      const participants = night.participants ?? [];
      const highScore = Math.max(...participants.map((player) => player.score));
      return {
        gameNightId: night.id,
        date: night.completed_at,
        participants: participants.map((player) => ({
          id: player.id,
          gameNightId: player.game_night_id,
          displayName: player.display_name,
          score: player.score,
          createdAt: player.created_at,
        })),
        winners: participants
          .filter((player) => participants.length > 0 && player.score === highScore)
          .map((player) => ({ displayName: player.display_name, score: player.score })),
      };
    });
    // Lets screens that ask for the organiser PIN warn while it is still the default.
    return jsonResponse({ entries, organiserPinIsDefault: organiserPinIsDefault() }, 200, request);
  } catch (error) {
    return errorResponse(error, request);
  }
});
