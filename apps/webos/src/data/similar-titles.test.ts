import { type InstalledAddon, type WatchTaste } from '@bannertv/core';
import { type MetaPreview, parseManifest } from '@bannertv/protocol';
import { describe, expect, it } from 'vitest';
import { similarTitlePages, similarTitles } from './similar-titles';

function movie(id: string, genres: string[]): MetaPreview {
  return { id, type: 'movie', name: id, genres, posterShape: 'poster', trailers: [] };
}
function addon(id: string, genres: string[], adult = false, prefix?: string): InstalledAddon {
  return {
    transportUrl: `https://${id}.example/manifest.json`,
    fetchedAt: 0,
    official: false,
    manifest: parseManifest({
      id,
      name: id,
      version: '1.0.0',
      resources: ['catalog'],
      types: ['movie'],
      behaviorHints: { adult },
      idPrefixes: prefix ? [prefix] : undefined,
      catalogs: [{ id: 'catalog', type: 'movie', extra: [{ name: 'genre', options: genres }] }],
    }),
  };
}

const title = movie('tt-open', ['Science Fiction', 'Drama']);
const taste: WatchTaste = {
  genres: ['Comedy'],
  weights: new Map([['comedy', 100]]),
  seen: new Set(['movie:seen']),
};

describe('title-specific suggestions', () => {
  it('covers multiple genres and providers, preferring the title’s provider and retaining its labels', () => {
    const other = addon('other', ['Drama']);
    const own = addon('own', ['Sci-Fi', 'Drama'], false, 'tt');
    const fallback = addon('fallback', []);
    const adult = addon('adult', ['Drama'], true);
    const sport = addon('sport', ['Comedy']);
    const pages = similarTitlePages(
      [adult, sport, other, own, fallback],
      title,
      (source) => source === sport,
    );
    expect(pages.map((p) => [p.source.addon.manifest.id, p.genre])).toEqual([
      ['own', 'Sci-Fi'],
      ['other', 'Drama'],
      ['fallback', undefined],
    ]);
    expect(similarTitlePages([own], movie('bare', []))).toEqual([]);
  });

  it('ranks title overlap first, taste second and provider order third, and accepts only meaningful matches', () => {
    const sparse = movie('sparse', []);
    const two = movie('two', ['Sci-Fi', 'Drama']);
    const comedy = movie('comedy', ['Drama', 'Comedy']);
    const pools = [
      {
        genre: 'Drama',
        items: [
          title,
          movie('unrelated', ['Comedy']),
          movie('seen', ['Drama']),
          sparse,
          comedy,
          two,
        ],
      },
      { items: [movie('unknown', []), { ...two, type: 'series' }, two] },
    ];
    expect(similarTitles(title, pools, taste, false).map((m) => m.id)).toEqual([
      'two',
      'comedy',
      'sparse',
    ]);
    expect(similarTitles(title, pools, null, false).map((m) => m.id)).toEqual([
      'two',
      'seen',
      'sparse',
      'comedy',
    ]);
    expect(similarTitles(movie('new', ['Comedy']), pools, null, false).map((m) => m.id)).toEqual([
      'unrelated',
      'comedy',
    ]);
  });

  it('keeps non-family, adult-genre and unlabelled cards from unrelated catalogs out of kids profiles', () => {
    const family = movie('family', ['Family', 'Animation']);
    const candidates = [
      movie('blank', []),
      movie('unsafe', ['Family', 'Horror']),
      movie('cartoon', ['Animation']),
      movie('safe', ['Family', 'Animation']),
    ];
    expect(
      similarTitles(family, [{ genre: 'Animation', items: candidates }], taste, true).map(
        (m) => m.id,
      ),
    ).toEqual(['safe']);
    expect(
      similarTitles(family, [{ genre: 'Family', items: [candidates[0]!] }], null, true).map(
        (m) => m.id,
      ),
    ).toEqual(['blank']);
  });
});
