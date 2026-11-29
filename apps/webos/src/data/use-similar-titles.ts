import type { MetaPreview } from '@bannertv/protocol';
import { useMemo, useSyncExternalStore } from 'react';
import { addonClient, addonCollection } from './addons';
import { isKidsProfile } from './profiles';
import type { RecommendationPage } from './recommendation-pages';
import { similarTitlePages, similarTitles, type SimilarPool } from './similar-titles';
import { sportsState } from './sports';
import { useQuery } from './use-query';
import { useWatchTaste } from './watch-taste';

function useSimilarPage(page: RecommendationPage | undefined, enabled: boolean) {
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
  const state = useQuery(query, enabled);
  return { state, query };
}

export function useSimilarTitles(item: MetaPreview, enabled: boolean) {
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);
  const pages = useMemo(
    () =>
      collection.ready && sports.ready
        ? similarTitlePages(collection.addons, item, sports.homeLeaveOut)
        : [],
    [collection, sports.ready, sports.homeLeaveOut, item],
  );
  const kids = isKidsProfile();
  const taste = useWatchTaste(enabled && !kids && pages.length > 0);
  const first = useSimilarPage(pages[0], enabled);
  const second = useSimilarPage(pages[1], enabled);
  const third = useSimilarPage(pages[2], enabled);
  const items = useMemo(() => {
    const states = [first.state, second.state, third.state];
    const pools: SimilarPool[] = [];
    pages.forEach((page, i) => {
      const data = states[i]?.data;
      if (data) pools.push({ ...(page.genre ? { genre: page.genre } : {}), items: data });
    });
    const ranked = similarTitles(item, pools, taste, kids);
    if (ranked.length) return ranked;
    const pending = pages.some((_, i) => !states[i]?.data && states[i]?.status !== 'error');
    return pending ? null : ranked;
  }, [first.state, second.state, third.state, pages, item, taste, kids]);
  const requests = [first, second, third].slice(0, pages.length);
  const failed =
    items !== null && items.length === 0 && requests.some(({ state }) => state.status === 'error');
  const source = pages.length === 1 ? pages[0] : undefined;
  const browse = source?.genre
    ? { addon: source.source.addon, catalog: source.source.catalog, genre: source.genre }
    : undefined;
  const retry = () => {
    for (const { query, state } of requests) if (state.status === 'error') query?.retry();
  };
  return { available: pages.length > 0, items, browse, failed, retry };
}
