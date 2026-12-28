import { playTrailer } from '@tv/platform/youtube';
import { library } from '@tv/data/library';
import { serviceStatus } from '@tv/data/api';
import { type ReactNode, useEffect, useSyncExternalStore, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useCalendar } from '@tv/data/calendar';
import { isWatched } from '@tv/data/marks';
import { loadWatchTaste, useWatchTaste } from '@tv/data/watch-taste';
import {
  changeSaved,
  countries,
  countriesLabel,
  initial,
  releaseModes,
  releaseSelection,
  switchMode,
  keys,
  localDay,
  order,
  platforms,
  releaseKey,
  remind,
  requestPath,
  useReleasePage,
  useReleaseSettings,
  type Release,
  type Selection,
} from '@tv/data/releases';
import { tabs, genres, periods, sorts } from '@tv/data/release-labels';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../ui/Button';
import { OutlineIcon } from '../ui/icons';
import { goBack, openTitle } from '../nav/routes';
import { Artwork } from '../ui/Artwork';
import { Chip } from '../ui/Chip';
import { ScreenHeader, PageCover } from '../ui/ScreenHeader';
import { ChipRow } from '../ui/ChipRow';
import { Sheet, SheetOption } from '../ui/Sheet';
import { colors, type, space } from '../ui/theme';

const paint = ['#361326', '#193551', '#26305a', '#123661', '#28242b', '#103999'];
type Menu = {
  title: string;
  values: Record<string, string>;
  selected: string;
  choose: (key: string) => void;
};
export function ReleaseBrowser({ upcoming, children }: { upcoming: boolean; children: ReactNode }) {
  const [expanded, expand] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 380 || fontScale > 1.05;
  const [s, set] = useState(() => initial(upcoming ? 'soon' : 'trending'));
  const modes = releaseModes(upcoming, s);
  const [prior, setPrior] = useState<string[][]>([]);
  const [retry, reload] = useState(0);
  const [message, tell] = useState('');
  const [menu, show] = useState<Menu>();
  const [focused, select] = useState<Release>();
  const { country, loaded, reminders } = useReleaseSettings();
  const today = localDay(),
    mine = s.mode === 'mine',
    calendar = useCalendar('all', mine);
  const taste = useWatchTaste(true);
  useEffect(() => {
    void loadWatchTaste().catch(() => undefined);
  }, []);
  const dates = useSyncExternalStore(
    serviceStatus.subscribe,
    () => !!serviceStatus.get().streamingDates,
  );
  const missingDates = (s.mode === 'arrivals' || s.mode === 'leaving') && !dates;
  const path =
    loaded && !mine && !missingDates ? requestPath(s, country, prior.length + 1, today) : '';
  const answer = useReleasePage(path, !!path, retry);
  const change = (patch: Partial<Selection>) => {
    setPrior([]);
    set(releaseSelection(s, patch));
    tell('');
  };
  const personal = mine ? reminders.slice() : [];
  if (mine)
    for (const day of calendar.days)
      if (day.key >= today)
        for (const e of day.entries) {
          const x: Release = {
            ...e.title,
            released: day.key,
            platforms: [],
            season: e.season,
            episode: e.episode,
          };
          if (!personal.some((r) => releaseKey(r) === releaseKey(x))) personal.push(x);
        }
  const items = mine
    ? personal.sort((a, b) => (a.released ?? '').localeCompare(b.released ?? ''))
    : order(
        (answer.data?.items ?? []).filter(
          (item) => !prior.some((keys) => keys.includes(releaseKey(item))),
        ),
        s,
        taste,
        isWatched,
      );
  const hero = items[0];
  useSyncExternalStore(library.subscribe, library.version);
  const has = (item: Release) => reminders.some((x) => releaseKey(x) === releaseKey(item));
  const canRemind = (item: Release) => has(item) || !!(item.released && item.released >= today);
  const save = (item: Release) => {
    const exists = library.has(item.id);
    select(undefined);
    void (exists ? library.remove(item.id) : library.add(item))
      .then(() => tell(exists ? 'Removed from My List' : 'Added to My List'))
      .catch(() => tell('Could not update My List.'));
  };
  const toggle = (item: Release) => {
    const removing = has(item);
    select(undefined);
    void remind(item)
      .then(() => tell(removing ? 'Reminder removed' : 'Reminder saved'))
      .catch(() => tell('Unable to save reminder. Check storage or remove an older reminder.'));
  };
  const filter = (
    title: string,
    key: 'genre' | 'min' | 'sort' | 'period' | 'year',
    values: Record<string, string>,
  ) => (
    <Chip
      label={values[s[key]] ?? title}
      on={false}
      onPress={() =>
        show({ title, values, selected: s[key], choose: (value) => change({ [key]: value }) })
      }
    />
  );
  const when = (item: Release) =>
    [
      item.released && /^\d{4}-\d{2}-\d{2}$/.test(item.released)
        ? new Date(item.released + 'T12:00:00Z').toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          })
        : item.released,
      item.season ? 'S' + item.season : undefined,
      ...item.platforms.map((k) => platforms[k]),
    ]
      .filter(Boolean)
      .join(' · ');
  const years: Record<string, string> = { '': 'Any year' };
  for (let year = new Date().getFullYear(); year >= 1900; year--) years[year] = String(year);
  const genre: Record<string, string> = { '': 'All genres' };
  for (const g of genres) genre[g] = g[0]!.toUpperCase() + g.slice(1);
  const region = (
    <Chip
      label={country}
      on={false}
      onPress={() =>
        show({
          title: 'Streaming country',
          values: Object.fromEntries(countries.map((k, i) => [k, countriesLabel[i]!])),
          selected: country,
          choose: (value) => {
            void changeSaved((x) => ({ ...x, country: value }))
              .then(() => change({}))
              .catch(() => tell('Could not save country'));
          },
        })
      }
    />
  );
  const controls =
    upcoming && !mine ? (
      <View style={styles.filters}>
        {region}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Services"
          accessibilityState={{ expanded }}
          style={[styles.disclosure, expanded && styles.active]}
          onPress={() => expand((v) => !v)}
        >
          <Text style={styles.name}>
            Services{s.services.length ? ' · ' + s.services.length : ''}
          </Text>
        </Pressable>
      </View>
    ) : null;
  const collections = s.mode === 'network';
  const cover = mine ? 'My upcoming' : s.mode === 'network' ? 'Streaming collections' : undefined;
  return (
    <>
      {cover ? (
        <ScreenHeader covered title={cover} onBack={() => change(switchMode(s, modes[0]!))} />
      ) : upcoming ? (
        <View style={[styles.sections, { paddingTop: insets.top + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.back}
            onPress={() => goBack()}
          >
            <OutlineIcon name="back" size={22} />
          </Pressable>
          <View style={styles.sectionTabs}>{children}</View>
        </View>
      ) : (
        <>
          <ScreenHeader title="Streaming" />
          {children}
        </>
      )}
      <ScrollView contentContainerStyle={styles.content}>
        {cover && (
          <>
            <View style={{ marginHorizontal: 17 }}>
              <PageCover
                title={cover}
                category="Home & discovery"
                src={mine ? (hero?.background ?? hero?.poster) : undefined}
              />
            </View>
            {mine && items.length > 0 && (
              <View style={styles.modeList}>
                {items.map((item) => (
                  <View
                    key={releaseKey(item)}
                    style={[styles.modeAction, styles.reminder]}
                    testID="upcoming-row"
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={item.name}
                      style={styles.reminderLink}
                      onPress={() => openTitle(item)}
                      onLongPress={() => select(item)}
                    >
                      <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.caption}>{when(item)}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={'Options for ' + item.name}
                      style={styles.more}
                      onPress={() => select(item)}
                    >
                      <Text style={styles.name}>•••</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
            {collections && (
              <View style={styles.modeList}>
                {modes.slice(0, 3).map((mode) => (
                  <Pressable
                    key={mode}
                    testID="collection-mode"
                    accessibilityRole="button"
                    style={styles.modeAction}
                    onPress={() => change(switchMode(s, mode))}
                  >
                    <Text style={styles.name}>{tabs[mode]}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {children}
          </>
        )}
        {upcoming && !cover && (
          <View style={[styles.heading, compact && styles.narrow]}>
            <Text accessibilityRole="header" style={styles.pageTitle}>
              New &amp; Upcoming
            </Text>
            {controls}
          </View>
        )}
        <ChipRow selected={Math.max(0, modes.indexOf(s.mode) - (collections ? 3 : 0))}>
          {modes.slice(collections ? 3 : 0).map((mode) => (
            <Chip
              key={mode}
              tab
              label={tabs[mode]}
              on={mode === s.mode}
              onPress={() => change(switchMode(s, mode))}
            />
          ))}
          <Chip
            label="Release sections"
            on={false}
            onPress={() =>
              show({
                title: 'Release sections',
                values: Object.fromEntries(modes.map((mode) => [mode, tabs[mode]])),
                selected: s.mode,
                choose: (v) => change(switchMode(s, v as Selection['mode'])),
              })
            }
          />
        </ChipRow>
        {!mine && (!upcoming || expanded) && (
          <>
            <View style={styles.services}>
              {keys.map((key, i) => {
                const selected = s.services.includes(key);
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={key}
                    style={[
                      styles.brand,
                      { backgroundColor: paint[i] },
                      selected && styles.selected,
                    ]}
                    onPress={() =>
                      change({
                        services: selected
                          ? s.services.filter((k) => k !== key)
                          : [...s.services, key],
                      })
                    }
                  >
                    <Text style={styles.name}>{platforms[key]}</Text>
                  </Pressable>
                );
              })}
            </View>
            <ChipRow selected={0}>
              {!upcoming && region}
              <Chip
                label="All services"
                on={!s.services.length}
                onPress={() => change({ services: [] })}
              />
              {s.mode !== 'returning' && s.mode !== 'network' && (
                <Chip
                  label={s.type === 'movie' ? 'Movies' : 'Series'}
                  on={false}
                  onPress={() => change({ type: s.type === 'movie' ? 'series' : 'movie' })}
                />
              )}
              {s.mode === 'soon' || s.mode === 'returning'
                ? filter('Calendar', 'period', periods)
                : filter('Release year', 'year', years)}
              {filter('Genre', 'genre', genre)}
              {filter(
                'Sort',
                'sort',
                s.mode === 'soon'
                  ? { highlights: 'Highlights', soonest: 'Date order', personal: 'For you' }
                  : s.mode === 'new'
                    ? { highlights: 'Highlights', ...sorts }
                    : sorts,
              )}
              {s.mode !== 'soon' &&
                filter('Rating', 'min', {
                  '0': 'Any rating',
                  '6': '6+',
                  '7': '7+',
                  '7.5': '7.5+',
                  '8': '8+',
                })}
              {s.mode !== 'picks' && (
                <Chip label="Unseen only" on={s.hide} onPress={() => change({ hide: !s.hide })} />
              )}
              <Chip label="Reset filters" on={false} onPress={() => change(initial(modes[0]!))} />
            </ChipRow>
          </>
        )}
        {!!message && (
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {message}
          </Text>
        )}
        {!loaded || (!mine && !missingDates && answer.pending) || (mine && calendar.loading) ? (
          <ActivityIndicator color={colors.accent} />
        ) : null}
        {missingDates && (
          <Text style={styles.message}>A streaming schedule is unavailable for these dates.</Text>
        )}
        {!mine && (answer.error || answer.data?.partial || answer.data?.unconfigured) ? (
          <View style={styles.serviceNote}>
            <Text style={styles.message}>
              {answer.data?.unconfigured
                ? 'Schedule unavailable'
                : answer.error
                  ? 'Could not load releases'
                  : 'Some services are unavailable'}
            </Text>
            <Chip label="Retry" on={false} onPress={() => reload(retry + 1)} />
          </View>
        ) : null}
        {hero && upcoming && !mine && (
          <View style={styles.hero}>
            <Artwork
              src={hero.background ?? hero.poster}
              seed={hero.id}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={['rgba(10,8,18,.8)', 'rgba(10,8,18,.16)']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
            <Text style={styles.eyebrow}>{when(hero)}</Text>
            <Text style={styles.title}>{hero.name}</Text>
            <View style={styles.heroButtons}>
              {canRemind(hero) ? (
                <Button
                  kind="play"
                  label={has(hero) ? 'Remove reminder' : 'Remind me'}
                  onPress={() => toggle(hero)}
                />
              ) : (
                <Button label="Details" kind="play" onPress={() => openTitle(hero)} />
              )}
              <Button label="Options" onPress={() => select(hero)} />
            </View>
          </View>
        )}
        {!hero &&
          loaded &&
          (mine
            ? !calendar.loading
            : answer.data && !answer.data.partial && !answer.data.unconfigured) && (
            <Text style={styles.message}>
              {mine
                ? 'Add reminders or follow a series in My List.'
                : 'No titles match these filters.'}
            </Text>
          )}
        {!mine && (
          <View style={styles.services}>
            {items.map((item) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.name}
                key={releaseKey(item)}
                onPress={() => openTitle(item)}
                onLongPress={() => select(item)}
                style={styles.tile}
              >
                <Artwork
                  seed={item.id}
                  src={
                    upcoming ? (item.background ?? item.poster) : (item.poster ?? item.background)
                  }
                  style={upcoming ? styles.still : styles.art}
                />
                <Text numberOfLines={2} style={styles.name}>
                  {item.name}
                </Text>
                <Text numberOfLines={2} style={styles.caption}>
                  {when(item)}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {!mine && (
          <View style={styles.buttons}>
            {prior.length > 0 && (
              <Chip label="Previous" on={false} onPress={() => setPrior(prior.slice(0, -1))} />
            )}
            {answer.data?.more && (
              <Chip
                label="Next"
                on={false}
                onPress={() => setPrior([...prior, items.map(releaseKey)])}
              />
            )}
          </View>
        )}
        <Sheet
          page={{ category: 'Home & discovery', src: hero?.background }}
          visible={!!menu}
          title={menu?.title ?? ''}
          onClose={() => show(undefined)}
        >
          {menu &&
            Object.entries(menu.values).map(([key, label]) => (
              <SheetOption
                key={key}
                label={label}
                selected={menu.selected === key}
                onPress={() => {
                  menu.choose(key);
                  show(undefined);
                }}
              />
            ))}
        </Sheet>
        <Sheet
          page={{ category: 'Home & discovery', src: focused?.background ?? focused?.poster }}
          visible={!!focused}
          title={focused?.name ?? ''}
          onClose={() => select(undefined)}
        >
          {focused && (
            <>
              <SheetOption
                label="Details"
                onPress={() => {
                  select(undefined);
                  openTitle(focused);
                }}
              />
              {canRemind(focused) && (
                <SheetOption
                  label={has(focused) ? 'Remove reminder' : 'Remind me'}
                  onPress={() => toggle(focused)}
                />
              )}
              <SheetOption
                label={library.has(focused.id) ? 'Remove from My List' : 'Add to My List'}
                onPress={() => save(focused)}
              />
              {focused.trailers[0] && (
                <SheetOption
                  label="Watch trailer"
                  onPress={() => {
                    const trailer = focused.trailers[0];
                    select(undefined);
                    if (trailer) void playTrailer(trailer);
                  }}
                />
              )}
            </>
          )}
        </Sheet>
      </ScrollView>
    </>
  );
}
const styles = StyleSheet.create({
  filters: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sections: { flexDirection: 'row', alignItems: 'flex-start', paddingLeft: 12, paddingBottom: 6 },
  sectionTabs: { flex: 1 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.control,
  },
  heading: {
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  pageTitle: { ...type.title, fontSize: 22, letterSpacing: -0.65, color: colors.text },
  narrow: { flexDirection: 'column', alignItems: 'flex-start' },
  still: { width: '100%', aspectRatio: 1.65, borderRadius: 10 },
  disclosure: {
    minHeight: 40,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.control,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 20,
  },
  active: { backgroundColor: colors.selected, borderColor: colors.accent },
  heroButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginTop: 6 },
  reminder: { flexDirection: 'row', alignItems: 'center', paddingRight: 0 },
  reminderLink: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54 },
  more: { width: 44, minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  modeList: { marginTop: 17 - space.m, marginHorizontal: 17, gap: 7 },
  modeAction: {
    minHeight: 54,
    justifyContent: 'center',
    paddingHorizontal: 14,
    backgroundColor: colors.surface1,
    borderRadius: 10,
  },
  content: { gap: space.m, paddingBottom: 54 },
  services: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: 16,
    justifyContent: 'space-between',
    rowGap: 10,
  },
  brand: {
    width: '31.7%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 64,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  selected: { borderColor: colors.prismTop },
  name: { ...type.label, color: colors.text },
  tile: { width: '31.7%', gap: 4 },
  art: { width: '100%', aspectRatio: 2 / 3, borderRadius: 10 },
  hero: {
    marginHorizontal: 16,
    borderRadius: 14,
    overflow: 'hidden',
    minHeight: 194,
    justifyContent: 'center',
    padding: 16,
    gap: 6,
  },
  eyebrow: { ...type.meta, color: colors.textSoft, textTransform: 'uppercase', letterSpacing: 0.7 },
  title: { ...type.title, color: colors.text },
  caption: { ...type.small, color: colors.textMuted },
  message: { ...type.body, color: colors.textMuted, marginHorizontal: 16 },
  buttons: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: space.s },
  serviceNote: { alignItems: 'center', gap: 8 },
});
