import type { MetaPreview } from '@bannertv/protocol';
import { rankSearchPage, type CatalogSource } from '@bannertv/core';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useMemo } from 'react';
import { useScreenActive } from '../../app/screen-slot';
import { Button } from '../../components/Button';
import { Row } from '../../components/Row';
import { titleKey, useAvailability } from '../../data/search-availability';
import {
  plannedQuery,
  remoteTitles,
  useQueryStates,
  type SmartSearch,
} from '../../data/search-results';
import { platforms, type Platform } from '../../data/releases';
import { recentSearches } from '../../data/search';
import { openDetails } from '../home/Hero';
import { BestMatch, posterInfo } from './BestMatch';
import styles from './SearchScreen.module.css';

export function RegionalResults({
  smart,
  term,
  sources,
  services,
  country,
  kind,
}: {
  smart: SmartSearch;
  term: string;
  sources: readonly CatalogSource[];
  services: Platform[];
  country: string;
  kind: string;
}) {
  const active = useScreenActive();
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
  const first = matched[0];
  function advance() {
    void setFocus('search-providers');
    if (error || failed) {
      retry();
      for (const q of [...planned, ...remote, ...smart.queries])
        if (q.get().status === 'error') q.retry();
    } else loadMore();
  }
  return (
    <>
      {first && <BestMatch item={first} term={term} badge={badge(0)} onFocus={() => undefined} />}
      <div className={styles.region} data-search-line="body">
        <span>{country} · Availability by JustWatch</span>
        {error || failed ? (
          <Button focusKey="search-check" label="Retry unavailable sources" onPress={advance} />
        ) : checking || waiting ? (
          <span>Checking availability…</span>
        ) : more ? (
          <Button focusKey="search-check" label="Check more titles" onPress={advance} />
        ) : null}
      </div>
      {first ? (
        <Row
          focusKey="search-res-services"
          shape="poster"
          posterInfo={posterInfo}
          title="Available to stream"
          visible={4}
          items={matched}
          badgeAt={badge}
          onItemFocus={() => undefined}
          onItemPress={(item) => {
            recentSearches.add(term);
            openDetails(item);
          }}
        />
      ) : (
        !checking &&
        !waiting && (
          <p className={styles.message}>
            {error || failed
              ? 'Some availability checks failed.'
              : more
                ? 'No matches in the titles checked so far.'
                : 'No confirmed matches here. Select All services to see every result.'}
          </p>
        )
      )}
    </>
  );
}
