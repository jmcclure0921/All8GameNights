import { describe, expect, it } from 'vitest';
import {
  as,
  entry,
  fullSetup,
  host,
  itemId,
  library,
  onBoard,
  run,
  sample,
  view,
  viewer,
  NOW,
} from './builders';

const json = (value: unknown) => JSON.stringify(value);

async function mediaGame() {
  const entries = library();
  const clip = { $file: itemId() };
  const answerPicture = { $file: itemId() };
  // Every Rivers level 2 question carries a sound clip and an answer picture.
  for (const found of entries) {
    if (found.item.category === 'Rivers' && found.item.level === 2) {
      found.item = {
        ...found.item,
        media: { kind: 'audio', file: clip },
        answerImage: answerPicture,
      };
    }
  }
  entries.push(entry({ ...sample('Rivers', 2, 7) }));
  const setup = await fullSetup(entries, { rounds: 1 });
  setup.rounds[0].categories[0].squares[1] = {
    ...setup.rounds[0].categories[0].squares[1]!,
    media: { kind: 'audio', file: clip },
    answerImage: answerPicture,
  };
  return { setup, clip, answerPicture };
}

describe('Quiz Board media', () => {
  it('never names a file to anyone but the host before the question is shown', async () => {
    const { setup, clip, answerPicture } = await mediaGame();
    const { state } = await onBoard(setup);
    const previewed = run(state, setup, [[host, 'preview', { category: 0, level: 2 }]]);
    for (const actor of [viewer, as('r1')]) {
      expect(json(view(previewed, setup, actor))).not.toContain(clip.$file);
      expect(json(view(previewed, setup, actor))).not.toContain(answerPicture.$file);
    }
    expect(json(view(previewed, setup, host))).toContain(clip.$file);
    const shown = run(previewed, setup, [[host, 'show']]);
    expect(view(shown, setup, viewer).question!.media).toEqual({ kind: 'audio', file: clip });
    // The answer's picture only once the question closes.
    expect(json(view(shown, setup, as('b1')))).not.toContain(answerPicture.$file);
    const closed = run(shown, setup, [[host, 'nobody']]);
    expect(view(closed, setup, viewer).question!.answerImage).toEqual(answerPicture);
  });

  it('plays, pauses, and restarts on the server clock, independently of the buzzers', async () => {
    const { setup } = await mediaGame();
    const { state } = await onBoard(setup);
    const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
    let next = run(state, setup, [
      [host, 'preview', { category: 0, level: 2 }],
      [host, 'show'],
    ]);
    expect(next.question!.media).toEqual({ playing: false, startedAt: null, offset: 0 });
    next = run(next, setup, [
      [host, 'media', { op: 'play' }, at(1)],
      [host, 'openBuzzers', undefined, at(2)],
      [host, 'media', { op: 'pause' }, at(4.5)],
    ]);
    expect(next.question!.stage).toBe('open');
    expect(next.question!.media).toEqual({ playing: false, startedAt: null, offset: 3.5 });
    next = run(next, setup, [[host, 'media', { op: 'play' }, at(10)]]);
    expect(next.question!.media).toEqual({
      playing: true,
      startedAt: at(10).toISOString(),
      offset: 3.5,
    });
    next = run(next, setup, [[host, 'media', { op: 'restart' }, at(12)]]);
    expect(next.question!.media).toEqual({
      playing: true,
      startedAt: at(12).toISOString(),
      offset: 0,
    });
    expect(view(next, setup, viewer).question!.playback).toEqual(next.question!.media);
  });

  it('refuses playback for a question without sound or video', async () => {
    const { setup, state } = await onBoard();
    const shown = run(state, setup, [
      [host, 'preview', { category: 0, level: 1 }],
      [host, 'show'],
    ]);
    expect(() => run(shown, setup, [[host, 'media', { op: 'play' }]])).toThrow('no sound or video');
  });
});
