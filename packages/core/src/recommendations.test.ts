import type { MetaPreview } from '@bannertv/protocol';
import { describe, expect, it } from 'vitest';
import type { ProgressEntry } from './playback/progress';
import {
  buildWatchTaste,
  canPersonalizeCatalog,
  rankBrowseTitles,
  rankRecommendations,
  type RecommendationPool,
} from './recommendations';

function watch(metaId: string, update: Partial<ProgressEntry> = {}): ProgressEntry {
  return {
    type: 'movie',
    metaId,
    videoId: metaId,
    position: 3600,
    duration: 3600,
    updatedAt: 1,
    watched: true,
    ...update,
  };
}

function title(id: string, genres: string[], type = 'movie'): MetaPreview {
  return { id, type, name: id, genres, posterShape: 'poster', trailers: [] };
}

describe('buildWatchTaste', () => {
  it('uses distinct titles, favouring a finish over a partial play and a recent finish over an old one', () => {
    const entries = [
      watch('show', { type: 'series', videoId: 's2' }),
      watch('show', { type: 'series', videoId: 's1' }),
      watch('partial', { watched: false, position: 360 }),
      watch('older'),
    ];
    const cards: Record<string, string[]> = {
      s2: ['Sci-Fi', ' Science Fiction '],
      s1: ['Sci-Fi'],
      partial: ['Comedy'],
      older: ['Drama'],
    };
    const taste = buildWatchTaste(entries, (id) => ({ genres: cards[id] }));
    expect(taste.genres).toEqual(['Sci-Fi', 'Drama', 'Comedy']);
    expect(taste.weights.get('science fiction')).toBe(2);
  });

  it('ignores samples, absent cards, explicitly unwatched titles, sports and removed series', () => {
    const entries = [
      watch('preview', { watched: false, position: 10 }),
      watch('missing'),
      watch('unwatched', { watched: false, position: 0, unmarkedAt: 1 }),
      watch('event', { type: 'sport' }),
      watch('series', { type: 'series', videoId: 'ep2', continueRow: false }),
      watch('series', { type: 'series', videoId: 'ep1' }),
    ];
    const taste = buildWatchTaste(entries, (id) =>
      id === 'missing' ? undefined : { genres: ['Drama'] },
    );
    expect(taste.genres).toEqual([]);
    expect(taste.seen.has('movie:missing')).toBe(true);
    expect(taste.seen.has('movie:unwatched')).toBe(false);
    expect(taste.seen.has('series:series')).toBe(true);
  });

  it('uses an older episode card when the latest one is missing and admits substantial short-film viewing', () => {
    const entries = [
      watch('same', { type: 'series', videoId: 'new' }),
      watch('same', { type: 'series', videoId: 'old' }),
      watch('short', { position: 60, duration: 240, watched: false }),
    ];
    const taste = buildWatchTaste(entries, (id) => {
      if (id === 'new') return undefined;
      return { genres: [id === 'old' ? 'Drama' : 'Comedy'] };
    });
    expect(taste.genres).toEqual(['Drama', 'Comedy']);
  });
});

describe('rankRecommendations', () => {
  const taste = buildWatchTaste([watch('seen')], () => ({ genres: ['Drama', 'Sci-Fi'] }));

  it('compares genre labels across addons and falls back to a filtered catalogue only for missing labels', () => {
    const pools: RecommendationPool[] = [
      {
        type: 'movie',
        items: [
          title('one', ['drama']),
          title('both', [' science fiction ', 'DRAMA']),
          title('unknown', []),
        ],
      },
      {
        type: 'movie',
        genre: 'Sci Fi',
        items: [
          title('one', []),
          title('filtered', []),
          title('wrong', ['Romance']),
          title('bad type', ['Drama'], 'channel'),
          title('seen', ['Drama']),
        ],
      },
    ];
    expect(rankRecommendations(taste, pools, 20).map((entry) => entry.id)).toEqual([
      'both',
      'one',
      'filtered',
    ]);
  });

  it('preserves source order on ties, includes both formats and never fills with unrelated titles', () => {
    const pools: RecommendationPool[] = [
      { type: 'movie', items: ['1', '2', '3', '4'].map((id) => title(id, ['Drama'])) },
      {
        type: 'series',
        items: [title('1', ['Drama'], 'series'), title('other', ['Romance'], 'series')],
      },
    ];
    expect(rankRecommendations(taste, pools, 4).map((entry) => [entry.type, entry.id])).toEqual([
      ['movie', '1'],
      ['movie', '2'],
      ['series', '1'],
      ['movie', '3'],
    ]);
    expect(
      rankRecommendations(
        buildWatchTaste([], () => undefined),
        pools,
        20,
      ),
    ).toEqual([]);
    expect(rankRecommendations(taste, pools, 0)).toEqual([]);
  });
});

describe('ranking a browse page', () => {
  const taste = buildWatchTaste([watch('seen')], () => ({ genres: ['Mystery', 'Sci-Fi'] }));

  it('promotes unseen matches, keeps source order on ties, and retains sparse and seen titles', () => {
    const input = [
      title('sparse', []),
      title('seen', ['Mystery', 'Sci-Fi']),
      title('one', ['Mystery']),
      title('unrelated', ['Comedy']),
      title('another', ['SCI FI']),
      title('two', ['Science Fiction', 'Mystery']),
    ];
    expect(rankBrowseTitles(input, taste).map((item) => item.id)).toEqual([
      'two',
      'one',
      'another',
      'sparse',
      'seen',
      'unrelated',
    ]);
    expect(input[0]?.id).toBe('sparse');
  });

  it('uses the requested genre only for sparse previews and leaves an unfiltered row alone', () => {
    const input = [title('seen', []), title('wrong genre', ['Comedy']), title('sparse', [])];
    expect(rankBrowseTitles(input, taste, 'Mystery').map((item) => item.id)).toEqual([
      'sparse',
      'seen',
      'wrong genre',
    ]);
    expect(rankBrowseTitles(input, taste)).toBe(input);
  });

  it('keeps the original list when history or genre signals cannot improve its order', () => {
    const input = [title('sparse', []), title('other', ['Comedy'])];
    expect(rankBrowseTitles(input, taste)).toBe(input);
    expect(rankBrowseTitles(input, null)).toBe(input);
  });

  it('keeps the order of new releases, date and explicitly sorted lists on each provider', () => {
    for (const [id, name] of [
      ['year', 'New'],
      ['catalog', 'Recently added'],
      ['latestShows', 'Premieres'],
      ['released', 'Oldest first'],
      ['imdbRating', 'Featured'],
      ['a-z', 'Films'],
    ]) {
      expect(canPersonalizeCatalog({ id: id!, name: name!, type: 'movie' })).toBe(false);
    }
    expect(canPersonalizeCatalog({ id: 'top', name: 'Popular', type: 'series' })).toBe(true);
    expect(canPersonalizeCatalog({ id: 'nz', name: 'New Zealand', type: 'movie' })).toBe(true);
    expect(canPersonalizeCatalog({ id: 'picks', name: 'Picks', type: 'channel' })).toBe(false);
  });
});
