import { describe, expect, it } from 'vitest';
import { parseMetaDetail } from './meta';
import { handoffMatches, readWatchHandoff, type WatchHandoff } from './watch-handoff';

const offer: WatchHandoff = {
  type: 'series',
  metaId: 'channel@studio',
  videoId: 'channel@studio:épisode-2',
  startAt: 240,
};
describe('TV playback handoff', () => {
  it('accepts addon IDs and whole seconds and strips all extra fields', () => {
    expect(readWatchHandoff({ ...offer, stream: 'https://example.org' })).toEqual(offer);
    for (const bad of [
      { type: 'channel' },
      { metaId: 'https://media.example' },
      { videoId: '//media.example/file' },
      { videoId: 'studio:https://media.example/file' },
      { videoId: 'episode\t2' },
      { videoId: 'x'.repeat(301) },
      { videoId: 'https:media.example' },
      { metaId: 'data:movie' },
      { startAt: -1 },
      { startAt: NaN },
    ]) {
      expect(readWatchHandoff({ ...offer, ...bad })).toBeUndefined();
    }
  });
  it('only confirms the exact title and an available video advertised by the TV addon', () => {
    const meta = parseMetaDetail(
      {
        id: offer.metaId,
        type: 'series',
        name: 'A series',
        videos: [{ id: offer.videoId, released: '2025-01-02T00:00:00Z' }],
      },
      'series',
    )!;
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(handoffMatches(offer, meta, now)).toBe(true);
    expect(handoffMatches(offer, meta, 0)).toBe(false);
    expect(handoffMatches({ ...offer, videoId: 'custom:77:2:1' }, meta, now)).toBe(false);
    expect(handoffMatches({ ...offer, metaId: 'different' }, meta, now)).toBe(false);
    const film = parseMetaDetail(
      { id: 'f', type: 'movie', name: 'Film', behaviorHints: { defaultVideoId: 'f-main' } },
      'movie',
    )!;
    expect(
      handoffMatches({ type: 'movie', metaId: 'f', videoId: 'f-main', startAt: 12 }, film, now),
    ).toBe(true);
    expect(
      handoffMatches({ type: 'movie', metaId: 'f', videoId: 'other', startAt: 12 }, film, now),
    ).toBe(false);
  });
});
