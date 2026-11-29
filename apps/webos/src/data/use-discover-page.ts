import {
  type CatalogPager,
  createCatalogPager,
  type DiscoverSource,
  KIDS_GENRE,
  kidsTitleAllowed,
  type PagerState,
  rankBrowseTitles,
  type WatchTaste,
} from '@bannertv/core';
import type { ExtraArg, MetaPreview } from '@bannertv/protocol';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { addonClient } from './addons';
import { isKidsProfile } from './profiles';

const IDLE: PagerState = { items: [], status: 'loading' };
const noSubscription = () => () => undefined;

/** Later pages cannot move higher-scoring titles over a poster already under the remote. */
function rankPages(
  items: readonly MetaPreview[],
  pageStarts: readonly number[],
  taste: WatchTaste | null | undefined,
  genre: string | undefined,
): readonly MetaPreview[] {
  if (!taste?.genres.length || !items.length) return items;
  const ordered: MetaPreview[] = [];
  for (let index = 0; index < pageStarts.length; index++) {
    const batch = items.slice(pageStarts[index], pageStarts[index + 1] ?? items.length);
    for (const item of rankBrowseTitles(batch, taste, genre)) ordered.push(item);
  }
  return ordered;
}

/** The selected catalogue and genre decide the request. Ranking only affects presentation. */
export function useDiscoverPage(
  source: DiscoverSource | undefined,
  genre: string | undefined,
  taste: WatchTaste | null | undefined,
  enabled: boolean,
): { pager: CatalogPager | null; state: PagerState; raw: PagerState } {
  const { pager, starts } = useMemo(() => {
    const starts: number[] = [];
    if (!source) return { pager: null, starts };
    const { addon, catalog } = source;
    const filter: ExtraArg[] = genre === undefined ? [] : [['genre', genre]];
    const pager = createCatalogPager({
      pageable: source.pageable,
      page: (skip) => {
        starts.push(skip);
        return addonClient.catalog(
          addon,
          catalog.type,
          catalog.id,
          skip > 0 ? filter.concat([['skip', String(skip)]]) : filter,
        );
      },
    });
    return { pager, starts };
  }, [source, genre]);
  const raw = useSyncExternalStore(
    pager ? pager.subscribe : noSubscription,
    pager ? pager.get : () => IDLE,
  );
  useEffect(() => {
    if (enabled && pager && !pager.get().items.length) pager.loadMore();
  }, [pager, enabled]);
  const kids = isKidsProfile();
  const items = useMemo(
    () =>
      kids
        ? raw.items.filter((item) => kidsTitleAllowed(item, genre === KIDS_GENRE))
        : rankPages(raw.items, starts, taste, genre),
    [kids, raw.items, genre, starts, taste],
  );
  const state = useMemo((): PagerState => {
    // Fetch the page in parallel with local history. Reveal its first order once.
    if (!kids && taste === undefined && raw.items.length) return IDLE;
    return items === raw.items ? raw : { ...raw, items };
  }, [kids, raw, items, taste]);
  return { pager, state, raw };
}
