import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Artwork } from '../ui/Artwork';
import { PageGlow } from '../ui/PageGlow';
import { Masthead } from '../ui/Masthead';
import { goBack } from '../nav/routes';
import { useIsFocused } from 'expo-router';
import { serviceGenres, useServiceGrid, type ServiceFilter } from '@tv/data/service-grid';
import { useDiscoverPage } from '@tv/data/use-discover-page';
import { useWatchTaste } from '@tv/data/watch-taste';
import { ServicePicker } from './ServicePicker';
import { useTmdbOn } from '@tv/data/tmdb';
import {
  catalogsFromManyAddons,
  canPersonalizeCatalog,
  type DiscoverSelection,
  discoverSelection,
  discoverSources,
  kidsDiscoverSources,
  kidsTitleAllowed,
  resolveDiscover,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useReleasesEnabled } from '@tv/data/releases';
import { ReleaseBrowser } from './ReleaseBrowser';
import { addonCollection } from '@tv/data/addons';
import { describeAddonError, typeLabel } from '@tv/data/describe';
import { isKidsProfile } from '@tv/data/profiles';
import { eventForItem, noteFirstPage, prepareItems, sportsState } from '@tv/data/sports';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { CatalogRoute } from '../nav/routes';
import { openEvent, openTitle } from '../nav/routes';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { ChipRow } from '../ui/ChipRow';
import { Grid } from '../ui/Grid';
import { Message } from '../ui/Message';
import { ScreenHeader } from '../ui/ScreenHeader';
import { colors, space, type, gutter } from '../ui/theme';

// What each Browse showed last, for this run: Browse itself, and each See all by its row.
const memories = new Map<string, DiscoverSelection>();

/**
 * One line of chips that scrolls sideways when it does not fit, opening on the chosen one: a
 * genre remembered from last time may be far along the row.
 */
function ChipLine({
  label,
  options,
  value,
  onChange,
  leading,
}: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  leading?: React.ReactElement;
}) {
  return (
    <ChipRow
      selected={(leading ? 1 : 0) + options.findIndex((option) => option.value === value)}
      accessibilityLabel={label}
    >
      {leading}
      {options.map((option) => (
        <Chip
          key={option.value}
          label={option.label}
          on={option.value === value}
          onPress={() => onChange(option.value)}
        />
      ))}
    </ChipRow>
  );
}

/**
 * Browse, as the TV's Discover: a type, one of its catalogs and a genre, as
 * chips over a poster grid that loads more as it scrolls. A Home row's See
 * all opens it on that row's catalog, under the row's name.
 */
export function CatalogScreen({
  route,
  initialSection = 'catalog',
}: {
  route?: CatalogRoute;
  initialSection?: 'catalog' | 'upcoming';
}) {
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const enabled = useReleasesEnabled();
  const metadata = useTmdbOn();
  const [section, chooseSection] = useState<'catalog' | 'streaming' | 'upcoming'>(initialSection);
  const releases = !route && enabled && metadata;
  const feature =
    releases &&
    section === 'catalog' &&
    width >= 375 &&
    height >= 710 &&
    fontScale <= 1.1 &&
    !expanded;
  const sections = releases ? (
    <View style={styles.switcher}>
      <ChipRow selected={section === 'catalog' ? 0 : section === 'streaming' ? 1 : 2}>
        <Chip
          tab
          label="Discover"
          on={section === 'catalog'}
          onPress={() => chooseSection('catalog')}
        />
        <Chip
          tab
          label="Streaming"
          on={section === 'streaming'}
          onPress={() => chooseSection('streaming')}
        />
        <Chip
          tab
          label="New & Upcoming"
          on={section === 'upcoming'}
          onPress={() => chooseSection('upcoming')}
        />
      </ChipRow>
    </View>
  ) : null;
  return (
    <View style={styles.screen}>
      {releases && section !== 'catalog' ? (
        <ReleaseBrowser key={section} upcoming={section === 'upcoming'}>
          {sections}
        </ReleaseBrowser>
      ) : (
        <>
          {feature ? (
            <View style={{ paddingTop: Math.max(23, insets.top) }}>
              <PageGlow />
              <Masthead action={{ label: 'Catalogue', onPress: () => setExpanded(true) }} />
              <View style={styles.bar}>
                <Text accessibilityRole="header" style={styles.heading}>
                  Discover
                </Text>
                <Chip label="Streaming" on={false} onPress={() => chooseSection('streaming')} />
              </View>
            </View>
          ) : (
            <>
              <ScreenHeader
                title={route?.title ?? 'Discover'}
                onBack={expanded ? () => setExpanded(false) : goBack}
              />
              {sections}
            </>
          )}
          <CatalogContents
            route={route}
            releases={releases}
            feature={feature}
            expand={() => setExpanded(true)}
            upcoming={() => chooseSection('upcoming')}
          />
        </>
      )}
    </View>
  );
}
function CatalogContents({
  route,
  releases,
  feature,
  expand,
  upcoming,
}: {
  route?: CatalogRoute;
  releases: boolean;
  feature: boolean;
  expand: () => void;
  upcoming: () => void;
}) {
  const { t } = useTranslation();
  const memoryKey = route
    ? `see-all:${route.transportUrl}|${route.type}|${route.catalogId}|${route.genre ?? ''}`
    : 'browse';
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);
  // A kids profile browses Family catalogs only, and no sport, as on the TV.
  const sources = useMemo(() => {
    const all = discoverSources(collection.addons);
    if (!isKidsProfile()) return all;
    const leaveOut = sports.homeLeaveOut;
    return kidsDiscoverSources(all).filter((s) => !leaveOut?.(s.addon, s.catalog));
  }, [collection.addons, sports.homeLeaveOut]);
  const [wanted, setWanted] = useState<DiscoverSelection | undefined>(
    () => memories.get(memoryKey) ?? route,
  );
  const resolved = useMemo(() => resolveDiscover(sources, wanted), [sources, wanted]);
  const source = resolved?.source;
  const genre = resolved?.genre;
  const choose = (selection: DiscoverSelection) => {
    memories.set(memoryKey, selection);
    setWanted(selection);
  };

  const active = useIsFocused();
  const [selection, select] = useState<ServiceFilter>();
  const supported =
    !!source &&
    !isKidsProfile() &&
    !source.addon.manifest.behaviorHints.adult &&
    !sports.homeLeaveOut?.(source.addon, source.catalog);
  const canFilter =
    releases && supported && (source.catalog.type === 'movie' || source.catalog.type === 'series');
  const filter = canFilter ? selection : undefined;
  const streaming = useServiceGrid(
    filter,
    source?.catalog.type === 'series' ? 'series' : 'movie',
    active,
  );
  const personal = supported && canPersonalizeCatalog(source.catalog);
  const taste = useWatchTaste(personal && active && !filter);
  const catalog = useDiscoverPage(source, genre, personal ? taste : null, active && !filter);
  const paged = filter ? streaming.state : catalog.state;
  const pager = filter ? streaming : catalog.pager;
  const picker = canFilter ? (
    <ServicePicker
      services={filter?.services ?? []}
      onApply={(services) =>
        select(
          services.length
            ? {
                services,
                genre:
                  filter?.genre ??
                  serviceGenres.find((g) => g.value === genre?.toLowerCase())?.value ??
                  '',
              }
            : undefined,
        )
      }
    />
  ) : undefined;
  // What a first page looked like settles whether a catalog is sport.
  useEffect(() => {
    if (!filter && source && genre === undefined && paged.items.length > 0) {
      noteFirstPage(source.addon, source.catalog, paged.items);
    }
  }, [source, genre, paged.items, filter]);
  const items = useMemo(
    () =>
      isKidsProfile() ? paged.items.filter((item) => kidsTitleAllowed(item, true)) : paged.items,
    [paged.items],
  );

  // A match in a sports catalog opens its event page; a kids profile never does.
  const sportsSource = isKidsProfile() || filter ? undefined : source;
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
      if (event) openEvent(event);
      else openTitle(item);
    },
    [sportsSource],
  );

  const footer =
    paged.status === 'loading' ? (
      <ActivityIndicator color={colors.accent} style={styles.spinner} />
    ) : paged.status === 'error' && source ? (
      <View style={styles.error}>
        <Text style={styles.muted}>
          {filter
            ? 'Some services are unavailable'
            : describeAddonError(t, catalog.state.error, source.addon.manifest.name)}
        </Text>
        <Button label={t('common.tryAgain')} onPress={() => pager?.retry()} />
      </View>
    ) : paged.status === 'done' && items.length === 0 ? (
      <Message lead={t('discover.empty')} />
    ) : undefined;

  // Use only genres offered by this catalogue and artwork already on its first page.
  const covers = new Set<string>();
  const collections =
    feature && personal && !filter && !genre && items.length
      ? [
          ['Sci-Fi', 'Space & time'],
          ['Adventure', 'Big adventures'],
          ['Thriller', 'After dark'],
          ['Family', 'Family night'],
        ].flatMap(([target, label], index) => {
          const value = source?.genres.find((g) => g.toLowerCase() === target?.toLowerCase());
          if (!value) return [];
          const page = items.slice(0, 20);
          const matching = page.filter((m) => m.genres.includes(value));
          const cover =
            [...matching, ...page].find((m) => m.poster && !covers.has(m.poster)) ??
            matching[0] ??
            page[index];
          if (cover?.poster) covers.add(cover.poster);
          return [{ value, label, cover }];
        })
      : [];
  const header =
    resolved && source ? (
      <View style={styles.pickers}>
        {!feature && resolved.types.length > 1 ? (
          <ChipLine
            label={t('discover.type')}
            options={resolved.types.map((value) => ({ value, label: typeLabel(t, value) }))}
            value={source.catalog.type}
            onChange={(value) => {
              if (value !== 'movie' && value !== 'series') select(undefined);
              choose({ type: value, transportUrl: '', catalogId: '' });
            }}
          />
        ) : null}
        {!feature && resolved.ofType.length > 1 ? (
          <ChipLine
            label={t('discover.catalog')}
            options={resolved.ofType.map((s) => ({
              value: s.key,
              label: catalogsFromManyAddons(resolved)
                ? `${s.catalog.name} · ${s.addon.manifest.name}`
                : s.catalog.name,
            }))}
            value={filter ? 'streaming' : source.key}
            onChange={(key) => {
              const next = resolved.ofType.find((s) => s.key === key);
              if (next) {
                select(undefined);
                choose(discoverSelection(next, genre));
              }
            }}
          />
        ) : null}
        {filter ? (
          <ChipLine
            label={t('discover.genre')}
            leading={picker}
            options={serviceGenres}
            value={filter.genre}
            onChange={(value) => select({ ...filter, genre: value })}
          />
        ) : source.genres.length > 0 ? (
          <ChipLine
            label={t('discover.genre')}
            leading={picker}
            options={(source.genreRequired
              ? []
              : [{ value: '', label: t('discover.allGenres') }]
            ).concat(source.genres.map((value) => ({ value, label: value })))}
            value={genre ?? ''}
            onChange={(value) =>
              choose(discoverSelection(source, value === '' ? undefined : value))
            }
          />
        ) : picker ? (
          <ChipRow>{picker}</ChipRow>
        ) : null}
        {!!collections.length && (
          <View style={styles.collections}>
            {collections.map(({ value, label, cover }) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                onPress={() => choose(discoverSelection(source, value))}
                style={styles.collection}
              >
                <Artwork
                  src={cover?.poster ?? cover?.background}
                  seed={value}
                  style={StyleSheet.absoluteFill}
                />
                <LinearGradient
                  colors={['transparent', 'rgba(7,5,14,0.92)']}
                  style={StyleSheet.absoluteFill}
                />
                <Text style={styles.collectionTitle}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {feature && (
          <View style={styles.shelfTitle}>
            <Text style={styles.name} numberOfLines={1}>
              {filter
                ? filter.genre || 'Streaming'
                : genre ||
                  source.catalog.name + ' ' + typeLabel(t, source.catalog.type).toLowerCase()}
            </Text>
            <Pressable accessibilityRole="button" onPress={expand} hitSlop={8}>
              <Text style={styles.link}>Browse all</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={upcoming} hitSlop={8}>
              <Text style={styles.link}>New & Upcoming</Text>
            </Pressable>
          </View>
        )}
      </View>
    ) : undefined;

  return (
    <View style={styles.screen}>
      {!collection.ready ? null : !resolved ? (
        <Message lead={t('discover.noCatalogs')} />
      ) : (
        <Grid
          // A new catalog or genre starts again at the top.
          key={streaming.query || source?.key + '|' + (genre ?? '')}
          badgeAt={filter ? streaming.badgeAt : undefined}
          items={items}
          onPress={onPress}
          {...(header ? { header } : {})}
          {...(footer ? { footer } : {})}
          onEndReached={() => pager?.loadMore()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: gutter,
    marginBottom: 12,
    height: 45,
  },
  heading: { ...type.display, fontSize: 26, lineHeight: 32, color: colors.text },
  collections: {
    marginHorizontal: gutter,
    gap: 11,
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginVertical: 3,
  },
  collection: {
    minWidth: '47%',
    flexGrow: 1,
    flexBasis: '47%',
    height: 90,
    overflow: 'hidden',
    borderRadius: 14,
    justifyContent: 'flex-end',
    backgroundColor: colors.surface1,
  },
  collectionTitle: { ...type.label, color: colors.text, fontSize: 16, padding: 12 },
  shelfTitle: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'center',
    marginHorizontal: gutter,
    minHeight: 32,
  },
  name: { ...type.heading, flex: 1, color: colors.text },
  link: { ...type.meta, color: colors.prismTop },
  switcher: { paddingBottom: space.s },
  screen: { flex: 1, backgroundColor: colors.bg },
  pickers: { gap: space.s, paddingBottom: 12 },
  spinner: { padding: space.xl },
  error: { padding: space.l, gap: space.s, alignItems: 'flex-start' },
  muted: { ...type.body, color: colors.textMuted },
});
