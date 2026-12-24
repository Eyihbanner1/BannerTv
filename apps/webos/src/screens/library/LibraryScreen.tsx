import {
  watchNext,
  type WatchTaste,
  historyView,
  kidsTitleAllowed,
  type LibraryKind,
  type LibrarySort,
  libraryView,
  type PagerState,
} from '@bannertv/core';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { useTitleEnrichment } from '../../data/title-enrichment';
import { useWatchTaste } from '../../data/watch-taste';
import { isWatched } from '../../data/marks';
import { useScreenFocus } from '../../app/use-screen-focus';
import type { MenuOption } from '../../components/Menu';
import { Picker } from '../../components/Picker';
import { useCalendar } from '../../data/calendar';
import { library, watchedSet } from '../../data/library';
import {
  fillLibraryCards,
  historyCard,
  historyCardsVersion,
  subscribeHistoryCards,
} from '../../data/library-cards';
import { playedVideos, progress } from '../../data/playback';
import { isKidsProfile } from '../../data/profiles';
import { PosterGrid } from '../discover/PosterGrid';
import { openDetails } from '../home/Hero';
import { CalendarList } from './CalendarList';
import discover from '../discover/DiscoverScreen.module.css';

type LibraryShow = 'list' | 'history' | 'calendar' | 'next';

interface LibraryChoice {
  show: LibraryShow;
  kind: LibraryKind;
  sort: LibrarySort;
}

// Kept for the run, so the Library opens as it was left.
let lastChoice: LibraryChoice = { show: 'list', kind: 'all', sort: 'added' };

const subscribeAll = (listener: () => void) => {
  const undo = [
    library.subscribe(listener),
    watchedSet.subscribe(listener),
    progress.subscribe(listener),
    playedVideos.subscribe(listener),
    subscribeHistoryCards(listener),
  ];
  return () => undo.forEach((stop) => stop());
};
const versions = () =>
  `${watchedSet.version()}:${library.version()}:${progress.version()}:${playedVideos.version()}:${historyCardsVersion()}`;

/**
 * The Library: My List (saved with the button on a title's page, and synced
 * with a Trakt watchlist) and History (everything this profile played), as
 * a grid of posters, by kind, in the chosen order; and the Calendar, the
 * next episodes of the series it follows and the films on its list, by day.
 */
export function LibraryScreen() {
  const { t } = useTranslation();
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: 'library-controls',
    preferredChildFocusKey: 'library-show',
    saveLastFocusedChild: false,
  });
  const [choice, setChoice] = useState(lastChoice);
  const [loaded, setLoaded] = useState(false);
  const version = useSyncExternalStore(subscribeAll, versions);
  const showCalendar = choice.show === 'calendar';
  const calendar = useCalendar(choice.kind, showCalendar);

  useEffect(() => {
    let live = true;
    void Promise.all([library.load(), progress.load(), playedVideos.load(), watchedSet.load()])
      .catch(() => undefined)
      .then(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);

  // Titles from Trakt arrive without artwork: it is fetched while they are on show.
  const show = choice.show;
  useEffect(
    () =>
      loaded && show !== 'calendar' ? fillLibraryCards(show === 'next' ? 'list' : show) : undefined,
    [loaded, show],
  );

  const kids = isKidsProfile();
  const choosing = choice.show === 'next' && !kids;
  const live = useWatchTaste(loaded && choosing);
  // Hold the ranking while moving through the grid. Removed and newly watched
  // titles still drop out on Back, even if the metadata finishes in the meantime.
  const [fixed, setFixed] = useState<WatchTaste | null>();
  const taste = fixed === undefined ? live : fixed;
  const onGridFocus = () => {
    if (choosing && live && fixed === undefined) setFixed(live);
  };
  const items = useMemo(() => {
    if (choice.show === 'calendar') return [];
    if (choosing)
      return watchNext(
        libraryView(library.items(), choice.kind, 'added'),
        taste
          ? { ...taste, seen: live?.seen ?? taste.seen, feedback: live?.feedback ?? taste.feedback }
          : null,
        isWatched,
      );
    const shown =
      choice.show === 'list'
        ? libraryView(library.items(), choice.kind, choice.sort)
        : historyView(progress.recent(), historyCard, choice.kind);
    // Titles that say they are not for children stay out of a kids profile's
    // Library; the rest open on Details, which checks them.
    return isKidsProfile() ? shown.filter((item) => kidsTitleAllowed(item, true)) : shown;
    // `version` changes with any of the stores read here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice, version, choosing, taste, live]);
  useTitleEnrichment(
    'library',
    loaded && !kids && (choosing || show === 'list') && items.length > 0,
    items,
  );
  const state: PagerState = { items, status: 'done' };
  // The calendar is drawn once every followed title has answered, so its rows
  // do not move under the remote.
  const calendarReady = showCalendar && !calendar.loading;
  const hasRows = showCalendar ? calendarReady && calendar.days.length > 0 : items.length > 0;
  // The grid picks its remembered tile, or the nearest one drawn. A tile
  // remembered from before a title left the list falls back to the grid.
  useScreenFocus(
    hasRows ? (showCalendar ? 'library-calendar' : 'discover-grid') : 'library-show',
    loaded && (!showCalendar || calendarReady),
    true,
  );

  const choose = (change: Partial<LibraryChoice>) => {
    setFixed(undefined);
    lastChoice = { ...choice, ...change };
    setChoice(lastChoice);
  };

  const showOptions: MenuOption[] = [
    { value: 'list', label: t('library.myList') },
    { value: 'history', label: t('library.history') },
    { value: 'calendar', label: t('calendar.show') },
    ...(!kids ? [{ value: 'next', label: t('library.next') }] : []),
  ];
  const kindOptions: MenuOption[] = [
    { value: 'all', label: t('library.all') },
    { value: 'movie', label: t('library.films') },
    { value: 'series', label: t('library.series') },
  ];
  const sortOptions: MenuOption[] = [
    { value: 'added', label: t('library.sortAdded') },
    { value: 'name', label: t('library.sortName') },
    { value: 'year', label: t('library.sortYear') },
  ];

  return (
    <div className={discover.screen}>
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className={discover.header}>
          <h1 className={discover.title}>{t('rail.library')}</h1>
          <div className={discover.pickers}>
            <Picker
              focusKey="library-show"
              label={t('library.show')}
              options={showOptions}
              value={choice.show}
              onChange={(show) => choose({ show: show as LibraryShow })}
            />
            <Picker
              focusKey="library-kind"
              label={t('library.kind')}
              options={kindOptions}
              value={choice.kind}
              onChange={(kind) => choose({ kind: kind as LibraryKind })}
            />
            {choice.show === 'list' && (
              <Picker
                focusKey="library-sort"
                label={t('library.sort')}
                options={sortOptions}
                value={choice.sort}
                onChange={(sort) => choose({ sort: sort as LibrarySort })}
              />
            )}
          </div>
          {!kids && (show === 'list' || choosing) && (
            <Button
              focusKey="library-next"
              label={t(choosing ? 'library.myList' : 'library.next')}
              onPress={() => choose({ show: choosing ? 'list' : 'next' })}
            />
          )}
        </div>
      </FocusContext.Provider>
      {loaded && showCalendar && !calendarReady && (
        <p className={discover.message}>{t('calendar.loading')}</p>
      )}
      {calendarReady && calendar.days.length === 0 && (
        <p className={discover.message}>{t('calendar.empty')}</p>
      )}
      {calendarReady && calendar.days.length > 0 && (
        <CalendarList
          key={choice.kind}
          focusKey="library-calendar"
          days={calendar.days}
          onPress={openDetails}
        />
      )}
      {loaded && !showCalendar && (
        <PosterGrid
          key={`${choice.show}|${choice.kind}|${choice.sort}`}
          memoryKey={`library:${choice.show}:${choice.kind}:${choice.sort}`}
          state={state}
          errorMessage=""
          emptyMessage={
            choosing
              ? t('library.emptyNext')
              : choice.show === 'list'
                ? t('library.emptyList')
                : t('library.emptyHistory')
          }
          onLoadMore={() => undefined}
          onRetry={() => undefined}
          onPress={openDetails}
          onFocusTile={onGridFocus}
        />
      )}
    </div>
  );
}
