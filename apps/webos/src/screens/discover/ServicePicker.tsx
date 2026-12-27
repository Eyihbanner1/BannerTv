import type { PagerState } from '@bannertv/core';
import { useEffect, useMemo, useState } from 'react';
import { Menu } from '../../components/Menu';
import { Pressable } from '../../components/Pressable';
import picker from '../../components/Picker.module.css';
import { genres } from '../../data/release-labels';
import {
  initial,
  keys,
  localDay,
  platforms,
  requestPath,
  useReleasePage,
  useReleaseSettings,
  type Kind,
  type Platform,
  type Release,
} from '../../data/releases';

export const serviceGenres = [
  { value: '', label: 'All genres' },
  ...genres.map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })),
];

export interface ServiceFilter {
  services: Platform[];
  genre: string;
}

export function ServicePicker({
  focusKey = 'discover-providers',
  services,
  onApply,
  onArrowPress,
}: {
  focusKey?: string;
  services: Platform[];
  onApply: (selected: Platform[]) => void;
  onArrowPress: (direction: string) => boolean;
}) {
  const [draft, setDraft] = useState<Platform[]>();
  const title =
    services.length === 1
      ? platforms[services[0]!]
      : services.length
        ? services.length + ' services'
        : 'All services';
  const apply = (value: Platform[]) => {
    setDraft(undefined);
    if (keys.some((k) => services.includes(k) !== value.includes(k))) onApply(value);
  };
  return (
    <>
      <Pressable
        focusKey={focusKey}
        label={'Services: ' + title}
        className={picker.chip}
        focusedClassName={picker.focused}
        onArrowPress={onArrowPress}
        onPress={() => setDraft(services)}
      >
        <span className={picker.value}>{title}</span>
      </Pressable>
      {draft && (
        <Menu
          title="Streaming services"
          focusKey={focusKey + '-menu'}
          returnFocusKey={focusKey}
          selected={draft.length ? undefined : 'all'}
          options={[
            { value: 'all', label: 'All services', detail: 'Clear services' },
            ...keys.map((value) => ({
              value,
              label: platforms[value],
              detail: draft.includes(value) ? '✓ Selected' : '',
            })),
            {
              value: 'apply',
              label: 'Apply',
              detail: draft.length ? draft.length + ' selected' : 'All services',
            },
          ]}
          onClose={() => setDraft(undefined)}
          onSelect={(value) => {
            if (value === 'all') return apply([]);
            if (value === 'apply') return apply(draft);
            const service = keys.find((k) => k === value);
            if (service)
              setDraft(
                draft.includes(service) ? draft.filter((k) => k !== service) : [...draft, service],
              );
          }}
        />
      )}
    </>
  );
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
    const timer = window.setTimeout(() => setPage({ query, number: number + 1, prior: items }), 0);
    return () => window.clearTimeout(timer);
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
