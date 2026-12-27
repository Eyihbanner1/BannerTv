import type { MetaPreview } from '@bannertv/protocol';
import { rankSearchPage, type CatalogSource } from '@bannertv/core';
import { useMemo } from 'react';
import { titleKey, useAvailability } from './search-availability';
import { plannedQuery, remoteTitles, useQueryStates, type SmartSearch } from './search-results';
import { platforms, type Platform } from './releases';

export function useSearchOffers({
  smart,
  kind,
  services,
  country,
  active,
  sources,
}: {
  smart: SmartSearch;
  kind: string;
  services: Platform[];
  country: string;
  active: boolean;
  sources: readonly CatalogSource[];
}) {
  const planned = useMemo(
    () =>
      smart.planned
        .filter((row) => !row.source.addon.manifest.behaviorHints.adult)
        .map(plannedQuery),
    [smart.planned],
  );
  const remote = useMemo(
    () => smart.named.concat(smart.remote).map((row) => row.query),
    [smart.named, smart.remote],
  );
  const plannedStates = useQueryStates(planned);
  const remoteStates = useQueryStates(remote);
  const { results, understanding } = smart;
  const titles = useMemo(() => {
    const pool = results.reduce<MetaPreview[]>(
      (items, group, index) =>
        !group || sources[index]?.addon.manifest.behaviorHints.adult ? items : items.concat(group),
      [],
    );
    for (const state of plannedStates) if (state.data) pool.push(...state.data);
    for (const state of remoteStates) if (state.data) pool.push(...remoteTitles(state.data));
    const seen = new Set<string>();
    return rankSearchPage(
      understanding,
      pool.filter((item) => {
        if (
          item.sport ||
          (kind !== 'all' && item.type !== kind) ||
          !/^(movie|series)\.tt\d{1,10}$/.test(titleKey(item)) ||
          seen.has(titleKey(item))
        )
          return false;
        seen.add(titleKey(item));
        return true;
      }),
      {},
    );
  }, [results, sources, understanding, kind, plannedStates, remoteStates]);
  const { offers, error, checking, more, loadMore, retry } = useAvailability(
    titles,
    country,
    active,
  );
  const matched = useMemo(
    () => titles.filter((item) => offers[titleKey(item)]?.some((k) => services.includes(k))),
    [titles, services, offers],
  );
  const badge = (index: number) =>
    offers[titleKey(matched[index]!)]
      ?.filter((k) => services.includes(k))
      .map((k) => platforms[k])
      .join(' + ');
  const waiting =
    !smart.settled ||
    [...plannedStates, ...remoteStates].some((s) => s.status === 'loading' || s.status === 'idle');
  const failed =
    smart.failed.some(Boolean) ||
    [...plannedStates, ...remoteStates].some((s) => s.status === 'error');
  function advance() {
    if (error || failed) {
      retry();
      for (const q of [...planned, ...remote, ...smart.queries])
        if (q.get().status === 'error') q.retry();
    } else loadMore();
  }
  return { matched, badge, waiting, failed, error, more, checking, advance };
}
