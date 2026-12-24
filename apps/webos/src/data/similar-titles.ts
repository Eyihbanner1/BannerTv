import {
  type CatalogFilter,
  discoverSources,
  type InstalledAddon,
  kidsTitleAllowed,
  recommendationGenreKey,
  enrichedTitle,
  titleSimilarity,
  recommendationScore,
  type WatchTaste,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import type { RecommendationPage } from './recommendation-pages';

/** Ask at most three pages, covering different genres and providers when available. */
export function similarTitlePages(
  addons: readonly InstalledAddon[],
  title: MetaPreview,
  leaveOut?: CatalogFilter,
): RecommendationPage[] {
  const type = title.type;
  if ((type !== 'movie' && type !== 'series') || title.sport) return [];
  const genres = Array.from(new Set(title.genres.map(recommendationGenreKey).filter(Boolean)));
  if (!genres.length) return [];
  const catalogs = discoverSources(addons).filter(
    ({ addon, catalog }) =>
      catalog.type === type && !addon.manifest.behaviorHints.adult && !leaveOut?.(addon, catalog),
  );
  const suppliesTitle = (source: (typeof catalogs)[number]) =>
    source.addon.manifest.idPrefixes?.some((prefix) => title.id.startsWith(prefix));
  const ordered = catalogs
    .filter(suppliesTitle)
    .concat(catalogs.filter((source) => !suppliesTitle(source)));
  const options: RecommendationPage[] = [];
  for (const key of genres) {
    for (const source of ordered) {
      const genre = source.genres.find((label) => recommendationGenreKey(label) === key);
      if (genre) options.push({ source, genre, type });
    }
  }
  for (const source of ordered) {
    if (!source.genreRequired && !options.some((page) => page.source === source))
      options.push({ source, type });
  }
  const selected: RecommendationPage[] = [];
  const first = options[0];
  if (first) {
    selected.push(first);
    const anotherProvider = (p: RecommendationPage) =>
      p.source.addon.transportUrl !== first.source.addon.transportUrl;
    const anotherGenre = (p: RecommendationPage) =>
      p.genre !== undefined &&
      recommendationGenreKey(p.genre) !== recommendationGenreKey(first.genre ?? '');
    const second =
      options.find((p) => anotherGenre(p) && anotherProvider(p)) ??
      options.find(anotherGenre) ??
      options.find(anotherProvider);
    if (second) selected.push(second);
    const third =
      options.find(
        (p) => !selected.some((s) => s.source.addon.transportUrl === p.source.addon.transportUrl),
      ) ??
      options.find(
        (p) =>
          p.genre &&
          !selected.some(
            (s) => recommendationGenreKey(s.genre ?? '') === recommendationGenreKey(p.genre!),
          ),
      );
    if (third) selected.push(third);
  }
  return selected;
}

export interface SimilarPool {
  genre?: string;
  items: readonly MetaPreview[];
}

interface Match {
  item: MetaPreview;
  overlap: number;
  taste: number;
  order: number;
}

/** Title relevance always outranks a profile preference. Ties preserve provider order. */
export function similarTitles(
  title: MetaPreview,
  pools: readonly SimilarPool[],
  taste: WatchTaste | null,
  kids: boolean,
): MetaPreview[] {
  const wanted = new Set(title.genres.map(recommendationGenreKey).filter(Boolean));
  const matches = new Map<string, Match>();
  for (const pool of pools) {
    for (const item of pool.items.slice(0, 100)) {
      if (
        item.type !== title.type ||
        item.id === title.id ||
        item.sport ||
        (kids &&
          !kidsTitleAllowed(
            item,
            ['family', 'kids'].includes(recommendationGenreKey(pool.genre ?? '')),
          ))
      )
        continue;
      const id = `${item.type}:${item.id}`;
      if (!kids && taste?.seen.has(id)) continue;
      const card = kids ? item : enrichedTitle(item, id, taste?.metadata);
      const genres = new Set(card.genres.map(recommendationGenreKey).filter(Boolean));
      // A genuinely filtered page is evidence when its cards omit genre metadata.
      if (!genres.size && pool.genre) genres.add(recommendationGenreKey(pool.genre));
      let overlap = 0;
      for (const genre of genres) if (wanted.has(genre)) overlap++;
      const content = kids ? 0 : titleSimilarity(title, card);
      if (!overlap && content < 1.1) continue;
      overlap += Math.min(2, content);
      const preference = !kids && taste ? recommendationScore(item, taste, pool.genre) : 0;
      if (preference < 0) continue;
      const previous = matches.get(id);
      if (
        !previous ||
        overlap > previous.overlap ||
        (overlap === previous.overlap && preference > previous.taste)
      ) {
        matches.set(id, {
          item,
          overlap,
          taste: preference,
          order: previous?.order ?? matches.size,
        });
      }
    }
  }
  return Array.from(matches.values())
    .sort((a, b) => b.overlap - a.overlap || b.taste - a.taste || a.order - b.order)
    .slice(0, 20)
    .map((match) => match.item);
}
