import type { PagerState } from '@bannertv/core';
import { useEffect, useMemo, useState } from 'react';
import { genres } from './release-labels';
import {
  initial,
  localDay,
  platforms,
  requestPath,
  useReleasePage,
  useReleaseSettings,
  type Kind,
  type Platform,
  type Release,
} from './releases';

export const serviceGenres = [
  { value: '', label: 'All genres' },
  ...genres.map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })),
];

export interface ServiceFilter {
  services: Platform[];
  genre: string;
}

interface Page {
  query: string;
  number: number;
  prior: Release[];
}

// A service filter queries the same regional catalogue as Streaming. Add-on posters
// do not reliably include availability, and filtering one loaded page loses titles.
export function useServiceGrid(filter: ServiceFilter | undefined, type: Kind, active: boolean) {
  const { country, loaded } = useReleaseSettings();
  const [today] = useState(() => localDay());
  const [retry, setRetry] = useState(0);
  const query =
    filter && loaded
      ? requestPath({ ...initial('popular'), type, ...filter }, country, 1, today)
      : '';
  const [page, setPage] = useState<Page>();
  // Reset pagination immediately on changing filters, even if the old query is later reselected.
  if (page && page.query !== query) setPage(undefined);
  const current = page && page.query === query ? page : undefined;
  const number = current?.number ?? 1;
  const path =
    number === 1
      ? query
      : requestPath({ ...initial('popular'), type, ...filter }, country, number, today);
  const { data, pending, error } = useReleasePage(path, active, retry);
  const items = useMemo(() => {
    const result = current?.prior.slice() ?? [];
    const seen = new Set(result.map((item) => item.id));
    for (const item of data?.items ?? []) {
      if (item.type !== type || seen.has(item.id)) continue;
      seen.add(item.id);
      result.push(item);
    }
    return result;
  }, [current, type, data]);
  const status: PagerState['status'] =
    !query || pending
      ? 'loading'
      : error || data?.partial || data?.unconfigured
        ? 'error'
        : data?.more && number < 20
          ? 'ready'
          : 'done';
  const loadMore = () => {
    if (status === 'ready') setPage({ query, number: number + 1, prior: items });
  };
  useEffect(() => {
    // An empty or fully overlapping page leaves no new tile to trigger pagination.
    // Defer the next request so changing the filter or leaving the screen cancels it.
    if (!active || status !== 'ready' || items.length !== (current?.prior.length ?? 0)) return;
    const timer = setTimeout(() => setPage({ query, number: number + 1, prior: items }), 0);
    return () => clearTimeout(timer);
  }, [active, status, current, items, query, number]);
  return {
    country,
    query,
    state: { items, status },
    loadMore,
    retry: () => setRetry((n) => n + 1),
    badgeAt: (i: number) => {
      const matched = items[i]?.platforms.filter((k) => filter?.services.includes(k));
      return matched?.length
        ? platforms[matched[0]!] + (matched.length > 1 ? ' +' + (matched.length - 1) : '')
        : undefined;
    },
  };
}
