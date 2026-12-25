import type { MetaPreview } from '@bannertv/protocol';
import { describe, expect, it } from 'vitest';
import { discoveryRows } from './discovery-rows';
import type { ProgressEntry } from './playback/progress';
import {
  buildWatchTaste,
  canPersonalizeCatalog,
  recommendationScore,
  watchNext,
  enrichedTitle,
  titleSimilarity,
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
  it('includes older enriched titles beyond the first forty without giving repeats extra votes', () => {
    const entries = Array.from({ length: 148 }, (_, i) => watch('film' + i));
    const metadata = new Map([
      ['movie:film147', { directors: ['Alex West'], cast: ['Sam North'], genres: ['Mystery'] }],
    ]);
    const taste = buildWatchTaste(
      [...entries, entries[147]!],
      (id) => (id === 'film147' ? undefined : { genres: ['Drama'] }),
      { metadata },
    );
    expect(taste.people).toEqual(['Alex West', 'Sam North']);
    expect(taste.seen.size).toBe(148);
    expect(taste.weights.get('mystery')).toBeCloseTo(2 / (1 + 147 / 12));
  });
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

  it('surfaces smaller interests in a heavily skewed history, even across formats and label orders', () => {
    const other = ['Drama', 'Comedy', 'Mystery', 'History', 'Adventure', 'Sci-Fi'];
    const history = Array.from({ length: 22 }, (_, i) => watch('seen' + i));
    const profile = buildWatchTaste(history, (id) => {
      const i = Number(id.slice(4));
      return { genres: i < 16 ? ['Crime', 'Drama'] : [other[i - 16]!] };
    });
    const pools = (['movie', 'series'] as const).map((type) => ({
      type,
      items: Array.from({ length: 70 }, (_, i) =>
        title(
          String(i),
          i >= 28 ? [other[i % other.length]!] : i % 2 ? ['Drama', 'Crime'] : ['CRIME', 'Drama'],
          type,
        ),
      ),
    }));
    const result = rankRecommendations(profile, pools, 20);
    const crimes = (n: number) =>
      result
        .slice(0, n)
        .filter((item) => item.genres.some((genre) => genre.toLowerCase() === 'crime')).length;
    expect(result).toHaveLength(20);
    expect(result.slice(0, 2)).toEqual(pools[0]!.items.slice(0, 2));
    expect(crimes(6)).toBeLessThanOrEqual(4);
    expect(crimes(20)).toBeLessThanOrEqual(14);
    expect(new Set(result.slice(0, 6).map((item) => item.type)).size).toBe(2);
    expect(result.slice(0, 6).some((item) => !item.genres.includes('Drama'))).toBe(true);
    expect(rankRecommendations(profile, pools, 6)).toEqual(result.slice(0, 6));
    expect(new Set(result.map((item) => item.type + ':' + item.id)).size).toBe(20);
  });

  it('keeps sparse and single-genre pools useful without padding with weak or ineligible titles', () => {
    const profile = buildWatchTaste([watch('seen')], () => ({ genres: ['Drama'] }), {
      preferences: [{ key: 'movie:no', traits: {}, reaction: 'dislike' }],
    });
    const only = Array.from({ length: 8 }, (_, i) => title(String(i), ['Drama']));
    const extras = [
      only[0]!,
      title('seen', ['Drama']),
      title('no', ['Drama']),
      title('unrelated', ['Adventure']),
      { ...title('event', ['Drama']), sport: { live: true } },
    ];
    for (const count of [1, 3, 8]) {
      const items = only.slice(0, count);
      expect(
        rankRecommendations(profile, [{ type: 'movie', items: items.concat(extras) }], 20),
      ).toEqual(items);
    }
  });

  it('uses recurring plot themes even when every candidate is a drama', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => ({
      ...title(id, ['Drama']),
      description: id === 'd' ? 'A family reunion' : 'A detective investigates a murder',
    }));
    expect(rankRecommendations(taste, [{ type: 'movie', items }], 3)).toEqual([
      items[0],
      items[1],
      items[3],
    ]);
  });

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

  it('mixes the original saved cards using enriched tags but leaves explicit genre rankings alone', () => {
    const profile = buildWatchTaste(
      [watch('seen')],
      () => ({ genres: ['Crime', 'Drama', 'Comedy'] }),
      {
        metadata: new Map([['movie:b', { genres: ['drama', 'Crime'] }]]),
      },
    );
    const items = [
      title('a', ['Crime', 'Drama']),
      title('b', []),
      title('c', ['Drama', 'Crime']),
      title('d', ['Drama', 'Comedy']),
      title('seen', ['Drama']),
      title('unmatched', ['Western']),
    ];
    expect(rankBrowseTitles(items, profile, 'Drama')).toBe(items);
    const browse = rankBrowseTitles(items, profile);
    expect(browse.map((item) => item.id)).toEqual(['a', 'b', 'd', 'c', 'seen', 'unmatched']);
    expect(browse[1]).toBe(items[1]);
    expect(watchNext(items, profile, () => false).map((item) => item.id)).toEqual([
      'a',
      'b',
      'd',
      'c',
      'unmatched',
    ]);
    expect(items[1]!.genres).toEqual([]);
    expect(items[2]!.id).toBe('c');
  });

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

describe('personalised discovery', () => {
  const day = 86400000;
  const now = new Date(2026, 7, 10, 19).getTime();
  const seed = {
    ...title('watched', ['Drama']),
    description: 'A gritty spy story told as a slow burn.',
    cast: ['Alex Lane'],
    directors: ['Jordan Fox'],
    keywords: ['Resistance'],
  };
  const plain = title('other', ['Drama']);
  const play = {
    key: 'movie:watched',
    videoId: 'watched',
    seconds: 3430,
    duration: 3600,
    at: now - day,
  };

  it('recognises related plots across genres, tone, pacing, performers, directors and tags', () => {
    const taste = buildWatchTaste([watch('watched')], () => seed);
    for (const detail of [
      { description: 'A covert mission' },
      { description: 'A bleak future' },
      { description: 'A meditative portrait' },
      { cast: ['alex lane'] },
      { directors: ['Jordan Fox'] },
      { keywords: ['resistance'] },
    ]) {
      const candidate = { ...plain, ...detail };
      expect(recommendationScore(candidate, taste)).toBeGreaterThan(
        recommendationScore(plain, taste),
      );
      expect(titleSimilarity(seed, candidate)).toBeGreaterThan(0);
    }
    expect(
      recommendationScore({ ...title('unknown', []), description: 'Undercover in Berlin' }, taste),
    ).toBeGreaterThan(0);
  });
  it('honours ratings without progress and learns from repeated skips without hiding the catalogue', () => {
    const skip = title('skip', ['Drama']);
    const no = title('no', ['Drama']);
    const taste = buildWatchTaste([], () => undefined, {
      preferences: [
        { key: 'movie:watched', traits: seed, reaction: 'like' },
        { key: 'movie:no', traits: no, reaction: 'dislike' },
        { key: 'movie:skip', traits: skip, ignored: 3 },
      ],
    });
    const items = [no, skip, plain];
    expect(rankRecommendations(taste, [{ type: 'movie', items }], 10)).toEqual([plain, skip]);
    expect(rankBrowseTitles(items, taste)).toEqual([plain, skip, no]);
  });
  it('treats an early exit as weak evidence only after a grace period and respects resumes', () => {
    const partial = watch('watched', { position: 90, watched: false, updatedAt: now - day * 3 });
    const views = [{ ...play, seconds: 90, at: partial.updatedAt }];
    const weight = (entry: ProgressEntry, when = now) =>
      buildWatchTaste([entry], () => seed, { now: when, views }).weights.get('drama') ?? 0;
    expect(weight(partial, now - 2 * day)).toBe(0);
    expect(weight(partial)).toBeLessThan(0);
    expect(weight({ ...partial, position: 1500, updatedAt: now })).toBeGreaterThan(0);
    expect(buildWatchTaste([partial], () => seed, { now }).weights.size).toBe(0);
  });
  it('recognises rewatches, repeated episodes, and time of day without counting an old session', () => {
    const weight = (views: (typeof play)[]) =>
      buildWatchTaste([watch('watched')], () => seed, { now, views }).weights.get('drama')!;
    expect(weight([play])).toBeGreaterThan(weight([{ ...play, at: now - 12 * 3600000 }]));
    expect(weight([play, { ...play, at: now - 2 * day }])).toBeGreaterThan(weight([play]));
    expect(weight([{ ...play, at: now - 100 * day }])).toBe(weight([]));
    const episode = { ...play, key: 'series:watched', videoId: 'ep1' };
    const binge = buildWatchTaste([watch('watched', { type: 'series' })], () => seed, {
      now,
      views: [episode, { ...episode, at: episode.at + 3600000, videoId: 'ep2' }],
    });
    expect(binge.seriesAffinity).toBeGreaterThan(0);
    expect(recommendationScore({ ...plain, type: 'series' }, binge)).toBeGreaterThan(
      recommendationScore(plain, binge),
    );
  });
  it('only admits household genres if there is shared taste', () => {
    const taste = buildWatchTaste([watch('watched')], () => seed, {
      neighbours: [['Comedy'], ['Drama', 'Sci-Fi']],
    });
    expect(taste.genres).toEqual(['Drama', 'Sci-Fi']);
    expect(taste.weights.get('science fiction')).toBeLessThan(taste.weights.get('drama')!);
  });
  it('breaks up a run of equally relevant genres without introducing unrelated picks', () => {
    const taste = buildWatchTaste([watch('watched')], () => ({ genres: ['Crime', 'Comedy'] }));
    const items = ['a', 'b', 'c', 'd'].map((id) => title(id, ['Crime']));
    items.push(title('e', ['Comedy']));
    expect(
      rankRecommendations(taste, [{ type: 'movie', items }], 4).map((item) => item.id),
    ).toEqual(['a', 'b', 'e', 'c']);
  });
  it('makes distinct explanatory rows and avoids empty shelves on a small catalogue', () => {
    const taste = buildWatchTaste([watch('watched')], () => seed, { now });
    const ranked = Array.from({ length: 44 }, (_, i) => ({
      ...title('pick' + i, ['Drama']),
      description: i < 24 ? 'An undercover mission' : 'A dark political thriller',
      releaseInfo: '2026',
    }));
    const shelves = discoveryRows(ranked, taste, now);
    expect(shelves[0]?.items[0]).toBe(ranked[0]);
    expect(shelves[1]).toMatchObject({ kind: 'because', name: seed.name });
    expect(shelves.some((row) => row.kind === 'new')).toBe(true);
    const ids = shelves.reduce<string[]>(
      (list, row) => list.concat(row.items.map((m) => m.id)),
      [],
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(discoveryRows(ranked.slice(0, 10), taste, now)).toHaveLength(1);
  });
});

describe('Library with title details', () => {
  it('finds shared credits missing on both the played card and the saved title', () => {
    const metadata = new Map([
      ['movie:seen', { cast: ['Grace Lake'], directors: ['R. Grey'] }],
      ['movie:credit', { cast: ['Grace Lake'], genres: ['Thriller'] }],
      ['movie:director', { directors: ['R. Grey'] }],
    ]);
    const taste = buildWatchTaste(
      [watch('seen')],
      () => ({ name: 'Last week', genres: ['Mystery'] }),
      { metadata },
    );
    const saved = [
      title('other', []),
      title('credit', []),
      title('director', []),
      title('seen', []),
    ];
    expect(watchNext(saved, taste, () => false).map((m) => m.id)).toEqual([
      'director',
      'credit',
      'other',
    ]);
    expect(taste.people).toContain('Grace Lake');
    const synced = buildWatchTaste([watch('seen')], () => undefined, { metadata });
    expect(synced.people).toContain('Grace Lake');
    expect(recommendationScore(saved[1]!, synced)).toBeGreaterThan(0);
    expect(recommendationScore(title('credit', [], 'series'), taste)).toBe(0);
    expect(enrichedTitle(title('credit', ['Comedy']), 'movie:credit', metadata).genres).toEqual([
      'Comedy',
    ]);
    expect(saved[1]?.genres).toEqual([]);
  });
  it('keeps My List intact and hides played, disliked and externally watched items from Next', () => {
    const saved = ['seen', 'no', 'trakt', 'fresh', 'unknown'].map((id) => title(id, []));
    const taste = buildWatchTaste([watch('seen')], () => undefined, {
      preferences: [{ key: 'movie:no', reaction: 'dislike', traits: {} }],
    });
    expect(watchNext(saved, taste, (id) => id === 'trakt')).toEqual(saved.slice(3));
    expect(watchNext(saved, null, () => false)).toEqual(saved);
  });
});
