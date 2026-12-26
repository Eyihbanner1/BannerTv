import { useWatchRecommendations } from '@tv/data/watch-recommendations';
import { useReleasesEnabled } from '@tv/data/releases';
import { useTmdbOn } from '@tv/data/tmdb';
import { directions, tonight, type Direction } from '@tv/data/tonight';
import { Artwork } from '../ui/Artwork';
import { useIsFocused } from 'expo-router';
import {
  type BoardRow,
  buildBoard,
  CONTINUE_LINE,
  kidsTitleAllowed,
  type ContinueItem,
  libraryPreview,
  LIVE_SPORT_LINE,
  MY_LIST_LINE,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { addonClient, addonCollection } from '@tv/data/addons';
import { describeAddonError, typeLabel } from '@tv/data/describe';
import { useHomeBoard, useOwnLinePlaces } from '@tv/data/home-board';
import { library } from '@tv/data/library';
import { leaveContinueWatching } from '@tv/data/marks';
import { activeProfile, activeProfileId, isKidsProfile } from '@tv/data/profiles';
import { noteFirstPage, sportsFeed, sportsState } from '@tv/data/sports';
import { accountState } from '@tv/data/sync';
import { useQuery } from '@tv/data/use-query';
import {
  useRef,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { syncedLine } from '../data/account-text';
import { phoneOwnLines } from '../data/home-lines';
import { syncForRefresh } from '../data/refresh';
import { useContinueItems } from '../data/use-continue';
import { LiveSportRow } from './sports/LiveSportRow';
import { useSportsShown } from './sports/use-sports';
import { openBrowse, openCatalog, openPlayer, openTitle } from '../nav/routes';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Hero } from '../ui/Hero';
import { OutlineIcon } from '../ui/icons';
import { Message } from '../ui/Message';
import { PrismMark } from '../ui/PrismMark';
import { Row, type RowItem } from '../ui/Row';
import { Tile } from '../ui/Tile';
import { Sheet, SheetOption } from '../ui/Sheet';
import { colors, gutter, space, touch, type } from '../ui/theme';
import { usePullRefresh } from '../ui/use-pull-refresh';
import { router } from 'expo-router';

const MAX_ROW_ITEMS = 40;
/** Rows load this many rows ahead of the last one on screen. */
const LOAD_AHEAD = 3;
/** Rows found empty this run; they stay off Home until the app starts again. */
const emptyRows = new Set<string>();
const NO_CONTINUE: readonly ContinueItem[] = [];
/** How often the line beside Continue watching is worked out again, so "just now" moves on. */
const SYNCED_TICK_MS = 30_000;

export function playContinue(item: ContinueItem): void {
  const preview = item.preview;
  if (isKidsProfile()) {
    openTitle(preview);
    return;
  }
  openPlayer({
    type: preview.type,
    metaId: preview.id,
    videoId: item.videoId,
    preview,
    startAt: item.startAt,
  });
}

export function continueNote(t: ReturnType<typeof useTranslation>['t'], item: ContinueItem) {
  if (item.season !== undefined && item.episode !== undefined) {
    const numbers = { season: item.season, episode: item.episode };
    if (item.newEpisode) return t('browsing.newEpisodeNote', numbers);
    return t(item.upNext ? 'home.nextEpisodeNote' : 'home.episodeNote', numbers);
  }
  if (item.newEpisode) return t('browsing.newNote');
  return item.upNext ? t('home.nextNote') : undefined;
}

const HomeRow = memo(function HomeRow({
  row,
  enabled,
  collect,
  onFirst,
  onEmpty,
  onFailed,
}: {
  row: BoardRow;
  enabled: boolean;
  collect: (key: string, items: readonly MetaPreview[] | null) => void;
  onFirst: (key: string, item: MetaPreview) => void;
  onEmpty: (key: string) => void;
  onFailed: (key: string, failed: boolean) => void;
}) {
  const { t } = useTranslation();
  const query = useMemo(
    // A refreshed row equal to the one shown keeps its items, so no tile draws again.
    () => addonClient.catalog(row.addon, row.type, row.catalog.id, row.extra, { keepEqual: true }),
    [row.addon, row.type, row.catalog.id, row.extra],
  );
  const state = useQuery(query, enabled);
  const items = useMemo(() => {
    if (!state.data) return null;
    const shown = isKidsProfile()
      ? state.data.filter((item) => kidsTitleAllowed(item, true))
      : state.data;
    return shown.slice(0, MAX_ROW_ITEMS);
  }, [state.data]);
  const failed = state.status === 'error';

  useEffect(() => {
    if (state.data && row.extra.length === 0) noteFirstPage(row.addon, row.catalog, state.data);
  }, [state.data, row]);
  useEffect(() => {
    if (state.status === 'success' && items?.length === 0) onEmpty(row.key);
  }, [state.status, items, onEmpty, row.key]);
  useEffect(() => {
    if (items?.[0]) onFirst(row.key, items[0]);
  }, [items, onFirst, row.key]);
  useEffect(() => {
    collect(row.key, state.status === 'success' ? items : null);
    return () => collect(row.key, null);
  }, [items, state.status, row.key, collect]);
  useEffect(() => onFailed(row.key, failed), [failed, onFailed, row.key]);

  const rowItems = useMemo<RowItem[] | null>(
    () => items?.map((item, index) => ({ item, key: `${index}:${item.id}` })) ?? null,
    [items],
  );
  const genre = row.extra.find(([name]) => name === 'genre')?.[1];
  return (
    <Row
      title={row.name}
      tag={typeLabel(t, row.type)}
      items={rowItems}
      shape={row.style}
      onPress={(entry) => openTitle(entry.item)}
      seeAllLabel={t('home.seeAll')}
      {...(items && items.length > 0 && !failed
        ? {
            onSeeAll: () =>
              openCatalog({
                transportUrl: row.addon.transportUrl,
                type: row.type,
                catalogId: row.catalog.id,
                ...(genre ? { genre } : {}),
                title: row.name,
              }),
          }
        : {})}
      footer={
        failed ? (
          <View style={styles.rowError}>
            <Text style={styles.rowErrorText}>
              {describeAddonError(t, state.error, row.addon.manifest.name)}
            </Text>
            <Button label={t('common.tryAgain')} onPress={() => query.retry()} />
          </View>
        ) : undefined
      }
    />
  );
});

/**
 * Beside Continue watching, on Main on a phone in an account: when it last asked the account what
 * other screens changed, so what was just watched on the TV can be looked for. A component of its
 * own, so its clock draws only this line again.
 */
const SyncedCaption = memo(function SyncedCaption() {
  const { t } = useTranslation();
  const { status } = useSyncExternalStore(accountState.subscribe, accountState.get);
  const profileId = useSyncExternalStore(activeProfileId.subscribe, activeProfileId.get);
  const [now, setNow] = useState(() => Date.now());
  const line = syncedLine(t, status, now, profileId);
  const shown = line !== undefined;
  useEffect(() => {
    if (!shown) return;
    const timer = setInterval(() => setNow(Date.now()), SYNCED_TICK_MS);
    return () => clearInterval(timer);
  }, [shown]);
  if (!shown) return null;
  return (
    <Text style={styles.synced} numberOfLines={1}>
      {line}
    </Text>
  );
});

/** One line of Home's list: an addon's row, or Live sport or My List where Home rows puts them. */
type HomeListLine =
  | { key: string; kind: 'row'; row: BoardRow }
  | { key: string; kind: 'live' }
  | { key: string; kind: 'my-list' };

/**
 * Home's My List row: the profile's list, newest first. It asks no addon for anything. Memoised,
 * as Live sport is: FlatList draws every cell again each time Home renders, and this row takes no
 * props, so it draws again only when the list changes.
 */
const MyListRow = memo(function MyListRow() {
  const { t } = useTranslation();
  const list = useSyncExternalStore(library.subscribe, library.items);
  const items = useMemo(
    () =>
      list.slice(0, MAX_ROW_ITEMS).map((entry) => ({ item: libraryPreview(entry), key: entry.id })),
    [list],
  );
  if (items.length === 0) return null;
  return (
    <Row
      title={t('library.myList')}
      shape="poster"
      items={items}
      onPress={(entry) => openTitle(entry.item)}
      seeAllLabel={t('home.seeAll')}
      onSeeAll={() => router.navigate('/library')}
    />
  );
});

export function HomeScreen() {
  const isFocused = useIsFocused();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / Math.max(1, fontScale) < 378;
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);
  const ready = collection.ready && sports.ready;
  // Sports catalogs leave the board, as on the TV: the Live sport row stands in for them. The
  // board waits for sport to be settled, so a sports catalog is never drawn for a moment.
  const board = useHomeBoard(collection.addons, ready, sports.homeLeaveOut);
  const continueItems = useContinueItems();
  // Continue Watching, My List and Live sport sit where Settings > Home rows puts them.
  const sportShown = useSportsShown();
  const own = useMemo(() => phoneOwnLines(sportShown), [sportShown]);
  const places = useOwnLinePlaces(collection.addons, ready, own, sports.homeLeaveOut);
  const continueShown = places.has(CONTINUE_LINE);
  // The Continue Watching title long-pressed, while its sheet shows.
  const [menu, openMenu] = useState<'sections' | 'picks' | 'filters' | null>(null);
  const [direction, changeDirection] = useState<Direction>('For you');
  const [at, move] = useState(0);
  const [pool, snapshotRows] = useState<readonly MetaPreview[]>([]);
  const loadedRows = useRef(new Map<string, readonly MetaPreview[]>());
  const collect = useCallback((key: string, items: readonly MetaPreview[] | null) => {
    if (items) loadedRows.current.set(key, items);
    else loadedRows.current.delete(key);
  }, []);
  const releases = useReleasesEnabled();
  const metadata = useTmdbOn();
  const [expanded, setExpanded] = useState(false);
  const [held, setHeld] = useState<MetaPreview | null>(null);
  useSyncExternalStore(library.subscribe, library.version);
  const [empty, setEmpty] = useState<ReadonlySet<string>>(() => new Set(emptyRows));
  const [firsts, setFirsts] = useState<Readonly<Record<string, MetaPreview>>>({});
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [loadUpTo, setLoadUpTo] = useState(LOAD_AHEAD);

  const onEmpty = useCallback((key: string) => {
    emptyRows.add(key);
    setEmpty((before) => (before.has(key) ? before : new Set(before).add(key)));
  }, []);
  const onFirst = useCallback((key: string, item: MetaPreview) => {
    setFirsts((before) => (before[key] === item ? before : { ...before, [key]: item }));
  }, []);
  const onFailed = useCallback((key: string, isFailed: boolean) => {
    setFailed((before) => {
      if (before.has(key) === isFailed) return before;
      const next = new Set(before);
      if (isFailed) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const rows = useMemo(() => (board ?? []).filter((row) => !empty.has(row.key)), [board, empty]);
  const lines = useMemo(() => {
    const list: HomeListLine[] = [];
    const own: Array<{ at: number; line: HomeListLine }> = [];
    for (const [id, place] of places) {
      if (id !== LIVE_SPORT_LINE && id !== MY_LIST_LINE) continue;
      // Rows found empty are not counted.
      const at = (board ?? []).slice(0, place).filter((row) => !empty.has(row.key)).length;
      own.push({
        at,
        line: id === LIVE_SPORT_LINE ? { key: id, kind: 'live' } : { key: id, kind: 'my-list' },
      });
    }
    const pushOwn = (index: number) => {
      for (const entry of own) if (entry.at === index) list.push(entry.line);
    };
    rows.forEach((row, index) => {
      pushOwn(index);
      list.push({ key: row.key, kind: 'row', row });
    });
    pushOwn(rows.length);
    return list;
  }, [places, board, empty, rows]);
  // Hidden by Home rows or empty, it is one shared empty list, so the header's memo still holds.
  const continueRow = (continueShown ? continueItems : null) ?? NO_CONTINUE;
  const heroContinue = continueRow[0];
  const heroRow = rows.find((row) => !failed.has(row.key) && firsts[row.key]);
  const heroItem =
    continueItems === null
      ? null
      : (heroContinue?.preview ?? (heroRow ? firsts[heroRow.key]! : null));

  // Pull to refresh: rows found empty come back, the rows loaded so far and any that failed ask
  // their addons again, Live sport looks again, and the account and Trakt sync. Home still
  // never asks for streams.
  const refreshControl = usePullRefresh(() => {
    const again = new Set([...empty, ...failed]);
    lines.forEach((line, index) => {
      if (line.kind === 'row' && index <= loadUpTo) again.add(line.row.key);
    });
    emptyRows.clear();
    setEmpty(new Set());
    for (const row of board ?? []) {
      if (again.has(row.key))
        addonClient
          .catalog(row.addon, row.type, row.catalog.id, row.extra, { keepEqual: true })
          .retry();
    }
    if (sportShown) {
      sportsFeed.retry();
      sportsFeed.refresh();
    }
    return syncForRefresh();
  });

  // FlatList wants the same function for its whole life.
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      const last = viewableItems.reduce((most, token) => Math.max(most, token.index ?? 0), 0);
      setLoadUpTo((before) => Math.max(before, last + LOAD_AHEAD));
    },
    [],
  );

  const profile = activeProfile();
  const kids = isKidsProfile();
  const recommended = useWatchRecommendations(
    board,
    !kids && isFocused && (menu === 'picks' || menu === 'filters'),
    collection.addons,
    sports.homeLeaveOut,
  );
  const picks = menu === 'picks' && !kids ? tonight([...recommended, ...pool], direction) : [];
  const featured = picks[at % picks.length];
  const go = (next: () => void) => {
    openMenu(null);
    next();
  };
  const noRows = ready && board !== null && rows.length === 0 && continueRow.length === 0;
  const allHidden =
    board !== null &&
    board.length === 0 &&
    buildBoard(collection.addons, sports.homeLeaveOut).length > 0;
  // The addons only list sport, which has its own tab.
  const sportsOnly = !kids && !allHidden && sports.shown;

  // Made again only when what it shows changes. Each row's first page and each newly reached row
  // re-render this screen, which would otherwise draw the hero and every Continue Watching tile
  // again too. Live sport and My List are lines of the list, where Home rows puts them, and are
  // memoised there for the same reason.
  const header = useMemo(
    () => (
      <View>
        {!noRows && <Hero item={heroItem} resume={heroContinue} onDetails={openTitle} />}
        <View
          pointerEvents="box-none"
          style={[
            styles.topBar,
            !noRows && styles.overArt,
            { paddingTop: Math.max(insets.top + 5, 31) },
          ]}
        >
          <Pressable
            style={styles.brand}
            accessibilityRole="button"
            accessibilityLabel="All sections"
            onPress={() => openMenu('sections')}
          >
            <PrismMark size={narrow ? 24 : 27} />
            <Text
              style={[styles.wordmark, narrow && styles.smallWordmark]}
              accessibilityRole="header"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={narrow ? 1 : 1.2}
            >
              {t('phone.appName').slice(0, -2)}
              <Text style={styles.wordmarkTv}>{t('phone.appName').slice(-2)}</Text>
            </Text>
          </Pressable>
          <View style={styles.spacer} />
          {!kids && (
            <Pressable
              onPress={() => router.push('/home-rows')}
              accessibilityRole="button"
              accessibilityLabel={t('homeRows.title')}
              style={({ pressed }) => [
                styles.profile,
                !narrow && styles.rowsControl,
                pressed && styles.pressed,
              ]}
            >
              <OutlineIcon name="rows" size={narrow ? 23 : 16} color={colors.text} />
              {isFocused && !narrow && <Text style={styles.rowsLabel}>{t('homeRows.title')}</Text>}
            </Pressable>
          )}
          <Pressable
            onPress={openBrowse}
            accessibilityRole="button"
            accessibilityLabel={t('rail.discover')}
            style={({ pressed }) => [styles.profile, pressed && styles.pressed]}
          >
            <OutlineIcon name="compass" size={23} color={colors.text} />
          </Pressable>
          {profile ? (
            <Pressable
              onPress={() => router.push('/profiles')}
              accessibilityRole="button"
              accessibilityLabel={t('phone.switchProfile')}
              style={({ pressed }) => [styles.profile, pressed && styles.pressed]}
            >
              <Avatar profile={profile} size={32} round />
            </Pressable>
          ) : null}
        </View>
        {continueRow.length > 0 ? (
          <Row
            title={t('home.continueWatching')}
            tag={<SyncedCaption />}
            seeAllLabel={t('home.seeAll')}
            onSeeAll={() => setExpanded(true)}
            shape="landscape"
            items={continueRow.map((item) => {
              const note = continueNote(t, item);
              return {
                item: item.preview,
                key: item.videoId,
                ...(note ? { note } : {}),
                ...(item.progress !== undefined ? { progress: item.progress } : {}),
              };
            })}
            onPress={(entry) => {
              const item = continueRow.find((candidate) => candidate.videoId === entry.key);
              if (item) playContinue(item);
            }}
            onLongPress={(entry) => setHeld(entry.item)}
          />
        ) : null}
        {noRows ? (
          <Message
            title={t(sportsOnly ? 'home.sportsOnly' : 'home.noAddons')}
            lead={t(
              kids
                ? 'home.noKidsRowsLead'
                : allHidden
                  ? 'home.allHiddenLead'
                  : sportsOnly
                    ? 'home.sportsOnlyLead'
                    : 'home.noAddonsLead',
            )}
            // Addons are for the grown-ups: a kids profile gets the words only, as on the TV.
            {...(kids
              ? {}
              : { action: { label: t('phone.addons'), onPress: () => router.push('/addons') } })}
          />
        ) : null}
      </View>
    ),
    [
      insets.top,
      narrow,
      isFocused,
      profile,
      t,
      noRows,
      heroItem,
      heroContinue,
      continueRow,
      kids,
      allHidden,
      sportsOnly,
    ],
  );

  const onHeld = (choice: 'remove' | 'details' | 'list') => {
    const preview = held;
    setHeld(null);
    if (!preview) return;
    if (choice === 'remove') leaveContinueWatching({ metaId: preview.id, type: preview.type });
    else if (choice === 'details') openTitle(preview);
    else void (library.has(preview.id) ? library.remove(preview.id) : library.add(preview));
  };

  return (
    <>
      <FlatList
        style={styles.screen}
        data={lines}
        keyExtractor={(line) => line.key}
        ListHeaderComponent={header}
        renderItem={({ item: line, index }) =>
          line.kind === 'live' ? (
            <LiveSportRow />
          ) : line.kind === 'my-list' ? (
            <MyListRow />
          ) : (
            <HomeRow
              row={line.row}
              enabled={index <= loadUpTo}
              collect={collect}
              onFirst={onFirst}
              onEmpty={onEmpty}
              onFailed={onFailed}
            />
          )
        }
        refreshControl={refreshControl}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 10 }}
        contentContainerStyle={{ paddingBottom: space.xxl }}
        removeClippedSubviews
        initialNumToRender={4}
        windowSize={7}
      />
      <Sheet
        page={{
          brand: true,
          ...(profile ? { onProfile: () => go(() => router.push('/profiles')) } : {}),
        }}
        visible={menu === 'sections'}
        title={profile?.name ?? 'BannerTV'}
        onClose={() => openMenu(null)}
      >
        <SheetOption label="Home" selected onPress={() => openMenu(null)} />
        <SheetOption label="Search" onPress={() => go(() => router.navigate('/search'))} />
        <SheetOption label="Discover" onPress={() => go(openBrowse)} />
        {!kids && (
          <SheetOption
            label="Tonight’s picks"
            onPress={() => {
              move(0);
              changeDirection('For you');
              snapshotRows(rows.flatMap((row) => loadedRows.current.get(row.key) ?? []));
              openMenu('picks');
            }}
          />
        )}
        {!kids && releases && metadata && (
          <SheetOption
            label="New &amp; Upcoming"
            onPress={() =>
              go(() => router.push({ pathname: '/browse', params: { section: 'upcoming' } }))
            }
          />
        )}
        {!kids && sportShown && (
          <SheetOption label="Sports" onPress={() => go(() => router.navigate('/sports'))} />
        )}
        <SheetOption label="Library" onPress={() => go(() => router.navigate('/library'))} />
        {!kids && <SheetOption label="Add-ons" onPress={() => go(() => router.push('/addons'))} />}
        <SheetOption label="Settings" onPress={() => go(() => router.navigate('/settings'))} />
      </Sheet>
      <Sheet
        visible={!kids && menu === 'picks'}
        page={{ brand: true }}
        title="Tonight’s picks"
        onClose={() => openMenu(null)}
      >
        <View style={styles.pickRow}>
          <Button label={direction} onPress={() => openMenu('filters')} />
          {picks.length > 1 && (
            <Button
              label="Shuffle"
              kind="quiet"
              onPress={() =>
                move((at + 1 + Math.floor(Math.random() * (picks.length - 1))) % picks.length)
              }
            />
          )}
        </View>
        {featured ? (
          <>
            <Artwork
              style={styles.featured}
              seed={featured.id}
              src={featured.background ?? featured.poster}
            />
            <Text style={styles.pickTitle}>{featured.name}</Text>
            <Text style={styles.pickFacts}>
              {[featured.releaseInfo, featured.runtime, ...featured.genres]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <View style={styles.pickRow}>
              {featured.type === 'movie' && (
                <Button
                  label="Play"
                  kind="play"
                  onPress={() =>
                    go(() =>
                      openPlayer({
                        type: featured.type,
                        metaId: featured.id,
                        videoId: featured.id,
                        preview: featured,
                      }),
                    )
                  }
                />
              )}
              <Button label="More info" onPress={() => go(() => openTitle(featured))} />
            </View>
            <Text style={styles.moreLabel}>More to explore</Text>
            <View style={styles.continueGrid}>
              {picks
                .filter((x) => x !== featured)
                .slice(0, 6)
                .map((x) => (
                  <Tile
                    key={x.type + x.id}
                    item={x}
                    shape="poster"
                    width={(width - 2 * gutter - 2 * space.s) / 3}
                    onPress={() => go(() => openTitle(x))}
                  />
                ))}
            </View>
          </>
        ) : (
          <Text style={styles.pickFacts}>
            No matches in the loaded Home rows. Try another filter.
          </Text>
        )}
      </Sheet>
      <Sheet
        visible={!kids && menu === 'filters'}
        page={{ category: 'Home & discovery', src: pool[0]?.background }}
        title="For you"
        onClose={() => openMenu('picks')}
      >
        {directions.map((d) => (
          <SheetOption
            key={d}
            label={d}
            selected={d === direction}
            onPress={() => {
              move(0);
              changeDirection(d);
              openMenu('picks');
            }}
          />
        ))}
      </Sheet>
      <Sheet
        page={{ brand: true }}
        visible={expanded && continueRow.length > 0}
        title={t('home.continueWatching')}
        onClose={() => setExpanded(false)}
      >
        <View style={styles.continueGrid}>
          {expanded &&
            continueRow.map((item) => (
              <Tile
                key={item.videoId}
                item={item.preview}
                shape="landscape"
                width={(width - 2 * gutter - space.s) / 2}
                {...(item.progress !== undefined ? { progress: item.progress } : {})}
                {...(continueNote(t, item) ? { note: continueNote(t, item)! } : {})}
                onPress={() => {
                  setExpanded(false);
                  playContinue(item);
                }}
                onLongPress={() => {
                  setExpanded(false);
                  setHeld(item.preview);
                }}
              />
            ))}
        </View>
      </Sheet>
      <Sheet
        page={{ category: 'Home & discovery', src: held?.background ?? held?.poster }}
        visible={held !== null}
        {...(held ? { title: held.name } : {})}
        onClose={() => setHeld(null)}
      >
        {held ? (
          <>
            <SheetOption
              label={t('browsing.removeFromContinue')}
              onPress={() => onHeld('remove')}
            />
            <SheetOption label={t('home.details')} onPress={() => onHeld('details')} />
            <SheetOption
              label={library.has(held.id) ? t('browsing.removeFromList') : t('browsing.addToList')}
              onPress={() => onHeld('list')}
            />
          </>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  moreLabel: {
    ...type.heading,
    color: colors.text,
    paddingHorizontal: gutter,
    marginVertical: space.m,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, flexShrink: 1 },
  pickTitle: { marginHorizontal: gutter, ...type.title, color: colors.text, marginTop: space.m },
  pickFacts: {
    marginHorizontal: gutter,
    ...type.meta,
    color: colors.textMuted,
    marginVertical: space.s,
  },
  pickRow: {
    marginHorizontal: gutter,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
    marginVertical: space.m,
  },
  featured: { alignSelf: 'center', width: '91%', aspectRatio: 1.85, borderRadius: 16 },
  continueGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: gutter },
  screen: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: gutter,
    paddingBottom: space.s,
  },
  overArt: { position: 'absolute', top: 0, left: 0, right: 0 },
  wordmarkTv: { color: '#B796FF' },
  rowsLabel: { ...type.small, fontWeight: '700', color: colors.text },
  rowsControl: {
    width: 103,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.control,
    borderColor: colors.line,
    borderWidth: 1,
  },
  wordmark: {
    ...type.title,
    fontSize: 23,
    letterSpacing: -0.7,
    lineHeight: 28,
    color: colors.text,
    flexShrink: 1,
  },
  smallWordmark: { fontSize: 18 },
  spacer: { flexGrow: 1 },
  pressed: { backgroundColor: colors.controlPress },
  profile: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // As a row's tag.
  synced: { ...type.small, color: colors.textSubtle, flexShrink: 1 },
  rowError: { paddingHorizontal: gutter, gap: space.s, alignItems: 'flex-start' },
  rowErrorText: { ...type.body, color: colors.textMuted },
});
