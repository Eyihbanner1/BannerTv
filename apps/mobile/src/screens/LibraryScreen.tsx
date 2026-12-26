import { useWatchTaste, loadWatchTaste } from '@tv/data/watch-taste';
import { isWatched } from '@tv/data/marks';
import { useContinueItems } from '../data/use-continue';
import { Row } from '../ui/Row';
import { playContinue, continueNote } from './HomeScreen';
import { CoverMasthead, Masthead } from '../ui/Masthead';
import { PageGlow } from '../ui/PageGlow';
import {
  watchNext,
  historyView,
  kidsTitleAllowed,
  libraryView,
  type LibraryKind,
} from '@bannertv/core';
import { useCalendar } from '@tv/data/calendar';
import { library } from '@tv/data/library';
import {
  fillLibraryCards,
  historyCard,
  historyCardsVersion,
  subscribeHistoryCards,
} from '@tv/data/library-cards';
import { playedVideos, progress } from '@tv/data/playback';
import { isKidsProfile } from '@tv/data/profiles';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { libraryWatch, type Watch } from '../data/library-watch';
import { syncForRefresh } from '../data/refresh';
import { openTitle } from '../nav/routes';
import { CalendarList } from '../ui/CalendarList';
import { Sheet, SheetOption } from '../ui/Sheet';
import { Chip } from '../ui/Chip';
import { ChipRow } from '../ui/ChipRow';
import { Grid } from '../ui/Grid';
import { Message } from '../ui/Message';
import { colors, gutter, space, type } from '../ui/theme';
import { usePullRefresh } from '../ui/use-pull-refresh';

type Show = 'list' | 'history' | 'calendar';
const KINDS: readonly LibraryKind[] = ['all', 'movie', 'series'];

// My List follows the list alone, so the tab (which stays mounted under the player) is left as
// it is while a video saves its place every 10 seconds; History follows its stores too, and the
// cards made for titles that came from Trakt. The calendar follows its own (useCalendar), and
// only while it is on show: the screen itself needs no more for it than My List does.
const listWatch = libraryWatch('list', library, []);
const historyCards = { subscribe: subscribeHistoryCards, version: historyCardsVersion };
const watches: Readonly<Record<Show, Watch>> = {
  list: listWatch,
  history: libraryWatch('history', library, [progress, playedVideos, historyCards]),
  calendar: listWatch,
};

export function LibraryScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [controls, openControls] = useState(false);
  const [expanded, setExpanded] = useState<'show' | 'kind' | null>(null);
  const closeControls = () => {
    setExpanded(null);
    openControls(false);
  };
  const [loaded, setLoaded] = useState(false);
  const [show, setShow] = useState<Show>('list');
  const [next, rank] = useState(false);
  const continuing = useContinueItems();
  const forYou = next && show === 'list' && !isKidsProfile();
  const taste = useWatchTaste(forYou);
  useEffect(() => {
    if (forYou) void loadWatchTaste().catch(() => undefined);
  }, [forYou]);
  const [kind, setKind] = useState<LibraryKind>('all');
  const version = useSyncExternalStore(watches[show].subscribe, watches[show].version);
  const calendar = useCalendar(kind, show === 'calendar');

  useEffect(() => {
    void Promise.all([library.load(), progress.load(), playedVideos.load()])
      .catch(() => undefined)
      .then(() => setLoaded(true));
  }, []);

  // Titles from Trakt arrive without artwork: it is fetched while this tab is the one on
  // show (it stays mounted behind the others).
  useFocusEffect(
    useCallback(
      () => (loaded && show !== 'calendar' ? fillLibraryCards(show) : undefined),
      [loaded, show],
    ),
  );

  const items = useMemo(() => {
    if (show === 'calendar') return [];
    const shown =
      show === 'list'
        ? libraryView(library.items(), kind, 'added')
        : historyView(progress.recent(), historyCard, kind);
    if (forYou) return watchNext(shown, taste, isWatched);
    return isKidsProfile() ? shown.filter((item) => kidsTitleAllowed(item, true)) : shown;
    // `version` stands for the stores' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, kind, version, forYou, taste]);

  // Pull to refresh brings in what other screens and Trakt have, then asks for the artwork of
  // what came. The tab's own watch above keeps that going; this one only queues it.
  const refreshControl = usePullRefresh(() =>
    syncForRefresh().then(() => {
      if (loaded && show !== 'calendar') fillLibraryCards(show)();
    }),
  );

  // The calendar fills in as titles answer: the phone scrolls, so rows may move.
  let message: string | null = null;
  if (show === 'calendar') {
    if (calendar.days.length === 0) {
      message = calendar.loading ? t('calendar.loading') : t('calendar.empty');
    }
  } else if (loaded && items.length === 0) {
    message = show === 'list' ? t('library.emptyList') : t('library.emptyHistory');
  }

  const scheduled = show === 'calendar' && calendar.days.length > 0;
  const header = (
    <View style={[styles.header, { paddingTop: show === 'calendar' ? 0 : insets.top + space.m }]}>
      {!scheduled && <PageGlow />}
      {scheduled ? null : show === 'calendar' ? (
        <CoverMasthead category="Library & sports" title={t('calendar.show')} top={insets.top} />
      ) : (
        <Masthead />
      )}
      <View style={styles.heading}>
        {show !== 'calendar' && (
          <Text style={styles.title} accessibilityRole="header">
            {t('rail.library')}
          </Text>
        )}
        <Chip label="Filters" on={kind !== 'all'} onPress={() => openControls(true)} />
      </View>

      <View style={styles.shows}>
        <Chip
          tab
          label={t('library.myList')}
          on={show === 'list'}
          onPress={() => setShow('list')}
        />
        <Chip
          tab
          label={t('library.history')}
          on={show === 'history'}
          onPress={() => setShow('history')}
        />
        <Chip
          tab
          label={t('calendar.show')}
          on={show === 'calendar'}
          onPress={() => setShow('calendar')}
        />
      </View>
      <ChipRow selected={KINDS.indexOf(kind)}>
        <Chip label={t('library.all')} on={kind === 'all'} onPress={() => setKind('all')} />
        <Chip label={t('library.films')} on={kind === 'movie'} onPress={() => setKind('movie')} />
        <Chip
          label={t('library.series')}
          on={kind === 'series'}
          onPress={() => setKind('series')}
        />
        {show === 'list' && !isKidsProfile() && (
          <Chip label="What to watch next" on={next} onPress={() => rank(!next)} />
        )}
      </ChipRow>
      {show === 'calendar' && calendar.days.length > 0 ? (
        <Text style={styles.lead}>{t('calendar.lead')}</Text>
      ) : null}
      {message ? <Message lead={message} /> : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <Sheet
        page={{ category: 'Library & sports' }}
        title="Library controls"
        visible={controls}
        onClose={closeControls}
      >
        <SheetOption
          label="Show"
          inlineDetail
          detail={t(
            show === 'list'
              ? 'library.myList'
              : show === 'history'
                ? 'library.history'
                : 'calendar.show',
          )}
          selected={expanded === 'show'}
          onPress={() => setExpanded(expanded === 'show' ? null : 'show')}
        />
        {expanded === 'show' &&
          (['list', 'history', 'calendar'] as const).map((v) => (
            <SheetOption
              key={v}
              label={t(
                v === 'list'
                  ? 'library.myList'
                  : v === 'history'
                    ? 'library.history'
                    : 'calendar.show',
              )}
              selected={show === v}
              onPress={() => {
                setShow(v);
                setExpanded(null);
              }}
            />
          ))}
        <SheetOption
          label="Type"
          inlineDetail
          detail={
            kind === 'all'
              ? 'Films and series'
              : t(kind === 'movie' ? 'library.films' : 'library.series')
          }
          selected={expanded === 'kind'}
          onPress={() => setExpanded(expanded === 'kind' ? null : 'kind')}
        />
        {expanded === 'kind' &&
          KINDS.map((v) => (
            <SheetOption
              key={v}
              label={
                v === 'all'
                  ? 'Films and series'
                  : t(v === 'movie' ? 'library.films' : 'library.series')
              }
              selected={kind === v}
              onPress={() => {
                setKind(v);
                setExpanded(null);
              }}
            />
          ))}
        <SheetOption
          label={t('library.history')}
          selected={show === 'history'}
          onPress={() => {
            setShow('history');
            setExpanded(null);
          }}
        />
        <SheetOption
          label={t('calendar.show')}
          selected={show === 'calendar'}
          onPress={() => {
            setShow('calendar');
            setExpanded(null);
          }}
        />
        <SheetOption label="Done" onPress={closeControls} />
      </Sheet>
      {show === 'calendar' ? (
        <CalendarList
          days={calendar.days}
          onPress={openTitle}
          header={
            scheduled ? (
              <CoverMasthead
                src={
                  calendar.days[0]?.entries[0]?.title.background ??
                  calendar.days[0]?.entries[0]?.title.poster
                }
                category="Library & sports"
                title={t('calendar.show')}
                top={insets.top}
              />
            ) : (
              header
            )
          }
          footer={scheduled ? header : undefined}
          onFilters={() => openControls(true)}
          refreshControl={refreshControl}
        />
      ) : (
        <Grid
          items={items}
          onPress={openTitle}
          header={header}
          refreshControl={refreshControl}
          footer={
            show === 'list' && kind === 'all' && !forYou && continuing?.length ? (
              <Row
                title={t('home.continueWatching')}
                shape="landscape"
                items={continuing.map((x) => ({
                  key: x.videoId,
                  item: x.preview,
                  note: continueNote(t, x),
                  progress: x.progress,
                }))}
                onPress={(row) => {
                  const target = continuing.find((x) => x.videoId === row.key);
                  if (target) playContinue(target);
                }}
              />
            ) : undefined
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: gutter,
  },
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingBottom: space.m, gap: space.m },
  title: {
    ...type.display,
    fontSize: 26,
    lineHeight: 32,
    color: colors.text,
    paddingHorizontal: gutter,
  },
  // With large text the three go onto a second line rather than off the screen.
  shows: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: gutter },
  lead: { ...type.meta, color: colors.textMuted, paddingHorizontal: gutter },
});
