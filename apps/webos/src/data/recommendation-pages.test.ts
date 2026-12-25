import { buildBoard, type InstalledAddon } from '@bannertv/core';
import { parseManifest } from '@bannertv/protocol';
import { describe, expect, it } from 'vitest';
import { recommendationPages } from './recommendation-pages';

function addon(id: string, genres: string[], adult = false, required = false): InstalledAddon {
  return {
    transportUrl: `https://${id}.example/manifest.json`,
    official: false,
    fetchedAt: 0,
    manifest: parseManifest({
      id,
      name: id,
      version: '1.0.0',
      resources: ['catalog'],
      types: ['movie', 'series'],
      behaviorHints: { adult },
      catalogs: ['movie', 'series'].map((type) => ({
        id: 'popular',
        type,
        extra: [{ name: 'genre', options: genres, isRequired: required }],
      })),
    }),
  };
}

describe('recommendation catalog requests', () => {
  const board = buildBoard([addon('first', ['Sci-Fi', 'Drama']), addon('other', [])]);

  it('keeps two favourites and rotates supporting interests within the four-page budget', () => {
    const genres = ['Drama', 'Crime', 'Action', 'Thriller', 'Comedy', 'Mystery'];
    const single = buildBoard([addon('first', genres)]);
    const forTime = (time: number) =>
      recommendationPages(single, genres, [], undefined, true, time).map(({ type, genre }) => [
        type,
        genre,
      ]);
    expect(forTime(0)).toEqual([
      ['movie', 'Drama'],
      ['movie', 'Comedy'],
      ['series', 'Crime'],
      ['series', 'Action'],
    ]);
    expect(forTime(86399999)).toEqual(forTime(0));
    expect(forTime(86400000)).toEqual([
      ['movie', 'Drama'],
      ['movie', 'Mystery'],
      ['series', 'Crime'],
      ['series', 'Thriller'],
    ]);
  });

  it('draws a different matching genre from the backup provider when possible', () => {
    const genres = ['Drama', 'Crime', 'Comedy', 'Adventure'];
    const rows = buildBoard([addon('first', genres), addon('backup', genres)]);
    const pages = recommendationPages(rows, genres, []);
    expect(pages.map((p) => p.source.addon.manifest.id)).toEqual([
      'first',
      'backup',
      'first',
      'backup',
    ]);
    expect(new Set(pages.map((p) => p.genre)).size).toBe(4);
  });

  it('uses a matching provider label and can draw from a second installed provider', () => {
    const pages = recommendationPages(board, ['Science Fiction', 'Drama'], []);
    expect(pages.map(({ type, genre, source }) => [type, source.addon.manifest.id, genre])).toEqual(
      [
        ['movie', 'first', 'Sci-Fi'],
        ['movie', 'other', undefined],
        ['series', 'first', 'Sci-Fi'],
        ['series', 'other', undefined],
      ],
    );
  });

  it('uses separate matching genre pages for a single provider without repeating requests', () => {
    const single = buildBoard([addon('first', ['Sci-Fi', 'Drama'])]);
    expect(recommendationPages(single, ['Sci-Fi', 'Drama'], []).map(({ genre }) => genre)).toEqual([
      'Sci-Fi',
      'Drama',
      'Sci-Fi',
      'Drama',
    ]);
    expect(
      recommendationPages(single, ['Sci-Fi'], []).map(({ type, genre }) => [type, genre]),
    ).toEqual([
      ['movie', 'Sci-Fi'],
      ['series', 'Sci-Fi'],
    ]);
  });

  it('can recommend from a genre-required catalog without a regular Home row', () => {
    const source = addon('by-genre', ['Mystery'], false, true);
    expect(buildBoard([source])).toEqual([]);
    const pages = recommendationPages([], ['mystery'], [source]);
    expect(pages.map(({ type, genre }) => [type, genre])).toEqual([
      ['movie', 'Mystery'],
      ['series', 'Mystery'],
    ]);
    expect(recommendationPages([], ['Mystery'], [source], () => true)).toEqual([]);
    expect(recommendationPages([], ['Drama'], [source])).toEqual([]);
  });

  it('uses the visible rows only, preserving a genre-only row and omitting adult add-ons', () => {
    const visible = board.filter((row) => row.kind === 'genre' && row.name === 'Sci-Fi');
    visible.push(...buildBoard([addon('adult', ['Sci-Fi'], true)]));
    expect(recommendationPages(visible, ['Drama'], [])).toEqual([]);
    expect(
      recommendationPages(visible, ['Sci-Fi'], []).map(({ genre, type }) => [type, genre]),
    ).toEqual([['movie', 'Sci-Fi']]);
    expect(recommendationPages(board, [], [])).toEqual([]);
  });
});
