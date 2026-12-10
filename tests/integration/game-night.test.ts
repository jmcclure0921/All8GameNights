import { describe, expect, it } from 'vitest';
import { createActiveGame, invoke } from './helpers';
import { functionsConfigured } from './setup';

describe.skipIf(!functionsConfigured)('game-night functions', () => {
  it('rate limits repeated invalid join-code attempts by source IP', async () => {
    const { spectatorCode } = await createActiveGame();
    const invalidCode = String((Number(spectatorCode) + 1) % 1_000_000).padStart(6, '0');
    const sourceIp = `integration-join-${crypto.randomUUID()}`;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(
        (
          await invoke(`game-nights/${invalidCode}`, {
            headers: { 'x-forwarded-for': sourceIp },
          })
        ).status,
      ).toBe(404);
    }
    expect(
      (
        await invoke(`game-nights/${invalidCode}`, {
          headers: { 'x-forwarded-for': sourceIp },
        })
      ).status,
    ).toBe(429);
  });

  it('adds players during active play without a device', async () => {
    const { hostCapability, spectatorCode } = await createActiveGame();
    const added = await invoke<{ participant: { id: string; score: number; profileId: string } }>(
      `game-nights/${spectatorCode}/participants`,
      { method: 'POST', hostCapability, body: { displayName: 'Late Player' } },
    );
    expect(added.status).toBe(201);
    expect(added.body.participant.score).toBe(0);
    // Names are no longer unique per tournament (each new name is a new profile); the
    // same profile cannot join the same tournament twice.
    expect(
      (
        await invoke(`game-nights/${spectatorCode}/participants`, {
          method: 'POST',
          hostCapability,
          body: { profileId: added.body.participant.profileId },
        })
      ).status,
    ).toBe(409);
  });

  it('no longer offers the retired team, challenge, and timer endpoints', async () => {
    const { hostCapability, spectatorCode } = await createActiveGame();
    const snapshot = await invoke<{ gameNight: Record<string, unknown> }>(
      `game-nights/${spectatorCode}`,
      { hostCapability },
    );
    const participantId = (snapshot.body.gameNight.participants as { id: string }[])[0].id;
    for (const key of ['teams', 'challengeRounds', 'availableChallengeCount']) {
      expect(snapshot.body.gameNight).not.toHaveProperty(key);
    }
    const retired = [
      'teams',
      'teams/randomize',
      'teams/generate',
      `participants/${participantId}/team`,
      `participants/${participantId}/score`,
      'challenge-draws',
      `challenge-rounds/${participantId}/timer`,
    ];
    for (const path of retired) {
      const response = await invoke(`game-nights/${spectatorCode}/${path}`, {
        method: 'POST',
        hostCapability,
        body: {},
      });
      expect({ path, status: response.status }).toEqual({ path, status: 404 });
    }
  });
});
