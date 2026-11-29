import {
  type BoardRow,
  buildWatchTaste,
  type InstalledAddon,
  type CatalogFilter,
  rankRecommendations,
  type RecommendationPool,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useMemo, useSyncExternalStore } from 'react';
import { addonClient } from './addons';
import { playedVideos, progress } from './playback';
import { isKidsProfile } from './profiles';
import { type RecommendationPage, recommendationPages } from './recommendation-pages';
import { useQuery } from './use-query';

const EMPTY: readonly MetaPreview[] = [];
const noSubscription = () => () => undefined;
const zero = () => 0;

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
): readonly MetaPreview[] {
  const active = enabled && !isKidsProfile();
  const historyVersion = useSyncExternalStore(
    active ? progress.subscribe : noSubscription,
    active ? progress.version : zero,
  );
  const cardsVersion = useSyncExternalStore(
    active ? playedVideos.subscribe : noSubscription,
    active ? playedVideos.version : zero,
  );
  const taste = useMemo(
    () => (active ? buildWatchTaste(progress.recent(), playedVideos.get) : null),
    // The stores expose their changes as version numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, historyVersion, cardsVersion],
  );
  const pages = useMemo(
    () => (board && taste ? recommendationPages(board, taste.genres, addons, leaveOut) : []),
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
    return rankRecommendations(taste, pools, 24);
  }, [taste, first, second, third, fourth]);
}
