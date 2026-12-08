import { describe, expect, it } from 'vitest';
import { adjustScore, createActiveGame, invoke } from './helpers';
import { functionsConfigured, integrationEnvironment } from './setup';

describe.skipIf(!functionsConfigured)('historical leaderboard functions', () => {
  it('persists completed scores and returns all tied winners', async () => {
    const { hostCapability, spectatorCode } = await createActiveGame();
    const snapshot = await invoke<{ gameNight: { participants: Array<{ id: string }> } }>(
      `game-nights/${spectatorCode}`,
    );
    for (const participant of snapshot.body.gameNight.participants) {
      await adjustScore(spectatorCode, hostCapability, {
        participantId: participant.id,
        delta: 500,
        reason: 'Tied finish',
      });
    }
    expect(
      (
        await invoke(`game-nights/${spectatorCode}/complete`, {
          method: 'POST',
          hostCapability,
          body: {},
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await adjustScore(spectatorCode, hostCapability, {
          participantId: snapshot.body.gameNight.participants[0].id,
          delta: 100,
          reason: 'After the end',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await invoke(`game-nights/${spectatorCode}/participants`, {
          method: 'POST',
          hostCapability,
          body: { displayName: 'Too Late' },
        })
      ).status,
    ).toBe(409);
    const completedSnapshot = await invoke<{
      gameNight: { participants: Array<{ score: number }> };
    }>(`game-nights/${spectatorCode}`);
    expect(completedSnapshot.body.gameNight.participants.map(({ score }) => score)).toEqual([
      500, 500,
    ]);
    const history = await invoke<{
      entries: Array<{ gameNightId: string; winners: Array<{ displayName: string }> }>;
    }>('leaderboard');
    const result = history.body.entries.find(
      ({ gameNightId }) => gameNightId === snapshot.body.gameNight.id,
    );
    expect(result?.winners.map(({ displayName }) => displayName).sort()).toEqual([
      'Test Player A',
      'Test Player B',
    ]);
  });

  it('says whether the organiser PIN is the default, without revealing it', async () => {
    const response = await invoke<Record<string, unknown>>('leaderboard');
    expect(typeof response.body.organiserPinIsDefault).toBe('boolean');
    // The test stack is served with its own ORGANISER_PIN, so the default is not in use.
    if (integrationEnvironment.organiserPin && integrationEnvironment.organiserPin !== '1234') {
      expect(response.body.organiserPinIsDefault).toBe(false);
    }
    expect(Object.keys(response.body).sort()).toEqual([
      'allTime',
      'entries',
      'eventRecords',
      'organiserPinIsDefault',
    ]);
  });
});
