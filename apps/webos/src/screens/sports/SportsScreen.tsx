import { CoverRail } from '../../components/CoverRail';
import page from '../Screen.module.css';
import { buildDay, dayStrip, eventState, type SportsDay, type SportsGroup } from '@bannertv/core';
import {
  doesFocusableExist,
  FocusContext,
  setFocus,
  useFocusable,
} from '@noriginmedia/norigin-spatial-navigation';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { eventPlay, openSection, push } from '../../app/router';
import { useScreenFocus } from '../../app/use-screen-focus';
import { Artwork } from '../../components/Artwork';
import { Button } from '../../components/Button';
import { FixtureRow, FixtureRowPlaceholder } from '../../components/FixtureRow';
import { Pressable } from '../../components/Pressable';
import { slideTrack } from '../../components/row-track';
import { displayName, previewOf } from './EventScreen';
import { sportsStability } from '../../data/sports-stability';
import { itemSources, sportsFeed, sportsState } from '../../data/sports';
import { forgetFocus } from '../../navigation/focus-memory';
import { focusedKey } from '../../navigation/spatial';
import { useBack } from '../../navigation/use-back';
import { canSlide } from '../../platform/input-mode';
import { fixtureText, groupTitle, stripLabel } from './fixture';
import {
  useMinuteClock,
  useSportsFeed,
  useSportsMatcher,
  useViewOptions,
  useWantSports,
} from './use-sports';
import styles from './SportsScreen.module.css';

/** Focus resting this long on a day of the strip opens it; OK opens it at once. */
const DAY_REST_MS = 400;
/** Rows further than this from the focused one are drawn as empty boxes. */
const ROWS_AROUND = 3;
const TODAY_INDEX = 1;
const ROW_PREFIX = 'sports-row-';

const DAYS_KEY = 'sports-days';
const dayKey = (index: number) => `sports-day-${index}`;
const rowKey = (group: SportsGroup) => `${ROW_PREFIX}${group.key}`;

// Kept for the launch, so coming back to Sports finds the day it was on. The rows
// as last drawn, for where a match opened from them is now.
const memory = {
  dates: false,
  filter: 'all',
  day: undefined as SportsDay | undefined,
  groups: [] as readonly SportsGroup[],
};

/**
 * Where Back from a match page puts focus: on the match, wherever it is now.
 * Following or unfollowing on the page moves it into or out of the Following
 * row, and the row it was opened from may have gone with it. A match no longer
 * on the day falls back to the tile pressed, and then to the strip.
 */
function returnTile(eventKey: string, pressed: string): string | undefined {
  for (const group of memory.groups) {
    const index = group.events.findIndex((event) => event.key === eventKey);
    if (index !== -1) return `${rowKey(group)}-tile-${index}`;
  }
  return doesFocusableExist(pressed) ? pressed : undefined;
}

interface DayStripProps {
  days: readonly SportsDay[];
  day: SportsDay;
  now: number;
  onRest: (day: SportsDay) => void;
  onPick: (day: SportsDay) => void;
  /** Focus has left the strip, for the rows or the rail. */
  onLeave: () => void;
}

const DayStrip = memo(function DayStrip({
  days,
  day,
  now,
  onRest,
  onPick,
  onLeave,
}: DayStripProps) {
  const { t } = useTranslation();
  const { ref, focusKey, hasFocusedChild } = useFocusable<object, HTMLDivElement>({
    focusKey: DAYS_KEY,
    saveLastFocusedChild: false,
    trackChildren: true,
    preferredChildFocusKey: dayKey(Math.max(0, days.indexOf(day))),
  });
  useEffect(() => {
    if (!hasFocusedChild) onLeave();
  }, [hasFocusedChild, onLeave]);
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className={styles.days} role="tablist">
        {days.map((item, index) => {
          const label = stripLabel(t, item, now);
          return (
            <Pressable
              key={item}
              focusKey={dayKey(index)}
              label={label}
              className={item === day ? `${styles.day} ${styles.selected}` : styles.day}
              focusedClassName={styles.dayFocused}
              onArrowPress={(direction) => {
                // Keep Left and Right paging through dates, Down entering the matches.
                if (day !== 'live') {
                  if (direction === 'up') {
                    onLeave();
                    void setFocus('sports-fixtures');
                    return false;
                  }
                  if (direction !== 'down') return true;
                  const destination = ['sports-retry', 'sport-watch', 'sport-details'].find((key) =>
                    doesFocusableExist(key),
                  );
                  if (!destination) return true;
                  onLeave();
                  void setFocus(destination);
                  return false;
                }
                if (index <= 2 && direction === 'down' && days[index + 1]) {
                  void setFocus(dayKey(index + 1));
                  return false;
                }
                if (index > 0 && direction === 'up') {
                  void setFocus(dayKey(Math.min(2, index - 1)));
                  return false;
                }
                if (direction === 'down') {
                  const first = memory.groups[0];
                  const destination = doesFocusableExist('sports-retry')
                    ? 'sports-retry'
                    : first && rowKey(first);
                  if (!destination || !doesFocusableExist(destination)) return true;
                  onLeave();
                  void setFocus(destination);
                  return false;
                }
                if (index < 3 || (index === 3 && direction === 'left')) return true;
                const next = index + (direction === 'left' ? -1 : 1);
                if ((direction !== 'left' && direction !== 'right') || !days[next]) return true;
                void setFocus(dayKey(next));
                return false;
              }}
              onFocus={() => {
                // In the stacked Live list, focusing Today on the way to a fixture
                // must not replace the list under the remote. OK chooses a date.
                if (day !== 'live') onRest(item);
              }}
              onPress={() => onPick(item)}
            >
              {label}
            </Pressable>
          );
        })}
      </div>
    </FocusContext.Provider>
  );
});

interface GroupRowProps {
  compact: boolean;
  group: SportsGroup;
  near: boolean;
  view: ReturnType<typeof useViewOptions>;
  onFocusRow: (key: string, index?: number) => void;
}

const GroupRow = memo(function GroupRow({ compact, group, near, view, onFocusRow }: GroupRowProps) {
  const { t } = useTranslation();
  const title = groupTitle(t, group);
  const fixtures = useMemo(
    () =>
      near
        ? group.events.map((event) =>
            fixtureText(t, event, eventState(event, view), { now: view.now }),
          )
        : null,
    [near, group.events, view, t],
  );
  const key = rowKey(group);
  const onItemFocus = useCallback((index?: number) => onFocusRow(key, index), [onFocusRow, key]);
  const onItemPress = useCallback(
    (index: number) => {
      const event = group.events[index];
      if (!event) return;
      const pressed = `${key}-tile-${index}`;
      push({ name: 'event', event }, () => returnTile(event.key, pressed));
    },
    [group.events, key],
  );
  if (!near) return <FixtureRowPlaceholder title={title} />;
  return (
    <FixtureRow
      layout={compact ? 'compact' : 'wide'}
      focusKey={key}
      title={title}
      fixtures={fixtures}
      onItemFocus={onItemFocus}
      onItemPress={onItemPress}
    />
  );
});

/**
 * Sport from the installed sports addons: a day strip (Live now, Today and
 * the next days), then Following, with the matches of the teams and
 * competitions the profile follows, a row per competition for that day, in
 * priority order, the country groups, Other, and Replays (docs/PLAN.md,
 * Sports addons, Screens). Tiles are text only.
 */
export function SportsScreen() {
  const { t } = useTranslation();
  const now = useMinuteClock();
  const feed = useSportsFeed();
  const view = useViewOptions(feed.events, now);
  const days = useMemo(() => dayStrip(now), [now]);
  const today = days[TODAY_INDEX]!;
  const [picked, setDay] = useState<SportsDay | undefined>(() => memory.day);
  // Today until another day is picked; and Today again once the picked day has passed.
  const day = picked !== undefined && days.indexOf(picked) !== -1 ? picked : today;
  const [focusedRow, setFocusedRow] = useState<string>();
  const trackRef = useRef<HTMLDivElement>(null);
  const restTimer = useRef<number | undefined>(undefined);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);

  useWantSports(day);
  useSportsMatcher();
  useEffect(() => {
    memory.day = day;
  }, [day]);
  // The last sports addon was removed: Sports gives way to Home.
  useEffect(() => {
    if (sports.ready && !sports.shown) openSection('home');
  }, [sports.ready, sports.shown]);

  const [dates, setDates] = useState(() => memory.dates || day !== today);
  const [filter, setFilter] = useState(() => memory.filter);
  const switchStrip = useRef(false);
  const kinds = useMemo(
    () => Array.from(new Set(['all', ...feed.events.map((event) => event.sport)])),
    [feed.events],
  );
  const active = dates || !kinds.includes(filter) ? 'all' : filter;
  const stripKey = dates ? dayKey(Math.max(0, days.indexOf(day))) : 'sports-kind-' + active;
  const groups = useMemo(
    () =>
      buildDay(
        active === 'all' ? feed.events : feed.events.filter((event) => event.sport === active),
        day,
        view,
      ),
    [feed.events, day, view, active],
  );
  useLayoutEffect(() => {
    memory.dates = dates;
    memory.filter = filter;
    if (
      switchStrip.current ||
      (focusedKey().startsWith('sports-kind-') && !doesFocusableExist(focusedKey()))
    ) {
      switchStrip.current = false;
      void setFocus(stripKey);
    }
  }, [dates, filter, stripKey, kinds]);

  // Before the screen places focus on being shown again, which asks returnTile.
  useLayoutEffect(() => {
    memory.groups = groups;
  }, [groups]);
  const focusedIndex = Math.max(
    0,
    groups.findIndex((group) => rowKey(group) === focusedRow),
  );

  useScreenFocus(stripKey);

  const dayNow = useRef(day);
  useLayoutEffect(() => {
    dayNow.current = day;
  });
  const changeDay = useCallback((next: SportsDay) => {
    window.clearTimeout(restTimer.current);
    if (dayNow.current === next) return;
    dayNow.current = next;
    // A new day's rows start at their first tiles, at the top.
    forgetFocus(ROW_PREFIX);
    setFocusedRow(undefined);
    setDay(next);
  }, []);
  const onRest = useCallback(
    (next: SportsDay) => {
      window.clearTimeout(restTimer.current);
      restTimer.current = window.setTimeout(() => changeDay(next), DAY_REST_MS);
    },
    [changeDay],
  );
  // Only a rest on the strip opens a day: moving on into the rows keeps the day
  // they belong to, the one still marked in the strip.
  const onLeaveStrip = useCallback(() => window.clearTimeout(restTimer.current), []);
  useEffect(() => () => window.clearTimeout(restTimer.current), []);

  const [matchIndex, highlight] = useState(0);
  const onFocusRow = useCallback((key: string, index = 0) => {
    highlight(index);
    setFocusedRow(key);
    if (canSlide()) slideTrack(trackRef.current, key);
  }, []);
  // A row leaves the day when its last match ends. Like an empty row on Home, it
  // hands its place to the row now there, or the one above at the end, and focus
  // follows if it was in the row, rather than falling to the strip. Before the
  // row's tiles unregister, while focus is still on one of them.
  const drawnGroups = useRef(groups);
  useLayoutEffect(() => {
    const before = drawnGroups.current;
    drawnGroups.current = groups;
    if (focusedRow === undefined || groups.some((group) => rowKey(group) === focusedRow)) return;
    const index = before.findIndex((group) => rowKey(group) === focusedRow);
    const next = groups[Math.min(Math.max(0, index), groups.length - 1)];
    const nextKey = next ? rowKey(next) : undefined;
    const focused = focusedKey().indexOf(`${focusedRow}-tile-`) === 0;
    setFocusedRow(nextKey);
    if (focused) void setFocus(nextKey ?? stripKey);
  }, [groups, focusedRow, stripKey]);
  // Rows above the focused one can come and go as matches start and end.
  useLayoutEffect(() => {
    if (canSlide()) slideTrack(trackRef.current, focusedRow);
  }, [groups, focusedRow]);

  // Back first returns the strip to Today, then the router goes Home.
  useBack('screen', () => {
    if (!dates) {
      if (focusedKey().startsWith('sports-kind-') && active === 'all') return false;
      setFilter('all');
      forgetFocus(ROW_PREFIX);
      setFocusedRow(undefined);
      void setFocus('sports-kind-all');
      return true;
    }
    const onStrip = focusedKey().indexOf('sports-day-') === 0;
    if (onStrip && day === today) return false;
    changeDay(today);
    void setFocus(dayKey(TODAY_INDEX));
    return true;
  });

  const headline =
    groups[focusedIndex]?.events[focusedRow ? matchIndex : 0] ?? groups[focusedIndex]?.events[0];
  const picture =
    headline?.sources.find((source) => source.background)?.background ??
    headline?.sources[0]?.poster;
  const fixtures = day === 'live';
  const onFeatureArrow = (direction: string) => {
    const target =
      direction === 'up'
        ? doesFocusableExist('sports-retry')
          ? 'sports-retry'
          : stripKey
        : direction === 'down' && groups[0]
          ? rowKey(groups[0])
          : undefined;
    if (!target || !doesFocusableExist(target)) return true;
    void setFocus(target);
    return false;
  };
  const match = headline && fixtureText(t, headline, eventState(headline, view), { now: view.now });
  let body;
  if (groups.length > 0) {
    body = (
      <>
        {!fixtures && headline && match && (
          <div className={styles.feature}>
            {picture && <Artwork key={picture} src={picture} className={styles.image} />}
            <div className={styles.tint} />
            <div className={styles.headline}>
              <p>
                {match.live && <strong>{t('sports.liveNowLabel')}</strong>} {match.competition}
              </p>
              <h2>{match.lines.join(' – ')}</h2>
              <p>{[match.when, match.sources].filter(Boolean).join(' · ')}</p>
              <div className={styles.actions}>
                {match.live && itemSources(headline.sources).length > 0 && (
                  <Button
                    focusKey="sport-watch"
                    label="Watch live"
                    variant="primary"
                    onArrowPress={onFeatureArrow}
                    onPress={() => {
                      const primary = itemSources(headline.sources)[0];
                      if (!primary) return;
                      push({
                        name: 'player',
                        type: primary.type,
                        metaId: primary.id,
                        videoId: primary.id,
                        preview: previewOf(displayName(t, headline), headline, picture),
                        event: {
                          ...eventPlay(headline),
                          stability: headline.kind !== 'replay' && sportsStability.get(),
                        },
                      });
                    }}
                  />
                )}
                <Button
                  focusKey="sport-details"
                  label="Details"
                  onArrowPress={onFeatureArrow}
                  onPress={() => push({ name: 'event', event: headline })}
                />
              </div>
            </div>
          </div>
        )}
        <div className={styles.rows}>
          <div ref={trackRef} className={styles.track}>
            {groups.map((group, index) => (
              // A new day's rows are new rows, even for a competition on both days:
              // they start at their first tiles.
              <GroupRow
                compact={fixtures}
                key={`${day}|${group.key}`}
                group={group}
                near={Math.abs(index - focusedIndex) <= ROWS_AROUND}
                view={view}
                onFocusRow={onFocusRow}
              />
            ))}
          </div>
        </div>
      </>
    );
  } else if (feed.loading || !sports.ready) {
    body = <p className={styles.message}>{t('sports.loading')}</p>;
  } else if (feed.failed.length === 0) {
    body = (
      <p className={styles.message}>
        {day === 'live' ? t('sports.nothingLive') : t('sports.nothingOnDay')}
      </p>
    );
  }

  return (
    <div
      className={styles.screen}
      data-fixtures={fixtures || undefined}
      data-notice={!!(feed.failed.length || feed.more) || undefined}
    >
      {fixtures && (
        <div className={page.sideCover}>
          <CoverRail />
          {picture && <Artwork key={picture} src={picture} className={styles.fixtureArt} />}
          <small>Library &amp; sports</small>Fixtures &amp; reminders
          {match && (
            <p className={styles.fixtureStatus}>
              {[match.competition, match.lines.join(' – '), match.when, match.sources]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>
      )}
      {!fixtures && (
        <div className={styles.switchStrip}>
          <Button
            focusKey="sports-fixtures"
            label={dates ? 'Sports' : 'Fixtures'}
            onArrowPress={(dir) => {
              if (dir === 'down') void setFocus(stripKey);
              return false;
            }}
            onPress={() => {
              switchStrip.current = true;
              changeDay(today);
              forgetFocus(ROW_PREFIX);
              setFocusedRow(undefined);
              setFilter('all');
              setDates(!dates);
            }}
          />
        </div>
      )}
      <div className={styles.header}>
        <h1 className={styles.title}>{t('rail.sports')}</h1>
        {dates ? (
          <DayStrip
            days={days}
            day={day}
            now={view.now}
            onRest={onRest}
            onPick={changeDay}
            onLeave={onLeaveStrip}
          />
        ) : (
          <div className={styles.categories} role="tablist">
            {kinds.map((kind, i) => {
              const label =
                kind === 'mma'
                  ? 'MMA'
                  : kind.replace(
                      /(^|-)([a-z])/g,
                      (_, dash: string, c: string) => (dash ? ' ' : '') + c.toUpperCase(),
                    );
              return (
                <Pressable
                  key={kind}
                  focusKey={'sports-kind-' + kind}
                  label={label}
                  className={active === kind ? styles.day + ' ' + styles.selected : styles.day}
                  focusedClassName={styles.dayFocused}
                  onFocus={({ node }) => {
                    const box = node.parentElement;
                    if (!box) return;
                    const start = node.offsetLeft,
                      end = start + node.offsetWidth;
                    if (start < box.scrollLeft) box.scrollLeft = start;
                    else if (end > box.scrollLeft + box.clientWidth)
                      box.scrollLeft = end - box.clientWidth;
                  }}
                  onArrowPress={(dir) => {
                    if (dir === 'up') {
                      void setFocus('sports-fixtures');
                      return false;
                    }
                    if (dir === 'down') {
                      const key = ['sports-retry', 'sport-watch', 'sport-details'].find((k) =>
                        doesFocusableExist(k),
                      );
                      if (key) void setFocus(key);
                      return false;
                    }
                    if (dir === 'left' && !i) return true;
                    const next = kinds[i + (dir === 'left' ? -1 : 1)];
                    if (next) void setFocus('sports-kind-' + next);
                    return false;
                  }}
                  onPress={() => {
                    if (active === kind) return;
                    forgetFocus(ROW_PREFIX);
                    setFocusedRow(undefined);
                    setFilter(kind);
                  }}
                >
                  {label}
                </Pressable>
              );
            })}
          </div>
        )}
        {feed.failed.length > 0 && (
          <div className={styles.problem}>
            <p className={styles.problemText}>
              {t('sports.failed', { names: feed.failed.join(t('common.listSeparator')) })}
            </p>
            <Button
              focusKey="sports-retry"
              label={t('common.tryAgain')}
              onPress={() => sportsFeed.retry()}
            />
          </div>
        )}
        {feed.more && groups.length > 0 && <p className={styles.note}>{t('sports.more')}</p>}
      </div>
      {body}
      {groups.length > 0 && feed.loading && (
        <p className={styles.loadingMore}>{t('sports.loadingMore')}</p>
      )}
    </div>
  );
}
