import { CoverRail } from '../../components/CoverRail';
import sectionStyles from '../Screen.module.css';
import { genres, periods, sorts, tabs } from '../../data/release-labels';
import { discoverSources } from '@bannertv/core';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useScreenActive } from '../../app/screen-slot';
import { useScreenFocus } from '../../app/use-screen-focus';
import { Artwork } from '../../components/Artwork';
import { Menu, type MenuOption } from '../../components/Menu';
import { Pressable } from '../../components/Pressable';
import { addonCollection } from '../../data/addons';
import { serviceStatus } from '../../data/api';
import { useCalendar } from '../../data/calendar';
import { library, watchedSet } from '../../data/library';
import { isKidsProfile } from '../../data/profiles';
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
  type Mode,
  type Platform,
  type Release,
  type Selection,
} from '../../data/releases';
import { useTmdbOn } from '../../data/tmdb';
import { useDiscoverPage } from '../../data/use-discover-page';
import { useWatchTaste } from '../../data/watch-taste';
import { playTrailer } from '../../platform/youtube';
import { openDetails } from '../home/Hero';
import styles from './ReleaseScreen.module.css';

function dayName(value?: string) {
  if (!value) return '';
  const d = new Date(value + 'T12:00:00');
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function servicesOf(x: Release) {
  return x.eventPlatform
    ? platforms[x.eventPlatform]
    : x.platforms.map((k) => platforms[k]).join(' · ');
}
function caption(x: Release) {
  const episode = x.season ? 'S' + x.season + (x.episode ? ' E' + x.episode : '') : '';
  return [x.note, episode, dayName(x.released)].filter(Boolean).join(' · ');
}
function useToday() {
  const [today, set] = useState(() => localDay());
  useEffect(() => {
    const timer = window.setInterval(() => set(localDay()), 60000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

// Inform without taking focus from the viewer. App only mounts this on Home.
export function ReleaseNotice() {
  if (isKidsProfile()) return null;
  return <Notices />;
}
function Notices() {
  const { reminders, notified } = useReleaseSettings();
  const date = useToday();
  const due = reminders.find(
    (item) => item.released && item.released <= date && !notified.includes(releaseKey(item)),
  );
  const [shown, set] = useState<Release>();
  useEffect(() => {
    if (!due) return;
    const start = window.setTimeout(() => {
      if (!document.hidden) set(due);
    }, 1100);
    const end = window.setTimeout(() => {
      set(undefined);
      if (!document.hidden)
        void changeSaved((prev) => ({
          ...prev,
          notified: prev.notified.concat(releaseKey(due)).slice(-100),
        })).catch(() => undefined);
    }, 12500);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
    };
  }, [due]);
  if (!shown) return null;
  return (
    <div role="status" className={styles.notice}>
      <b>New &amp; Upcoming · Reminder</b>
      <h2>{shown.name}</h2>
      <span>{caption(shown)} · See My upcoming</span>
    </div>
  );
}

type Dialog = {
  key: string;
  title: string;
  options: MenuOption[];
  selected?: string;
  choose: (value: string) => void;
};
interface Props {
  upcoming: boolean;
  visit: number;
}
interface Browse {
  selection: Selection;
  prior?: string[][];
  page: number;
  offset: number;
  index: number;
}
const visits = new Map<number, Browse>();
const batch = 6;
export function ReleaseScreen(props: Props) {
  if (isKidsProfile()) return null;
  return <Browser {...props} />;
}
function Browser({ upcoming, visit }: Props) {
  const active = useScreenActive();
  const enabled = useTmdbOn();
  const configured = useSyncExternalStore(
    serviceStatus.subscribe,
    () => !!serviceStatus.get().streamingDates,
  );
  const { country, reminders, loaded } = useReleaseSettings();
  const today = useToday();
  const [browse, set] = useState<Browse>(
    () =>
      visits.get(visit) ?? {
        selection: initial(upcoming ? 'soon' : 'trending'),
        page: 1,
        offset: 0,
        index: 0,
      },
  );
  const { selection: s, page, offset, index } = browse;
  const [retry, refresh] = useState(0);
  const [dialog, open] = useState<Dialog>();
  const [message, tell] = useState('');
  const [focusCard, move] = useState(false);
  const mine = s.mode === 'mine',
    calendarMode = s.mode === 'returning' || s.mode === 'soon',
    timed = s.mode === 'leaving' || s.mode === 'arrivals';
  const network = s.mode === 'network';
  const one = s.services.length === 1 ? s.services[0] : undefined;
  const selected = one
    ? platforms[one]
    : s.services.length > 1
      ? s.services.length + ' services'
      : 'All services';
  const title = mine ? 'My upcoming' : one ? selected : upcoming ? 'New & Upcoming' : 'Streaming';
  const taste = useWatchTaste(active);
  useSyncExternalStore(library.subscribe, library.version);
  useSyncExternalStore(watchedSet.subscribe, watchedSet.version);
  const calendar = useCalendar('all', active && mine);
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const source = useMemo(() => {
    if (configured || !timed) return;
    const choices = discoverSources(collection.addons).filter(
      (x) => x.catalog.type === s.type && !x.addon.manifest.behaviorHints.adult && !x.genreRequired,
    );
    return choices.find((x) => {
      const name = x.catalog.name + ' ' + x.catalog.id;
      if (
        !(
          s.mode === 'leaving'
            ? /leaving|expiring|last.chance/i
            : /streaming.premieres|coming.soon/i
        ).test(name)
      )
        return false;
      return (
        !s.services.length ||
        s.services.some((key) => name.toLowerCase().includes(platforms[key].toLowerCase()))
      );
    });
  }, [configured, timed, collection, s]);
  const addon = useDiscoverPage(source, undefined, null, active && !!source);
  const useAddon = !!source && !configured && timed;
  const path =
    mine || useAddon || !loaded || !enabled || (!configured && timed)
      ? ''
      : requestPath(s, country, page, today);
  const answer = useReleasePage(path, active, retry);
  const saving = (x: Release) => reminders.some((r) => releaseKey(x) === releaseKey(r));
  const personal = useMemo(() => {
    const all = reminders.slice();
    for (const d of calendar.days)
      if (d.key >= today)
        for (const e of d.entries) {
          const item: Release = {
            ...e.title,
            released: d.key,
            platforms: [],
            season: e.season,
            episode: e.episode,
            note: e.atHome ? 'At home' : undefined,
          };
          if (!all.some((x) => releaseKey(x) === releaseKey(item))) all.push(item);
        }
    return all.sort(
      (a, b) =>
        Number((a.released ?? '') < today) - Number((b.released ?? '') < today) ||
        (a.released ?? '').localeCompare(b.released ?? ''),
    );
  }, [calendar.days, reminders, today]);
  const records = mine
    ? personal
    : useAddon
      ? addon.state.items.map((x): Release => ({
          ...x,
          released: undefined,
          platforms: [],
          note: source?.catalog.name,
        }))
      : (answer.data?.items ?? []);
  const earlier = new Set<string>();
  for (const keys of browse.prior ?? []) for (const key of keys) earlier.add(key);
  const items = mine
    ? records
    : order(
        records.filter((item) => !earlier.has(releaseKey(item))),
        s,
        taste,
        (id) => watchedSet.has(id),
      );
  const busy = mine
    ? calendar.loading
    : useAddon
      ? addon.state.status === 'loading'
      : !!path && answer.pending;
  const error = useAddon ? addon.state.status === 'error' : answer.error;
  const unavailable = timed && !configured && !useAddon;
  const start = Math.min(offset, Math.floor(Math.max(0, items.length - 1) / batch) * batch);
  const cards = items.slice(start, start + batch);
  const featured = cards[index] ?? cards[0];
  const previous = start > 0 || page > 1;
  const next =
    start + batch < items.length ||
    (useAddon ? addon.state.status === 'ready' : !mine && answer.data?.more);
  const modes = releaseModes(upcoming, s);
  const change = (patch: Partial<Selection>) => {
    tell('');
    set({ selection: releaseSelection(s, patch), page: 1, index: 0, offset: 0 });
  };
  const section = (mode: Mode) => change(switchMode(s, mode));
  const platform = (key?: Platform) => {
    const services = key
      ? s.services.includes(key)
        ? s.services.filter((k) => k !== key)
        : s.services.concat(key)
      : [];
    change({ services });
  };
  function turn(dir: 1 | -1) {
    if ((dir === 1 && !next) || (dir === -1 && !previous)) return;
    move(true);
    if (dir === 1 && start + batch >= items.length) {
      if (useAddon) {
        addon.pager?.loadMore();
        set({ ...browse, offset: start + batch, index: 0 });
      } else
        set({
          ...browse,
          prior: [...(browse.prior ?? []), items.map(releaseKey)],
          page: page + 1,
          offset: 0,
          index: 0,
        });
    } else if (dir === -1 && start === 0)
      set({
        ...browse,
        prior: browse.prior?.slice(0, -1),
        page: page - 1,
        index: 0,
        offset: Number.MAX_SAFE_INTEGER,
      });
    else set({ ...browse, index: 0, offset: start + dir * batch });
  }
  useEffect(() => {
    visits.set(visit, browse);
    if (visits.size > 8) visits.delete(visits.keys().next().value!);
  }, [browse, visit]);
  useEffect(() => {
    if (!active || !focusCard || busy) return;
    const frame = window.requestAnimationFrame(() => {
      move(false);
      void setFocus(featured ? 'release-card-0' : 'release-mode-' + s.mode);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, focusCard, busy, featured, s.mode]);
  useScreenFocus('release-mode-' + s.mode, loaded, true);
  function show(item: Release, n: number) {
    const saved = saving(item);
    const options: MenuOption[] = [
      {
        value: 'view',
        label: 'View details',
        detail: item.type === 'series' ? 'Series and episodes' : 'Movie',
      },
    ];
    if (saved || (item.released && item.released >= today)) {
      options.push({
        value: 'remind',
        label: saved ? 'Remove reminder' : 'Remind me',
        detail: caption(item),
      });
    }
    options.push({
      value: 'list',
      label: library.has(item.id) ? 'Remove from My List' : 'Add to My List',
    });
    if (item.trailers[0]) options.push({ value: 'trailer', label: 'Watch trailer' });
    open({
      key: 'release-card-' + n,
      title: item.name,
      options,
      choose: (value) => {
        if (value === 'view') openDetails(item);
        if (value === 'list') {
          const already = library.has(item.id);
          void (already ? library.remove(item.id) : library.add(item))
            .then(() => tell(already ? 'Removed from My List' : 'Added to My List'))
            .catch(() => tell('Could not update My List.'));
        }
        if (value === 'trailer' && item.trailers[0])
          void playTrailer(item.trailers[0]).catch(() => tell('Trailer unavailable on this TV.'));
        if (value === 'remind')
          void remind(item)
            .then(() =>
              tell(saved ? 'Reminder removed' : 'Reminder saved for ' + dayName(item.released)),
            )
            .catch(() => tell('Could not save. Check storage or remove an older reminder.'));
      },
    });
  }
  function chip(key: string, label: string, onPress: () => void, picked = false, sub?: string) {
    return (
      <Pressable
        key={key}
        focusKey={'release-' + key}
        label={label}
        onPress={onPress}
        onArrowPress={(direction) => {
          if (!network && !mine && key === 'mode-' + s.mode && direction === 'down') {
            void setFocus('release-all');
            return false;
          }
          return true;
        }}
        className={styles.chip + (picked ? ' ' + styles.selected : '')}
        focusedClassName={styles.focus}
      >
        {sub && <small>{sub}</small>}
        {label}
      </Pressable>
    );
  }
  // Both the shortcut strip and grouped filters use exactly the options available
  // for this catalogue, including listings where the provider controls sorting.
  const fields: { summary: MenuOption; pick: () => void }[] = [];
  function menu(
    key: string,
    label: string,
    values: Record<string, string>,
    value: string,
    choose: (value: string) => void,
  ) {
    const pick = () =>
      open({
        key: 'release-' + key,
        title: label,
        selected: value,
        options: (key === 'year'
          ? Object.keys(values).sort((a, b) =>
              !a ? -1 : !b ? 1 : b.length - a.length || b.localeCompare(a),
            )
          : Object.keys(values)
        ).map((k) => ({ label: values[k]!, value: k })),
        choose,
      });
    const detail = values[value] ?? value;
    fields.push({ summary: { value: key, label, detail }, pick });
    return chip(key, detail, pick, false, label);
  }
  function filterMenu() {
    open({
      key: 'release-filters',
      title: 'Filters & order',
      options: [
        ...fields.map((f) => f.summary),
        ...(s.mode === 'picks'
          ? []
          : [
              {
                label: 'Watch history',
                value: 'watched',
                detail: s.hide ? 'Unseen only' : 'Show all',
              },
            ]),
        { label: 'Reset filters', value: 'reset' },
      ],
      choose: (key) => {
        if (key === 'reset') change(initial(upcoming ? 'soon' : 'trending'));
        else if (key === 'watched') change({ hide: !s.hide });
        else fields.find((f) => f.summary.value === key)?.pick();
      },
    });
  }
  function serviceMenu() {
    open({
      key: 'release-providers',
      title: 'Streaming filters',
      options: [
        ...keys.map((key) => ({
          value: key,
          label: platforms[key],
          detail: s.services.includes(key) ? 'Selected' : '',
        })),
        { value: 'all', label: 'All services', detail: 'Reset' },
        { value: 'filters', label: 'Genre, year & rating', detail: '›' },
      ],
      choose: (value) => {
        if (value === 'filters') filterMenu();
        else platform(value === 'all' ? undefined : (value as Platform));
      },
    });
  }
  const year = today.slice(0, 4);
  const years: Record<string, string> = {
    '': 'Any year',
    [Number(year) - 1 + '-' + year]: 'Last 2 years',
  };
  for (let i = 0; i < 20; i++) years[String(Number(year) - i)] = String(Number(year) - i);
  const category: Record<string, string> = { '': 'All genres' };
  for (const g of genres) category[g] = g[0]!.toUpperCase() + g.slice(1);
  const note =
    message ||
    (error
      ? 'Connection interrupted. Try again.'
      : answer.data?.partial
        ? 'Some titles could not load.'
        : mine
          ? 'From your reminders, My List and watched series'
          : useAddon
            ? 'Listed by ' + source?.addon.manifest.name
            : unavailable
              ? 'No schedule connected'
              : timed
                ? 'Streaming dates from Watchmode'
                : network
                  ? 'Shows by original network. Availability varies by region.'
                  : calendarMode
                    ? 'Premiere dates may differ from streaming dates.'
                    : s.mode === 'picks'
                      ? 'Based on what this profile watches and likes.'
                      : 'Subscription and ad-supported listings');
  const empty = mine
    ? 'Add reminders or follow a series in My List.'
    : !enabled
      ? 'Turn on TMDB in Settings to browse releases.'
      : unavailable
        ? 'No confirmed ' +
          (s.mode === 'leaving' ? 'departure' : 'streaming') +
          ' dates. Connect a schedule source or install a compatible catalogue.'
        : busy
          ? 'Loading titles…'
          : error
            ? 'This catalogue could not load.'
            : s.mode === 'soon' && s.services.length
              ? 'No confirmed premieres here. Choose All services to see general dates.'
              : 'No matches here. Try another page or change filters.';

  return (
    <section
      className={styles.screen}
      data-mode={upcoming ? 'upcoming' : 'streaming'}
      data-collection={network || mine || undefined}
      data-network={network || undefined}
      data-personal={mine || undefined}
      aria-label={upcoming ? 'New & Upcoming' : 'Streaming'}
    >
      {(network || mine) && (
        <div className={sectionStyles.sideCover}>
          <CoverRail />
          <small>Home &amp; discovery</small>
          {mine ? 'My upcoming' : 'Streaming collections'}
        </div>
      )}
      {featured?.background && (
        <Artwork key={featured.background} src={featured.background} className={styles.back} />
      )}
      <div className={styles.shade} />
      <div className={styles.inner}>
        <div
          className={styles.header}
          data-browse={(!network && !mine && !upcoming && !one) || undefined}
        >
          <h1>{title === 'Streaming' ? 'Streaming services' : title}</h1>
          <div className={styles.flex}>
            {!mine && chip('providers', selected, serviceMenu)}
            {!mine && chip('filters', 'Filters', filterMenu)}
            {!mine &&
              chip('country', country, () =>
                open({
                  key: 'release-country',
                  title: 'Streaming country',
                  selected: country,
                  options: countries.map((k, i) => ({
                    value: k,
                    label: countriesLabel[i]!,
                    detail: k,
                  })),
                  choose: (c) => {
                    void changeSaved((x) => ({ ...x, country: c }))
                      .then(() => change({}))
                      .catch(() => tell('Could not save the country.'));
                  },
                }),
              )}
            {chip('sections', 'Release sections', () =>
              open({
                key: 'release-sections',
                title: 'Release sections',
                selected: s.mode,
                options: modes.map((value) => ({ value, label: tabs[value] })),
                choose: (value) => section(value as Mode),
              }),
            )}
            {chip('reset', 'Reset filters', () =>
              change({ ...initial(upcoming ? 'soon' : 'trending') }),
            )}
          </div>
        </div>
        <div className={styles.tabs}>
          {modes.map((m) => chip('mode-' + m, tabs[m], () => section(m), s.mode === m))}
        </div>
        {!mine && (
          <div className={styles.brands}>
            {chip('all', 'All services', () => platform(), !s.services.length)}
            {keys.map((k) =>
              chip('service-' + k, platforms[k], () => platform(k), s.services.includes(k)),
            )}
          </div>
        )}
        {!mine && (
          <div className={styles.filters}>
            {!network &&
              s.mode !== 'returning' &&
              menu('type', 'Type', { movie: 'Movies', series: 'Series' }, s.type, (type) =>
                change({ type: type === 'movie' ? 'movie' : 'series' }),
              )}
            {calendarMode &&
              menu('period', 'Calendar', periods, s.period, (period) => change({ period }))}
            {!useAddon && (
              <>
                {menu('genre', 'Genre', category, s.genre, (genre) => change({ genre }))}
                {!calendarMode &&
                  menu('year', 'Release year', years, s.year, (year) => change({ year }))}
                {s.mode !== 'soon' &&
                  menu(
                    'min',
                    'TMDB rating',
                    { '0': 'Any rating', '6': '6+', '7': '7+', '7.5': '7.5+', '8': '8+' },
                    s.min,
                    (min) => change({ min }),
                  )}
                {s.mode === 'soon' &&
                  menu(
                    'sort',
                    'Sort',
                    { highlights: 'Highlights', soonest: 'Earliest first', personal: 'For you' },
                    s.sort,
                    (sort) => change({ sort }),
                  )}
                {!calendarMode &&
                  s.mode !== 'picks' &&
                  !timed &&
                  menu(
                    'sort',
                    'Sort',
                    s.mode === 'new' ? { highlights: 'Highlights', ...sorts } : sorts,
                    s.sort,
                    (sort) => change({ sort }),
                  )}
              </>
            )}
            {s.mode !== 'picks' &&
              chip(
                'watched',
                s.hide ? 'Unseen only' : 'Show all',
                () => change({ hide: !s.hide }),
                s.hide,
                'Watch history',
              )}
          </div>
        )}
        <div className={styles.summary}>
          {featured ? (
            <>
              <div className={styles.meta}>
                {[
                  caption(featured),
                  featured.rating ? '★ ' + featured.rating + ' TMDB' : '',
                  featured.genres.slice(0, 2).join(' · '),
                  servicesOf(featured),
                ]
                  .filter(Boolean)
                  .join('    /    ')}
              </div>
              <h2>{featured.name}</h2>
              <p>{featured.description || featured.cast?.slice(0, 3).join(' · ')}</p>
              {upcoming && !mine && !network && (
                <div className={styles.featureActions}>
                  {chip('details', 'View details', () => openDetails(featured))}
                  {chip('options', '···  Options', () =>
                    show(featured, Math.max(0, cards.indexOf(featured))),
                  )}
                </div>
              )}
            </>
          ) : (
            <h2 className={styles.empty}>{empty}</h2>
          )}
        </div>
        <div className={styles.shelf}>
          <div className={styles.flex}>
            <h3>
              {tabs[s.mode]}
              {!mine && one ? ' on ' + selected : ''}
            </h3>
            <span className={styles.explain} role="status">
              {note}
            </span>
          </div>
          <div className={styles.flex}>
            {(error || answer.data?.partial) &&
              chip('retry', 'Retry', () => {
                refresh(retry + 1);
                addon.pager?.retry();
              })}
            {previous && chip('previous', 'Previous', () => turn(-1))}
            {next && chip('next', 'More', () => turn(1))}
          </div>
        </div>
        <div className={styles.cards}>
          {cards.map((item, n) => (
            <Pressable
              key={n}
              focusKey={'release-card-' + n}
              label={item.name + ', ' + caption(item)}
              className={styles.tile}
              focusedClassName={styles.active}
              onFocus={() => {
                tell('');
                set((current) => ({ ...current, index: n }));
              }}
              onPress={() => show(item, n)}
              onArrowPress={(d) => {
                if (n === cards.length - 1 && (d === 'right' || (mine && d === 'down')) && next) {
                  turn(1);
                  return false;
                }
                return true;
              }}
            >
              <div className={styles.poster}>
                <Artwork
                  src={item.poster}
                  key={item.poster || item.id}
                  fallback={<strong>{item.name}</strong>}
                />
                {releaseBadge(item, saving(item), s.mode)}
              </div>
              <b>{item.name}</b>
              <small>{caption(item) || servicesOf(item) || item.releaseInfo}</small>
            </Pressable>
          ))}
        </div>
        <div className={styles.footer}>
          <span>
            {mine
              ? 'Saved on this profile'
              : useAddon
                ? source?.catalog.name
                : 'TMDB  ·  Streaming availability by JustWatch' +
                  (configured && timed ? '  ·  Watchmode' : '')}
          </span>
          <span>{cards.length ? 'OK for title options' : ''}</span>
        </div>
      </div>
      {dialog && (
        <Menu
          cover={{
            rows: dialog.key.startsWith('release-card-')
              ? 4
              : dialog.key === 'release-country'
                ? 6
                : dialog.key === 'release-sort'
                  ? 8
                  : undefined,
            category: 'Home & discovery',
            src: featured?.background ?? featured?.poster,
          }}
          focusKey="release-menu"
          title={dialog.key.startsWith('release-card-') ? 'Release options' : dialog.title}
          options={dialog.options}
          selected={dialog.selected}
          returnFocusKey={dialog.key}
          onSelect={(value) => {
            open(undefined);
            dialog.choose(value);
          }}
          onClose={() => open(undefined)}
        />
      )}
    </section>
  );
}

function releaseBadge(item: Release, saved: boolean, mode: Mode) {
  const key = item.eventPlatform ?? item.platforms[0];
  const label = saved
    ? 'Reminder'
    : mode === 'leaving' && item.eventPlatform
      ? 'Leaves ' + platforms[item.eventPlatform]
      : key
        ? platforms[key]
        : item.episode === 1
          ? 'New season'
          : undefined;
  return label ? <span className={styles.badge}>{label}</span> : null;
}
