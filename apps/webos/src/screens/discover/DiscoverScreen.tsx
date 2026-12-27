import {
  canPersonalizeCatalog,
  catalogsFromManyAddons,
  type DiscoverSelection,
  discoverSelection,
  discoverSources,
  kidsDiscoverSources,
  resolveDiscover,
  type WatchTaste,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { push, router } from '../../app/router';
import { useScreenActive } from '../../app/screen-slot';
import { useScreenFocus } from '../../app/use-screen-focus';
import type { MenuOption } from '../../components/Menu';
import { Button } from '../../components/Button';
import { Artwork } from '../../components/Artwork';
import { artworkUrl } from '../../components/artwork-size';
import { Pressable } from '../../components/Pressable';
import { fallbackArt } from '../../components/Tile';
import { useReleasesEnabled } from '../../data/releases';
import { useTmdbOn } from '../../data/tmdb';
import { ServicePicker } from './ServicePicker';
import { serviceGenres, useServiceGrid, type ServiceFilter } from '../../data/service-grid';
import { useDiscoverRows } from './use-discover-rows';
import { Picker } from '../../components/Picker';
import { addonCollection } from '../../data/addons';
import { describeAddonError, typeLabel } from '../../data/describe';
import { isKidsProfile } from '../../data/profiles';
import { loadWatchTaste } from '../../data/watch-taste';
import { forgetFocus } from '../../navigation/focus-memory';
import { eventForItem, noteFirstPage, prepareItems, sportsState } from '../../data/sports';
import { openDetails } from '../home/Hero';
import { gridTileKey, PosterGrid } from './PosterGrid';
import { GRID_COLUMNS } from './grid-nav';
import { canSlide } from '../../platform/input-mode';
import { useDiscoverPage } from '../../data/use-discover-page';
import styles from './DiscoverScreen.module.css';

export type { DiscoverSelection };

interface Memory {
  selection?: DiscoverSelection;
  /** The last tile focused, so Back from a title can load enough pages to land on it. */
  index?: number;
}

// Per Discover screen for this session: the section itself, and each "See all" by its row.
const memories = new Map<string, Memory>();
// See all can unmount underneath Details. The route (including Back to the same
// entry) owns one taste snapshot, so watching a film cannot move the return tile.
const visits = new WeakMap<object, Promise<WatchTaste | null>>();

// Only offer shortcuts backed by this add-on's genre list. Cover images
// come from the current page so browsing never needs extra catalog requests.
const COLLECTIONS = [
  ['Sci-Fi', 'space'],
  ['Adventure', 'adventure'],
  ['Thriller', 'afterDark'],
  ['Family', 'family'],
] as const;

function memoryFor(key: string): Memory {
  let memory = memories.get(key);
  if (!memory) {
    memory = {};
    memories.set(key, memory);
  }
  return memory;
}

/**
 * Forgets where the section's grid was, so it opens on its first tile. The
 * type, catalog and genre picked stay.
 */
function startSectionAtTop(): void {
  memoryFor('section').index = undefined;
  forgetFocus('discover:section:');
}

/**
 * Browse one catalog at a time, with pickers for type, catalog and genre, as
 * a poster grid that loads more as the user moves down. "See all" on a Home
 * row opens this screen on that row's catalog.
 */
export function DiscoverScreen({ preset }: { preset?: DiscoverSelection }) {
  const { t } = useTranslation();
  const active = useScreenActive();
  const {
    screen,
    filters,
    collection: collectionArrows,
    top,
    streaming: streamingArrows,
  } = useDiscoverRows();
  const tmdb = useTmdbOn();
  const showStreaming = useReleasesEnabled() && !preset;
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: 'discover-controls',
    preferredChildFocusKey: 'discover-type',
    saveLastFocusedChild: false,
  });
  const platforms = showStreaming ? (
    <Button
      label="Streaming"
      focusKey="discover-services"
      onArrowPress={streamingArrows}
      onPress={() => push({ name: 'platforms' })}
    />
  ) : null;
  const memoryKey = preset
    ? `see-all:${preset.transportUrl}|${preset.type}|${preset.catalogId}|${preset.genre ?? ''}`
    : 'section';
  // Opened from the menu (the only screen open), the section starts at the top,
  // before the grid reads its memory. What it remembers is for coming back from
  // a title. Kept, it drew the grid scrolled down while focus went to the first
  // tile, which was not drawn, so nothing had focus and the remote did nothing.
  useState(() => {
    if (!preset && router.get().stack.length === 1) startSectionAtTop();
  });
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);
  // A kids profile browses Family catalogs only (ADR 0004), and has no Sports,
  // so sports catalogs leave its Discover as they leave its Home.
  const sources = useMemo(() => {
    const all = discoverSources(collection.addons);
    if (!isKidsProfile()) return all;
    const leaveOut = sports.homeLeaveOut;
    return kidsDiscoverSources(all).filter((s) => !leaveOut?.(s.addon, s.catalog));
  }, [collection.addons, sports.homeLeaveOut]);
  const [wanted, setWanted] = useState(() => memoryFor(memoryKey).selection ?? preset);
  const resolved = useMemo(() => resolveDiscover(sources, wanted), [sources, wanted]);
  const source = resolved?.source;
  const genre = resolved?.genre;
  const [visit] = useState(() => preset ?? router.get().stack[0]!.route);
  const [filter, setFilter] = useState<ServiceFilter>();
  const canFilter =
    showStreaming &&
    tmdb &&
    source &&
    !source.addon.manifest.behaviorHints.adult &&
    !sports.homeLeaveOut?.(source.addon, source.catalog) &&
    (source.catalog.type === 'movie' || source.catalog.type === 'series');
  const services = canFilter ? filter : undefined;
  const streaming = useServiceGrid(
    services,
    source?.catalog.type === 'series' ? 'series' : 'movie',
    active,
  );
  const [taste, setTaste] = useState<WatchTaste | null>();
  const personalize =
    !!source &&
    !isKidsProfile() &&
    !source.addon.manifest.behaviorHints.adult &&
    !sports.homeLeaveOut?.(source.addon, source.catalog) &&
    canPersonalizeCatalog(source.catalog);
  useEffect(() => {
    if (!active || !personalize || taste !== undefined) return;
    let reading = visits.get(visit);
    if (!reading) {
      reading = loadWatchTaste().catch(() => null);
      visits.set(visit, reading);
    }
    let mounted = true;
    void reading.then((saved) => {
      if (mounted) setTaste(saved);
    });
    return () => {
      mounted = false;
    };
  }, [active, personalize, taste, visit]);

  const catalog = useDiscoverPage(source, genre, personalize ? taste : null, active && !services);
  const state = services ? streaming.state : catalog.state;
  const pager = services ? streaming : catalog.pager;
  const paged = services ? state : catalog.raw;
  // On return from a title, load enough pages to reach the tile left.
  const restoreTo = memoryFor(memoryKey).index;
  const [atTop, setAtTop] = useState((restoreTo ?? 0) < GRID_COLUMNS);
  useEffect(() => {
    if (
      active &&
      pager &&
      paged.status === 'ready' &&
      restoreTo !== undefined &&
      paged.items.length <= restoreTo
    ) {
      pager.loadMore();
    }
  }, [active, pager, paged, restoreTo]);

  // What a first page looked like settles whether a catalog is sport (data/sports.ts).
  const firstItems = !services && paged.items.length > 0 ? paged.items : null;
  useEffect(() => {
    if (source && genre === undefined && firstItems) {
      noteFirstPage(source.addon, source.catalog, firstItems);
    }
  }, [source, genre, firstItems]);

  // A match in a sports catalog opens its event page, which asks only this addon. The
  // list is read for its clock-only times once drawn, not on the press. A kids
  // profile never opens an event page: every title goes through Details' checks.
  const items = state.items;
  const sportsSource = isKidsProfile() || services ? undefined : source;
  useEffect(
    () =>
      sportsSource ? prepareItems(sportsSource.addon, sportsSource.catalog, items) : undefined,
    [sportsSource, items],
  );
  const onPress = useCallback(
    (item: MetaPreview) => {
      const event = sportsSource
        ? eventForItem(sportsSource.addon, sportsSource.catalog, item)
        : undefined;
      if (event) push({ name: 'event', event });
      else openDetails(item);
    },
    [sportsSource],
  );

  const restored =
    restoreTo === undefined ||
    state.items.length > restoreTo ||
    state.status === 'done' ||
    state.status === 'error';
  useScreenFocus(
    !resolved && showStreaming ? 'discover-services' : gridTileKey(0),
    collection.ready && restored,
  );

  const changeServices = (value: ServiceFilter | undefined) => {
    setFilter(value);
    memoryFor(memoryKey).index = undefined;
    forgetFocus('discover:' + memoryKey + ':');
    setAtTop(true);
  };
  const choose = (selection: DiscoverSelection) => {
    const memory = memoryFor(memoryKey);
    memory.selection = selection;
    memory.index = undefined;
    setAtTop(true);
    setWanted(selection);
  };

  if (collection.ready && !resolved) {
    return (
      <div className={styles.screen}>
        <div className={styles.header}>
          <h1 className={styles.title} data-compact={!!genre || undefined}>
            {t('rail.discover')}
          </h1>
          {platforms}
        </div>
        <p className={styles.message}>{t('discover.noCatalogs')}</p>
      </div>
    );
  }

  const typeOptions: MenuOption[] = resolved
    ? resolved.types.map((type) => ({ value: type, label: typeLabel(t, type) }))
    : [];
  const manyAddons = resolved ? catalogsFromManyAddons(resolved) : false;
  const catalogOptions: MenuOption[] = resolved
    ? resolved.ofType.map((s) => ({
        value: s.key,
        label: manyAddons ? `${s.catalog.name} · ${s.addon.manifest.name}` : s.catalog.name,
      }))
    : [];
  const genreOptions: MenuOption[] =
    source && source.genres.length > 0
      ? (source.genreRequired ? [] : [{ value: '', label: t('discover.allGenres') }]).concat(
          source.genres.map((g) => ({ value: g, label: g })),
        )
      : [];

  const usedCovers = new Set<string>();
  const collections =
    atTop &&
    !services &&
    !preset &&
    !genre &&
    source &&
    !isKidsProfile() &&
    !source.addon.manifest.behaviorHints.adult &&
    !sports.homeLeaveOut?.(source.addon, source.catalog) &&
    (source.catalog.type === 'movie' || source.catalog.type === 'series') &&
    items.length > 0
      ? COLLECTIONS.filter(([target]) => source.genres.includes(target)).map(([target, key]) => {
          const matches = items
            .slice(0, 20)
            .filter((item) => item.genres.includes(target) && (item.poster || item.background));
          const sample = matches.find((item) => !usedCovers.has(item.id)) ?? matches[0];
          if (sample) usedCovers.add(sample.id);
          return { target, key, sample };
        })
      : [];

  return (
    <div className={styles.screen} ref={screen}>
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className={styles.header}>
          <h1 className={styles.title} data-compact={!!genre || undefined}>
            {services
              ? 'Discover · ' + streaming.country
              : genre || preset
                ? 'Catalogue'
                : t('rail.discover')}
          </h1>
          {platforms}
          {resolved && source && (
            <div data-discover-filters="" className={styles.pickers}>
              <Picker
                focusKey="discover-type"
                appearance="chip"
                onArrowPress={filters}
                label={t('discover.type')}
                options={typeOptions}
                value={source.catalog.type}
                onChange={(type) => {
                  if (services)
                    changeServices(type === 'movie' || type === 'series' ? services : undefined);
                  choose({ type, transportUrl: '', catalogId: '' });
                }}
              />
              <Picker
                focusKey="discover-catalog"
                onArrowPress={filters}
                appearance="chip"
                label={t('discover.catalog')}
                options={
                  services
                    ? [{ value: 'streaming', label: 'Streaming' }, ...catalogOptions]
                    : catalogOptions
                }
                value={services ? 'streaming' : source.key}
                onChange={(key) => {
                  const next = resolved.ofType.find((s) => s.key === key);
                  if (next) {
                    if (services) changeServices(undefined);
                    choose(discoverSelection(next, genre));
                  }
                }}
              />
              {(services || genreOptions.length > 0) && (
                <Picker
                  focusKey="discover-genre"
                  onArrowPress={filters}
                  appearance="chip"
                  label={t('discover.genre')}
                  options={services ? serviceGenres : genreOptions}
                  value={services ? services.genre : (genre ?? '')}
                  onChange={(value) =>
                    services
                      ? changeServices({ ...services, genre: value })
                      : choose(discoverSelection(source, value === '' ? undefined : value))
                  }
                />
              )}
              {canFilter && (
                <ServicePicker
                  services={services?.services ?? []}
                  onArrowPress={filters}
                  onApply={(selected) =>
                    changeServices(
                      selected.length
                        ? {
                            services: selected,
                            genre:
                              services?.genre ??
                              serviceGenres.find((g) => g.value === genre?.toLowerCase())?.value ??
                              '',
                          }
                        : undefined,
                    )
                  }
                />
              )}
            </div>
          )}
          {source && collections.length > 0 && (
            <div data-discover-filters="" className={styles.quickGenres}>
              {collections.map(({ target, key }) => (
                <Pressable
                  key={key}
                  focusKey={'genre-' + key}
                  label={target}
                  onArrowPress={filters}
                  className={styles.genre}
                  focusedClassName={styles.selected}
                  onPress={() => {
                    void setFocus('discover-genre');
                    choose(discoverSelection(source, target));
                  }}
                >
                  {target}
                </Pressable>
              ))}
            </div>
          )}
          {source && collections.length > 0 && (
            <>
              <div className={styles.collections}>
                {collections.map(({ target, key, sample }, index) => {
                  const label = t(`discover.collections.${key}`);
                  const image = sample?.poster ?? sample?.background;
                  const src = artworkUrl(image, sample?.poster ? 'posterTile' : 'landscapeTile');
                  return (
                    <Pressable
                      key={key}
                      focusKey={`discover-collection-${key}`}
                      label={`${label} · ${target}`}
                      onArrowPress={collectionArrows}
                      className={styles.collection}
                      focusedClassName={styles.selected}
                      style={{ backgroundImage: fallbackArt(index, 135) }}
                      onPress={() => {
                        void setFocus('discover-genre');
                        choose(discoverSelection(source, target));
                      }}
                    >
                      <Artwork key={src} src={src} retrySrc={image} className={styles.cover} />
                      <span>{label}</span>
                    </Pressable>
                  );
                })}
              </div>
              <h2 className={styles.shelf}>
                {source.catalog.name} {typeLabel(t, source.catalog.type)}
              </h2>
            </>
          )}
        </div>
      </FocusContext.Provider>
      {source && (
        <PosterGrid
          key={services ? streaming.query : source.key + '|' + (genre ?? '')}
          onTop={top}
          badgeAt={services ? streaming.badgeAt : undefined}
          memoryKey={
            services
              ? 'discover:' + memoryKey + ':services'
              : `discover:${memoryKey}:${source.key}:${genre ?? ''}`
          }
          state={state}
          errorMessage={
            services
              ? 'Could not load all streaming results. Try again.'
              : describeAddonError(t, catalog.state.error, source.addon.manifest.name)
          }
          emptyMessage={
            services
              ? 'No matching titles in ' + streaming.country + '. Try another service or genre.'
              : t('discover.empty')
          }
          onLoadMore={() => pager?.loadMore()}
          onRetry={() => pager?.retry()}
          onPress={onPress}
          onFocusTile={(index) => {
            memoryFor(memoryKey).index = index;
            if (canSlide()) setAtTop(index < GRID_COLUMNS);
          }}
        />
      )}
    </div>
  );
}
