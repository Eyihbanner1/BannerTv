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

/** At most two pages of each type. Hidden Home catalogs and sports stay out of the pool. */
export function recommendationPages(
  board: readonly BoardRow[],
  genres: readonly string[],
  addons: readonly InstalledAddon[],
  leaveOut?: CatalogFilter,
  hasContentSeed = false,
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
    for (const genre of genres.slice(0, 8)) {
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
    const second =
      options.find((page) => page.source.addon.transportUrl !== first.source.addon.transportUrl) ??
      options.find((page) => page.genre !== first.genre && page.genre !== undefined) ??
      options.find((page) => page.source.catalog.id !== first.source.catalog.id);
    if (second) pages.push(second);
  }
  return pages;
}
