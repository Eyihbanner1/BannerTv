import {
  canPersonalizeCatalog,
  catalogsFromManyAddons,
  discoverSelection,
  discoverSources,
  kidsDiscoverSources,
  resolveDiscover,
  type DiscoverSelection,
  type WatchTaste,
} from '@bannertv/core';
import { addonCollection } from '@tv/data/addons';
import { describeAddonError, typeLabel } from '@tv/data/describe';
import { isKidsProfile } from '@tv/data/profiles';
import { noteFirstPage, sportsState } from '@tv/data/sports';
import { useDiscoverPage } from '@tv/data/use-discover-page';
import { loadWatchTaste } from '@tv/data/watch-taste';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, FlatList, StyleSheet, Text, View } from 'react-native';
import { openTitle } from '../nav/routes';
import { Button } from '../ui/Button';
import { NavBar, type NavTarget } from '../ui/NavBar';
import { Sheet, SheetColumn, SheetOption } from '../ui/Sheet';
import { color, layout, px, spacing, type } from '../ui/theme';
import { Tile } from '../ui/Tile';

interface Choice {
  id: string;
  label: string;
  selection: DiscoverSelection;
}
interface Filter {
  key: 'type' | 'catalog' | 'genre';
  label: string;
  selected: string;
  options: Choice[];
}
type Back =
  | { nav: NavTarget }
  | { filter: Filter['key'] }
  | { title: string; type: string }
  | { retry: true };

export function DiscoverScreen({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const { ready: sportsReady, homeLeaveOut } = useSyncExternalStore(
    sportsState.subscribe,
    sportsState.get,
  );
  const kids = isKidsProfile();
  const sources = useMemo(() => {
    if (!collection.ready || !sportsReady) return [];
    const all = discoverSources(collection.addons).filter(
      ({ addon, catalog }) =>
        (catalog.type === 'movie' || catalog.type === 'series') && !homeLeaveOut?.(addon, catalog),
    );
    return kids ? kidsDiscoverSources(all) : all;
  }, [kids, collection, sportsReady, homeLeaveOut]);
  const [wanted, setWanted] = useState<DiscoverSelection>();
  const resolved = useMemo(() => resolveDiscover(sources, wanted), [sources, wanted]);
  const source = resolved?.source;
  const genre = resolved?.genre;
  const personalize =
    !!source &&
    !kids &&
    !source.addon.manifest.behaviorHints.adult &&
    canPersonalizeCatalog(source.catalog);
  const [taste, setTaste] = useState<WatchTaste | null>();
  useEffect(() => {
    if (!active || !personalize || taste !== undefined) return;
    let mounted = true;
    void loadWatchTaste()
      .catch(() => null)
      .then((value) => {
        if (mounted) setTaste(value);
      });
    return () => {
      mounted = false;
    };
  }, [active, personalize, taste]);
  const { pager, state, raw } = useDiscoverPage(source, genre, personalize ? taste : null, active);
  useEffect(() => {
    if (active && source && !genre && raw.items.length)
      noteFirstPage(source.addon, source.catalog, raw.items);
  }, [active, source, genre, raw.items]);
  const [panel, setPanel] = useState<Filter['key'] | null>(null);
  const [back, setBack] = useState<Back>({ nav: 'current' });
  useEffect(() => {
    if (!active || panel === null) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setPanel(null);
      return true;
    });
    return () => subscription.remove();
  }, [active, panel]);

  const filters: Filter[] = [];
  if (resolved && source) {
    filters.push(
      {
        key: 'type',
        label: t('discover.type'),
        selected: source.catalog.type,
        options: resolved.types.map((type) => ({
          id: type,
          label: typeLabel(t, type),
          selection: { type, transportUrl: '', catalogId: '' },
        })),
      },
      {
        key: 'catalog',
        label: t('discover.catalog'),
        selected: source.key,
        options: resolved.ofType.map((s) => ({
          id: s.key,
          label: catalogsFromManyAddons(resolved)
            ? `${s.catalog.name} · ${s.addon.manifest.name}`
            : s.catalog.name,
          selection: discoverSelection(s, genre),
        })),
      },
    );
    if (source.genres.length) {
      const genres = source.genreRequired ? source.genres : ['', ...source.genres];
      filters.push({
        key: 'genre',
        label: t('discover.genre'),
        selected: genre ?? '',
        options: genres.map((g) => ({
          id: g,
          label: g || t('discover.allGenres'),
          selection: discoverSelection(source, g || undefined),
        })),
      });
    }
  }
  const openFilter = filters.find((filter) => filter.key === panel);
  const inGrid = active && !openFilter;
  // The catalog can refresh or disappear while Details covers it. Once its
  // replacement settles, choose an existing control and keep that decision.
  if (inGrid && collection.ready && sportsReady) {
    const lostTitle =
      'title' in back &&
      (!source || state.status !== 'loading') &&
      !state.items.some((item) => item.id === back.title && item.type === back.type);
    const lostFilter = 'filter' in back && !filters.some((filter) => filter.key === back.filter);
    const retryFinished = 'retry' in back && (!source || state.status !== 'error');
    if (lostTitle || lostFilter || retryFinished) {
      const first = state.items[0];
      if (first) setBack({ title: first.id, type: first.type });
      else if (source && state.status === 'error') setBack({ retry: true });
      else if (source) setBack({ filter: 'catalog' });
      else setBack({ nav: 'current' });
    }
  }
  return (
    <View style={styles.screen}>
      <NavBar
        current="discover"
        active={inGrid}
        focus={'nav' in back ? back.nav : null}
        onLeave={(nav) => setBack({ nav })}
      />
      <View style={styles.filters}>
        {filters.map((filter) => (
          <Button
            key={filter.key}
            label={`${filter.label} · ${filter.options.find((option) => option.id === filter.selected)?.label ?? ''}`}
            preferred={inGrid && 'filter' in back && back.filter === filter.key}
            onPress={() => {
              setBack({ filter: filter.key });
              setPanel(filter.key);
            }}
          />
        ))}
      </View>
      <FlatList
        key={JSON.stringify([source?.key, genre])}
        data={state.items}
        extraData={inGrid && 'title' in back ? back.title : null}
        keyExtractor={(item) => item.id}
        numColumns={6}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.grid}
        renderItem={({ item, index }) => (
          <Tile
            item={item}
            shape="poster"
            preferred={
              inGrid && 'title' in back && back.title === item.id && back.type === item.type
            }
            onFocus={() => {
              if (active && index >= state.items.length - 6 && state.status === 'ready')
                pager?.loadMore();
            }}
            onPress={() => {
              setBack({ title: item.id, type: item.type });
              openTitle(item);
            }}
          />
        )}
        ListEmptyComponent={
          state.status === 'error' ? undefined : (
            <Text style={styles.note}>
              {t(
                !collection.ready || !sportsReady || (source && state.status === 'loading')
                  ? 'common.loading'
                  : source
                    ? 'discover.empty'
                    : 'discover.noCatalogs',
              )}
            </Text>
          )
        }
        ListFooterComponent={
          state.status === 'error' && source ? (
            <View style={styles.footer}>
              <Text style={styles.note}>
                {describeAddonError(t, state.error, source.addon.manifest.name)}
              </Text>
              <Button
                label={t('common.tryAgain')}
                preferred={inGrid && 'retry' in back}
                onPress={() => pager?.retry()}
              />
            </View>
          ) : state.status === 'ready' ? (
            <View style={styles.footer}>
              <Button label={t('tv.moreTitles')} onPress={() => pager?.loadMore()} />
            </View>
          ) : undefined
        }
      />
      {active && openFilter && (
        <Sheet>
          <SheetColumn title={openFilter.label}>
            {openFilter.options.map((option) => (
              <SheetOption
                key={option.id}
                label={option.label}
                selected={openFilter.selected === option.id}
                preferred={openFilter.selected === option.id}
                onPress={() => {
                  setWanted(option.selection);
                  setPanel(null);
                }}
              />
            ))}
          </SheetColumn>
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  filters: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: layout.heroLeft,
    paddingVertical: spacing.md,
  },
  grid: { paddingHorizontal: layout.heroLeft, paddingVertical: spacing.lg },
  row: { gap: layout.rowGap, marginBottom: layout.rowGap },
  note: { ...type.body, color: color.textMuted },
  footer: { alignItems: 'flex-start', gap: spacing.md, paddingBottom: px(80) },
});
