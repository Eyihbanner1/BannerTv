import {
  type BoardRow,
  type InstalledAddon,
  type CatalogFilter,
  rankRecommendations,
  type RecommendationPool,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useMemo } from 'react';
import { addonClient } from './addons';
import { type RecommendationPage, recommendationPages } from './recommendation-pages';
import { useQuery } from './use-query';
import { useWatchTaste } from './watch-taste';

const EMPTY: readonly MetaPreview[] = [];

function usePage(page: RecommendationPage | undefined): RecommendationPool | undefined {
  const query = useMemo(
    () =>
      page
        ? addonClient.catalog(
            page.source.addon,
            page.type,
            page.source.catalog.id,
            page.genre ? [['genre', page.genre]] : [],
            { keepEqual: true },
          )
        : null,
    [page],
  );
  const { data } = useQuery(query);
  return useMemo(
    () => (page && data ? { type: page.type, genre: page.genre, items: data } : undefined),
    [page, data],
  );
}

/** Build the row on this screen. Addons only receive ordinary catalog requests. */
export function useWatchRecommendations(
  board: readonly BoardRow[] | null,
  enabled: boolean,
  addons: readonly InstalledAddon[],
  leaveOut?: CatalogFilter,
  limit = 24,
): readonly MetaPreview[] {
  const taste = useWatchTaste(enabled);
  const pages = useMemo(
    () =>
      board && taste
        ? recommendationPages(
            board,
            taste.genres,
            addons,
            leaveOut,
            !!taste.seeds?.length,
            taste.asOf,
          )
        : [],
    [board, taste, addons, leaveOut],
  );
  const first = usePage(pages[0]);
  const second = usePage(pages[1]);
  const third = usePage(pages[2]);
  const fourth = usePage(pages[3]);
  return useMemo(() => {
    if (!taste || (!first && !second && !third && !fourth)) return EMPTY;
    const pools = [first, second, third, fourth].filter(
      (pool): pool is RecommendationPool => pool !== undefined,
    );
    return rankRecommendations(taste, pools, limit);
  }, [taste, first, second, third, fourth, limit]);
}
