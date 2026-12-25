import {
  type BoardRow,
  type CatalogFilter,
  type CatalogSource,
  discoverSources,
  type InstalledAddon,
  recommendationGenreKey,
} from '@bannertv/core';
import { findExtra } from '@bannertv/protocol';

export interface RecommendationPage {
  source: CatalogSource;
  type: 'movie' | 'series';
  genre?: string;
}

interface CandidateCatalog {
  source: CatalogSource;
  genres: readonly string[];
  unfiltered: boolean;
}

// Keep one favourite per format. Stagger the other two pages across the
// next four interests, rotating daily without changing order on each render.
function genreOrder(genres: readonly string[], type: 'movie' | 'series', asOf: number) {
  const choices = genres.slice(2, 6);
  if (!choices.length) return genres;
  const film = type === 'movie';
  const offset =
    (Math.floor(asOf / 86400000) + (film ? Math.floor(choices.length / 2) : 0)) % choices.length;
  return [
    genres[film ? 0 : 1]!,
    ...choices.slice(offset),
    ...choices.slice(0, offset),
    genres[film ? 1 : 0]!,
    ...genres.slice(6, 8),
  ];
}

/** At most two pages of each type. Hidden Home catalogs and sports stay out of the pool. */
export function recommendationPages(
  board: readonly BoardRow[],
  genres: readonly string[],
  addons: readonly InstalledAddon[],
  leaveOut?: CatalogFilter,
  hasContentSeed = false,
  asOf = 0,
): RecommendationPage[] {
  if (genres.length === 0 && !hasContentSeed) return [];
  const catalogs: CandidateCatalog[] = board.map((row) => {
    const fixed = row.extra.find(([name]) => name === 'genre')?.[1];
    return {
      source: row,
      genres: fixed ? [fixed] : (findExtra(row.catalog, 'genre')?.options ?? []),
      unfiltered: row.kind === 'catalog',
    };
  });
  // An addon may serve films only when asked for a genre. It never had an unfiltered Home row.
  for (const source of discoverSources(addons)) {
    if (source.genreRequired && !leaveOut?.(source.addon, source.catalog)) {
      catalogs.push({ source, genres: source.genres, unfiltered: false });
    }
  }
  const pages: RecommendationPage[] = [];
  for (const type of ['movie', 'series'] as const) {
    const eligible = catalogs.filter(
      ({ source }) => source.catalog.type === type && !source.addon.manifest.behaviorHints.adult,
    );
    const options: RecommendationPage[] = [];
    for (const genre of genreOrder(genres, type, asOf)) {
      const key = recommendationGenreKey(genre);
      for (const { source, genres: labels } of eligible) {
        const label = labels.find((option) => recommendationGenreKey(option) === key);
        if (label) options.push({ source, type, genre: label });
      }
    }
    // A plain catalog can still contribute titles whose descriptions list a matching genre.
    for (const { source, unfiltered } of eligible) {
      if (unfiltered) options.push({ source, type });
    }
    const first = options[0];
    if (!first) continue;
    pages.push(first);
    // Give a second provider a chance to answer even when the first one is down.
    const differentProvider = (page: RecommendationPage) =>
      page.source.addon.transportUrl !== first.source.addon.transportUrl;
    const differentGenre = (page: RecommendationPage) =>
      page.genre !== undefined &&
      recommendationGenreKey(page.genre) !== recommendationGenreKey(first.genre ?? '');
    const second =
      options.find((page) => differentProvider(page) && differentGenre(page)) ??
      options.find(differentProvider) ??
      options.find(differentGenre) ??
      options.find((page) => page.source.catalog.id !== first.source.catalog.id);
    if (second) pages.push(second);
  }
  return pages;
}
