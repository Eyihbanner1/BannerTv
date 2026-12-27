import { useSearchOffers } from '../../data/use-search-offers';
import { type CatalogSource } from '@bannertv/core';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useScreenActive } from '../../app/screen-slot';
import { Button } from '../../components/Button';
import { Row } from '../../components/Row';
import type { SmartSearch } from '../../data/search-results';
import type { Platform } from '../../data/releases';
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
  const {
    matched,
    badge,
    waiting,
    failed,
    error,
    more,
    checking,
    advance: next,
  } = useSearchOffers({ smart, kind, services, country, active, sources });
  const first = matched[0];
  function advance() {
    void setFocus('search-providers');
    next();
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
