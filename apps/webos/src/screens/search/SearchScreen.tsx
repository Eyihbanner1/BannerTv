import {
  canPersonalizeCatalog,
  rankBrowseTitles,
  roleOf,
  topResults,
  type WatchTaste,
  type CatalogSource,
  type DiscoverSource,
  discoverSources,
  kidsSearchSources,
  type PlannedRow,
  type Query,
  searchSources,
  type Suggestion,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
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
import { push } from '../../app/router';
import { useScreenFocus } from '../../app/use-screen-focus';
import { Menu } from '../../components/Menu';
import { Button } from '../../components/Button';
import { Row } from '../../components/Row';
import { slideTrack } from '../../components/row-track';
import { useScreenActive } from '../../app/screen-slot';
import { useDiscoverPage } from '../../data/use-discover-page';
import { Pressable } from '../../components/Pressable';
import { Tile } from '../../components/Tile';
import { TextField } from '../../components/TextField';
import { addonCollection } from '../../data/addons';
import { describeAddonError, typeLabel } from '../../data/describe';
import { isKidsProfile } from '../../data/profiles';
import { loadRecentSearches, recentSearches } from '../../data/search';
import {
  plannedCatalog,
  plannedQuery,
  plannedTitle,
  type RemoteRow,
  remoteRowType,
  remoteTitle,
  remoteTitles,
  type SearchHelp,
  searchHelp,
  searchSuggestions,
  useSmartSearch,
  visibleTitles,
} from '../../data/search-results';
import { sportsState } from '../../data/sports';
import { serviceStatus } from '../../data/api';
import { type Platform, useReleaseSettings } from '../../data/releases';
import { useSearchTmdbOn, searchService } from '../../data/tmdb';
import { ServicePicker } from '../discover/ServicePicker';
import { RegionalResults } from './RegionalResults';
import { BestMatch } from './BestMatch';
import { searchKeys, useSearchRemote } from './use-search-remote';
import { useTitleEnrichment } from '../../data/title-enrichment';
import { useWatchTaste } from '../../data/watch-taste';
import { useQuery } from '../../data/use-query';
import { forgetFocus } from '../../navigation/focus-memory';
import { focusedKey } from '../../navigation/spatial';
import { canSlide } from '../../platform/input-mode';
import { openDetails } from '../home/Hero';
import { SportsResults } from './SportsResults';
import { TmdbLogo } from './TmdbLogo';
import styles from './SearchScreen.module.css';
import { RailIcon } from '../../components/RailIcon';

/** Searching starts once typing pauses this long. */
const TYPING_PAUSE_MS = 350;
/** Shorter terms match too much to be useful. */
const MIN_TERM_LENGTH = 2;
const RESULT_PREFIX = 'search-res-';
/** Rows of what the words mean. Not search-res-sports-, which is the Sports group's. */
const PLANNED_PREFIX = `${RESULT_PREFIX}u-`;
/** Rows from TMDB. */
const REMOTE_PREFIX = `${RESULT_PREFIX}t-`;
/** What to search for, offered while typing: kept apart from the results' focus. */
const SUGGEST_PREFIX = 'search-suggest-';
const SUGGEST_SLOT = 'suggest';
/** As many as fit across the TV on one line. */
const MAX_SUGGESTIONS = 4;
// One element for every TMDB row, so a row is not drawn again for a new one.
const TMDB_TAG = <TmdbLogo />;
const TOP_KEY = `${RESULT_PREFIX}top`;
const HELP_PREFIX = `${RESULT_PREFIX}help-`;
const HELP_MEANT = `${HELP_PREFIX}meant`;
const HELP_RETRY = `${HELP_PREFIX}retry`;
const HELP_SLOT = 'help';
const NO_HELP: SearchHelp = { chips: [] };
const NO_SOURCES: readonly CatalogSource[] = [];
const NO_DISCOVER: readonly DiscoverSource[] = [];

export const SEARCH_FIELD = 'search-field';

// Kept for this session, so Back from a title returns to the same results.
const memory = { text: '', term: '', slideRow: undefined as string | undefined };

/** Search opens next on `term`, as if typed: a name from a title's cast, say. */
export function searchFor(term: string): void {
  forgetFocus(RESULT_PREFIX);
  memory.text = term;
  memory.term = termOf(term);
  memory.slideRow = undefined;
}

function termOf(text: string): string {
  const term = text.trim().replace(/\s+/g, ' ');
  return term.length >= MIN_TERM_LENGTH ? term : '';
}

type Items = readonly MetaPreview[];

/** A row about to go while focus is in it says so, before its tiles unregister. */
function useHandOff(focusKey: string, gone: boolean, onGone: (rowKey: string) => void) {
  useLayoutEffect(() => {
    if (gone && focusedKey().indexOf(`${focusKey}-`) === 0) onGone(focusKey);
  }, [gone, focusKey, onGone]);
}

interface ResultRowProps {
  source: CatalogSource;
  query: Query<MetaPreview[]>;
  /** Null while the addon is asked. */
  items: Items | null;
  /** The addon failed with nothing to show: its row says so, with Try again. */
  failed: boolean;
  error: Error | undefined;
  /** Every addon failed: one message says so instead of a row each. */
  hidden: boolean;
  tag: string;
  onGone: (rowKey: string) => void;
  onItemFocus: (rowKey: string) => void;
  onItemPress: (item: MetaPreview) => void;
}

/** One addon's own search results, titled by type and tagged with the addon. */
const ResultRow = memo(function ResultRow({
  source,
  query,
  items,
  failed,
  error,
  hidden,
  tag,
  onGone,
  onItemFocus,
  onItemPress,
}: ResultRowProps) {
  const { t } = useTranslation();
  const { addon, catalog } = source;
  const focusKey = `${RESULT_PREFIX}${source.key}`;
  const gone = hidden || (!failed && items !== null && items.length === 0);
  useHandOff(focusKey, gone, onGone);
  const onFocus = useCallback(() => onItemFocus(focusKey), [onItemFocus, focusKey]);
  const onRetry = useCallback(() => query.retry(), [query]);
  if (gone) return null;
  return (
    <Row
      focusKey={focusKey}
      title={typeLabel(t, catalog.type)}
      tag={tag}
      shape="poster"
      visible={4}
      items={failed ? [] : items}
      error={failed ? describeAddonError(t, error, addon.manifest.name) : undefined}
      onRetry={onRetry}
      onItemFocus={onFocus}
      onItemPress={onItemPress}
    />
  );
});

interface PlannedResultRowProps {
  taste: WatchTaste | null;
  row: PlannedRow;
  /** How many titles the row shows: -1 while it is asked, 0 when it found none or failed. */
  onCount: (key: string, count: number) => void;
  onGone: (rowKey: string) => void;
  onItemFocus: (rowKey: string) => void;
  onItemPress: (item: MetaPreview) => void;
}

/**
 * A row for what the words mean, such as "Comedy films": the catalog Home and
 * Discover ask, so it shares their copy. See all opens it in Discover.
 */
const PlannedResultRow = memo(function PlannedResultRow({
  row,
  taste,
  onCount,
  onGone,
  onItemFocus,
  onItemPress,
}: PlannedResultRowProps) {
  const { t } = useTranslation();
  const query = useMemo(() => plannedQuery(row), [row]);
  const state = useQuery(query);
  const items = useMemo(() => {
    if (!state.data) return null;
    const visible = visibleTitles(state.data, row.family);
    if (
      !taste ||
      row.kind === 'year' ||
      row.kind === 'new' ||
      row.source.addon.manifest.behaviorHints.adult ||
      !canPersonalizeCatalog(row.source.catalog)
    )
      return visible;
    return rankBrowseTitles(visible, taste, row.kind === 'genre' ? row.label : undefined);
  }, [state.data, row, taste]);
  // It only adds to what the addons found, so it goes quietly when it has nothing.
  const count = items ? items.length : state.status === 'error' ? 0 : -1;
  const focusKey = `${PLANNED_PREFIX}${row.key}`;
  useLayoutEffect(() => onCount(row.key, count), [onCount, row.key, count]);
  useHandOff(focusKey, count === 0, onGone);
  const onFocus = useCallback(() => onItemFocus(focusKey), [onItemFocus, focusKey]);
  const onSeeAll = useCallback(() => push({ name: 'catalog', ...plannedCatalog(row) }), [row]);
  // A kids profile's Discover shows Family catalogs only, so See all would not open
  // this row's genre: a kids profile gets it on Family rows alone.
  const seeAll = !isKidsProfile() || row.family;
  if (count === 0) return null;
  return (
    <Row
      focusKey={focusKey}
      title={plannedTitle(t, row)}
      tag={row.source.addon.manifest.name}
      shape="poster"
      visible={4}
      items={items}
      onItemFocus={onFocus}
      onItemPress={onItemPress}
      onSeeAll={seeAll ? onSeeAll : undefined}
    />
  );
});

interface RemoteResultRowProps {
  kind: Kind;
  taste: WatchTaste | null;
  row: RemoteRow;
  /** How many titles the row shows: -1 while it is asked, 0 when it found none or failed. */
  onCount: (key: string, count: number) => void;
  onGone: (rowKey: string) => void;
  onItemFocus: (rowKey: string) => void;
  onItemPress: (item: MetaPreview) => void;
}

/** The key a TMDB row's count goes under, apart from the planned rows'. */
const remoteCount = (row: RemoteRow) => `t-${row.key}`;

/**
 * A row from TMDB, such as "With Tom Hanks" or "Stand-up comedy films",
 * with TMDB's logo. Its titles are by IMDb id, so they open on Details as
 * any other; a kids profile sees only those within its rating.
 */
const RemoteResultRow = memo(function RemoteResultRow({
  row,
  kind,
  taste,
  onCount,
  onGone,
  onItemFocus,
  onItemPress,
}: RemoteResultRowProps) {
  const { t } = useTranslation();
  const state = useQuery(row.query);
  const items = useMemo(() => {
    if (!state.data) return null;
    const all = remoteTitles(state.data);
    const visible = kind === 'all' ? all : all.filter((item) => item.type === kind);
    if (!taste || row.kind === 'titles' || (row.kind === 'discover' && row.row.filter.newest))
      return visible;
    return rankBrowseTitles(visible, taste);
  }, [state.data, row, taste, kind]);
  // Like a planned row, it only adds to what the addons found: it goes quietly when it has nothing.
  const count = items ? items.length : state.status === 'error' ? 0 : -1;
  const focusKey = `${REMOTE_PREFIX}${row.key}`;
  const countKey = remoteCount(row);
  useLayoutEffect(() => onCount(countKey, count), [onCount, countKey, count]);
  useHandOff(focusKey, count === 0, onGone);
  const onFocus = useCallback(() => onItemFocus(focusKey), [onItemFocus, focusKey]);
  if (count === 0) return null;
  return (
    <Row
      focusKey={focusKey}
      title={remoteTitle(t, row, state.data)}
      tag={TMDB_TAG}
      shape="poster"
      visible={4}
      items={items}
      onItemFocus={onFocus}
      onItemPress={onItemPress}
    />
  );
});

interface SuggestionsProps {
  items: readonly Suggestion[];
  onPick: (term: string) => void;
  /** A suggestion took focus: the view goes back to the top, where they are. */
  onFocus: () => void;
}

/** What to search for, while typing: recent searches, people, titles and genres. */
function Suggestions({ items, onPick, onFocus }: SuggestionsProps) {
  const { t } = useTranslation();
  // Each suggestion keeps its focus key as others come in around it (TMDB answers after
  // the phrases), so the one focused stays focused. When it goes, focus takes its place.
  const keys = items.map((item) => item.key).join(' ');
  const before = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    const previous = before.current;
    const now = keys === '' ? [] : keys.split(' ');
    before.current = now;
    const focused = focusedKey();
    if (focused.indexOf(SUGGEST_PREFIX) !== 0 || now.length === 0) return;
    const key = focused.slice(SUGGEST_PREFIX.length);
    if (now.indexOf(key) !== -1) return;
    const at = Math.min(Math.max(previous.indexOf(key), 0), now.length - 1);
    void setFocus(`${SUGGEST_PREFIX}${now[at]}`);
  }, [keys]);
  if (items.length === 0) return null;
  return (
    <div
      data-search-line="body"
      className={styles.suggestions}
      role="group"
      aria-label={t('search.suggestions')}
    >
      {items.map((item) => (
        <div key={item.key} className={styles.suggestion}>
          <Button
            focusKey={`${SUGGEST_PREFIX}${item.key}`}
            label={item.label}
            onFocus={onFocus}
            onPress={() => onPick(item.query)}
          >
            <span className={styles.suggestionLabel}>{item.label}</span>
          </Button>
        </div>
      ))}
    </div>
  );
}

interface HelpProps {
  /** Every addon failed: only Try again is offered. */
  allFailed: boolean;
  /** Some addons failed: a note says there may be more. */
  someFailed: boolean;
  help: SearchHelp;
  onPick: (term: string) => void;
  onRetry: () => void;
  /** A button took focus: the view goes back to the top, where the help is. */
  onFocus: () => void;
}

/** Under "Nothing found": a likely spelling, genres to look through, or Try again. */
function Help({ allFailed, someFailed, help, onPick, onRetry, onFocus }: HelpProps) {
  const { t } = useTranslation();
  if (allFailed) {
    return (
      <div className={styles.help} data-search-line="body">
        <Button
          focusKey={HELP_RETRY}
          label={t('common.tryAgain')}
          onFocus={onFocus}
          onPress={onRetry}
        />
      </div>
    );
  }
  const meant = help.didYouMean;
  return (
    <div className={styles.help}>
      {someFailed && <p className={styles.helpNote}>{t('search.someNoAnswer')}</p>}
      {meant !== undefined && (
        <div className={styles.helpLine} data-search-line="body">
          <Button
            focusKey={HELP_MEANT}
            label={t('search.didYouMean', { term: meant })}
            onFocus={onFocus}
            onPress={() => onPick(meant)}
          />
        </div>
      )}
      {help.chips.length > 0 && (
        <>
          <h2 className={styles.heading}>{t('search.tryGenres')}</h2>
          <div data-search-line="body" className={styles.genres}>
            {help.chips.map((chip, index) => (
              <div key={chip.label} className={styles.chip}>
                <Button
                  focusKey={`${HELP_PREFIX}genre-${index}`}
                  label={chip.label}
                  onFocus={onFocus}
                  onPress={() => onPick(chip.query)}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The help's first button, which focus goes to when it is all there is. */
function firstHelpKey(allFailed: boolean, help: SearchHelp | undefined): string | undefined {
  if (allFailed) return HELP_RETRY;
  if (!help) return undefined;
  if (help.didYouMean !== undefined) return HELP_MEANT;
  return help.chips.length > 0 ? `${HELP_PREFIX}genre-0` : undefined;
}

type Kind = 'all' | 'movie' | 'series' | 'people' | 'sports';
interface ResultsProps {
  kind: Kind;
  services: Platform[];
  country: string;
  summary: boolean;
  showSummary: (visible: boolean) => void;
  term: string;
  /** The words as typed so far, which suggestions follow before they are searched. */
  text: string;
  sources: readonly CatalogSource[];
  /** Catalogs that can answer what the words mean. */
  discover: readonly DiscoverSource[];
  /** With sport installed: the Sports group's searches, or null without sport. */
  sportsSources: readonly CatalogSource[] | null;
  /** A spelling or genre from the help: search for it instead. */
  onPick: (term: string) => void;
}

/**
 * Search results, top to bottom: Sports, suggestions, TMDB's rows for who or
 * what the words name ("With Tom Hanks"), Top results across the addons,
 * rows for what the words mean ("Stand-up comedy films", "Comedy films"),
 * then each addon's own results. When the words were read only by forgiving
 * a typo, the addons' rows come before the understood ones.
 */
function Results({
  kind,
  services,
  country,
  summary,
  showSummary,
  term,
  text,
  sources,
  discover,
  sportsSources,
  onPick,
}: ResultsProps) {
  const { t } = useTranslation();
  // Results is keyed by the submitted term. Once the remote enters the results,
  // freeze that term's ranking while metadata continues to arrive.
  const live = useWatchTaste(true);
  const [locked, setLocked] = useState<WatchTaste | null>();
  const taste = locked === undefined ? live : locked;
  const smart = useSmartSearch(term, sources, discover, taste);
  const { multiQuery, plannedLast, queries, states, failed } = smart;
  const keeps = useCallback((type?: string) => kind === 'all' || !type || type === kind, [kind]);
  const remote = useMemo(
    () => smart.remote.filter((row) => keeps(remoteRowType(row))),
    [smart.remote, keeps],
  );
  const named = useMemo(
    () => smart.named.filter((row) => keeps(remoteRowType(row))),
    [smart.named, keeps],
  );
  const planned = useMemo(
    () => smart.planned.filter((row) => keeps(row.type)),
    [smart.planned, keeps],
  );
  const results = useMemo(
    () =>
      kind === 'all'
        ? smart.results
        : smart.results.map((items) => items?.filter((item) => keeps(item.type)) ?? null),
    [smart.results, kind, keeps],
  );
  const top = useMemo(() => {
    if (smart.top.status !== 'shown' || kind === 'all') return smart.top;
    const items = smart.top.items.filter((item) => keeps(item.type));
    return items.length ? { status: 'shown' as const, items } : { status: 'none' as const };
  }, [smart.top, kind, keeps]);
  const candidates = useMemo(() => {
    const pool: MetaPreview[] = [];
    results.forEach((group, i) => {
      if (group && !sources[i]?.addon.manifest.behaviorHints.adult)
        pool.push(
          ...group
            .slice(0, 12)
            .filter((m) => !m.sport && (m.type === 'movie' || m.type === 'series')),
        );
    });
    return pool;
  }, [results, sources]);
  useTitleEnrichment(
    'search',
    !!taste &&
      term.length >= 2 &&
      text.trim() === term &&
      (taste.seen.size > 0 || !!taste.vector?.size || taste.genres.length > 0),
    candidates,
  );
  const suggestions = useMemo(
    () => searchSuggestions(text, smart.multi, MAX_SUGGESTIONS, taste, candidates),
    [text, smart.multi, taste, candidates],
  );
  const firstSuggestion = suggestions[0]?.key;
  // The combined row takes care of deduplication and ranking when sources overlap.
  // Even a single source gets a best match. Never promote sport or adult sources.
  const best = useMemo(() => {
    const eligible = results.map((group, i) =>
      sources[i]?.addon.manifest.behaviorHints.adult
        ? []
        : (group ?? []).filter((m) => !m.sport && (m.type === 'movie' || m.type === 'series')),
    );
    const first = top.status === 'shown' ? top.items[0] : undefined;
    if (first && eligible.some((group) => group.includes(first))) return first;
    return topResults(smart.understanding, eligible, { taste }, 1)[0];
  }, [results, sources, smart.understanding, taste, top]);
  const [held, setHeld] = useState<MetaPreview>();
  const match =
    held &&
    results.some((group) => group?.some((item) => item.type === held.type && item.id === held.id))
      ? held
      : best;
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const [sportsContent, setSportsContent] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  // A row that went while focused, to hand focus on from once the rows have drawn again.
  const handOff = useRef<string | undefined>(undefined);

  // Two catalogs of one addon and type need the catalog name to tell them apart.
  const tags = useMemo(
    () =>
      sources.map((source) => {
        const twin = sources.some(
          (other) =>
            other !== source &&
            other.addon === source.addon &&
            other.catalog.type === source.catalog.type,
        );
        const addon = source.addon.manifest.name;
        return twin ? `${addon} · ${source.catalog.name}` : addon;
      }),
    [sources],
  );

  const plannedEmpty =
    planned.every((row) => counts[row.key] === 0) &&
    named.every((row) => counts[remoteCount(row)] === 0) &&
    remote.every((row) => counts[remoteCount(row)] === 0);
  // Every addon failed, and TMDB has nothing either: only Try again is offered.
  const allFailed =
    sources.length > 0 && smart.settled && failed.every(Boolean) && plannedEmpty && !sportsContent;
  const someFailed = failed.some(Boolean);
  const nothing =
    !allFailed &&
    smart.settled &&
    results.every((items) => items !== null && items.length === 0) &&
    plannedEmpty &&
    !sportsContent;
  const help = useMemo(
    () => (nothing ? searchHelp(term, discover) : undefined),
    [nothing, term, discover],
  );
  const helpKey = nothing || allFailed ? firstHelpKey(allFailed, help) : undefined;

  // Every place focus can be in the track, in order, and whether it is drawn now.
  const slots = useMemo(() => {
    const fromTmdb = (row: RemoteRow) => {
      const key = `${REMOTE_PREFIX}${row.key}`;
      return { key, focus: key, drawn: counts[remoteCount(row)] !== 0 };
    };
    const list: { key: string; focus: string; drawn: boolean }[] = [
      {
        key: SUGGEST_SLOT,
        focus: firstSuggestion === undefined ? '' : `${SUGGEST_PREFIX}${firstSuggestion}`,
        drawn: firstSuggestion !== undefined,
      },
      { key: HELP_SLOT, focus: helpKey ?? '', drawn: helpKey !== undefined },
      ...named.map(fromTmdb),
      { key: TOP_KEY, focus: TOP_KEY, drawn: top.status === 'shown' },
    ];
    const understood = remote.map(fromTmdb).concat(
      planned.map((row) => {
        const key = `${PLANNED_PREFIX}${row.key}`;
        return { key, focus: key, drawn: counts[row.key] !== 0 };
      }),
    );
    const addons = sources.map((source, index) => {
      const key = `${RESULT_PREFIX}${source.key}`;
      const items = results[index] ?? null;
      const drawn = !allFailed && (failed[index] === true || items === null || items.length > 0);
      return { key, focus: key, drawn };
    });
    return list.concat(plannedLast ? addons.concat(understood) : understood.concat(addons));
  }, [
    firstSuggestion,
    helpKey,
    named,
    top.status,
    remote,
    planned,
    plannedLast,
    counts,
    sources,
    results,
    failed,
    allFailed,
  ]);
  const latest = useRef(slots);
  const drawnRows = slots
    .filter((slot) => slot.drawn)
    .map((slot) => slot.key)
    .join(' ');

  useLayoutEffect(() => {
    latest.current = slots;
    const from = handOff.current;
    if (from === undefined) return;
    handOff.current = undefined;
    // The next place drawn after the one that went, else the one before it, else the box.
    const at = slots.findIndex((slot) => slot.key === from);
    const drawn = (slot: { drawn: boolean }) => slot.drawn;
    const next =
      slots.slice(at + 1).find(drawn) ?? slots.slice(0, Math.max(0, at)).reverse().find(drawn);
    void setFocus(next ? next.focus : SEARCH_FIELD);
  });
  // Rows coming and going above the focused one move it: the view goes back to it.
  useLayoutEffect(() => slideTrack(trackRef.current, memory.slideRow), [drawnRows]);
  // The Sports group above the other rows grows and shrinks by itself, as its
  // rows come and go: the view goes back to the row it was on.
  const onSportsLayout = useCallback(() => slideTrack(trackRef.current, memory.slideRow), []);
  // Focus leaving the Sports group goes to the first place under it, or the box.
  const onSportsLeave = useCallback(() => {
    const below = latest.current.find((slot) => slot.drawn);
    void setFocus(below ? below.focus : SEARCH_FIELD);
  }, []);

  const onCount = useCallback((key: string, count: number) => {
    setCounts((previous) => (previous[key] === count ? previous : { ...previous, [key]: count }));
  }, []);
  const onGone = useCallback((rowKey: string) => {
    handOff.current = rowKey;
  }, []);
  const onItemFocus = useCallback(
    (rowKey: string) => {
      setLocked(taste);
      if (!canSlide()) return;
      memory.slideRow = rowKey;
      slideTrack(trackRef.current, rowKey);
    },
    [taste],
  );
  const onTopFocus = useCallback(() => onItemFocus(TOP_KEY), [onItemFocus]);
  const onHelpFocus = useCallback(() => {
    setLocked(taste);
    if (!canSlide()) return;
    memory.slideRow = undefined;
    slideTrack(trackRef.current, undefined);
  }, [taste]);
  const onItemPress = useCallback(
    (item: MetaPreview) => {
      recentSearches.add(term);
      openDetails(item);
    },
    [term],
  );
  const onRetry = useCallback(() => {
    // The rows come back as they are asked again: focus goes to the first of them.
    handOff.current = HELP_SLOT;
    queries.forEach((query, index) => {
      if (states[index]?.status === 'error') query.retry();
    });
    for (const row of planned) {
      const query = plannedQuery(row);
      if (query.get().status === 'error') query.retry();
    }
    for (const row of named.concat(remote)) {
      if (row.query.get().status === 'error') row.query.retry();
    }
    if (multiQuery?.get().status === 'error') multiQuery.retry();
  }, [queries, states, planned, named, remote, multiQuery]);

  const tmdbRow = (row: RemoteRow) => (
    <RemoteResultRow
      kind={kind}
      key={`t-${row.key}`}
      taste={taste}
      row={row}
      onCount={onCount}
      onGone={onGone}
      onItemFocus={onItemFocus}
      onItemPress={onItemPress}
    />
  );
  const plannedRows = remote
    .map(tmdbRow)
    .concat(
      planned.map((row) => (
        <PlannedResultRow
          key={`u-${row.key}`}
          taste={taste}
          row={row}
          onCount={onCount}
          onGone={onGone}
          onItemFocus={onItemFocus}
          onItemPress={onItemPress}
        />
      )),
    );
  const addonRows = sources.map((source, index) => (
    <ResultRow
      key={source.key}
      source={source}
      query={queries[index]!}
      items={results[index] ?? null}
      failed={failed[index] === true}
      error={states[index]?.error}
      hidden={allFailed}
      tag={tags[index]!}
      onGone={onGone}
      onItemFocus={onItemFocus}
      onItemPress={onItemPress}
    />
  ));

  // Jump to existing rows without repeating a search or changing its ranking.
  // The input stays immediately above the shelves in the focus order.
  function firstOf(type: 'movie' | 'series') {
    const addonIndex = sources.findIndex(
      (source, index) => source.catalog.type === type && !!results[index]?.length,
    );
    const addon = sources[addonIndex];
    const fromAddon = addon ? RESULT_PREFIX + addon.key : undefined;
    const local = planned.find((row) => row.type === type && (counts[row.key] ?? 0) > 0);
    const service = named
      .concat(remote)
      .find((row) => remoteRowType(row) === type && (counts[remoteCount(row)] ?? 0) > 0);
    const fromPlan = service
      ? REMOTE_PREFIX + service.key
      : local
        ? PLANNED_PREFIX + local.key
        : undefined;
    return plannedLast ? (fromAddon ?? fromPlan) : (fromPlan ?? fromAddon);
  }
  const destination = useRef('search-summary');

  const person = suggestions.find((item) => item.kind === 'person');
  const provider = sources.find((_, index) => !!results[index]?.length);
  const countFor = (type: string) => {
    const ids = new Set<string>();
    results.forEach((group, index) => {
      if (sources[index]?.catalog.type === type) group?.forEach((item) => ids.add(item.id));
    });
    return ids.size ? String(ids.size) : undefined;
  };
  const movie = firstOf('movie');
  const series = firstOf('series');
  const targets = [
    {
      key: 'top',
      label: t('search.topResults'),
      row: top.status === 'shown' ? TOP_KEY : (movie ?? series),
    },
    { key: 'movie', label: t('library.films'), row: movie },
    { key: 'series', label: t('library.series'), row: series },
  ];
  const detail = (row: string | undefined, value?: string) =>
    row ? value || 'Show' : smart.settled ? '—' : '…';
  const summaryRows = [
    ...targets.map(({ key, label, row }) => ({
      value: key,
      label,
      row,
      detail: detail(
        row,
        key === 'top'
          ? top.status === 'shown'
            ? top.items[0]?.name
            : candidates[0]?.name
          : countFor(key),
      ),
    })),
    {
      value: 'people',
      label: 'People',
      row: person ? SUGGEST_PREFIX + person.key : undefined,
      detail: person?.label ?? '—',
    },
    {
      value: 'addons',
      label: 'Results from each add-on',
      row: provider ? RESULT_PREFIX + provider.key : undefined,
      detail: provider ? 'Show' : '—',
    },
    {
      value: 'retry',
      label: t('common.tryAgain'),
      row: undefined,
      detail: someFailed || allFailed ? 'Unavailable sources' : '—',
    },
  ];
  if (services.length)
    return (
      <RegionalResults
        smart={smart}
        kind={kind}
        term={term}
        sources={sources}
        services={services}
        country={country}
      />
    );
  return (
    <>
      {summary && (
        <Menu
          focusKey="search-summary-menu"
          title="Search results"
          cover={{
            category: 'Home & discovery',
            rows: 6,
            ...(candidates[0]?.poster ? { src: candidates[0].poster } : {}),
          }}
          options={summaryRows}
          selected={undefined}
          returnFocusKey={() => destination.current}
          onClose={() => {
            destination.current = 'search-summary';
            showSummary(false);
          }}
          onSelect={(value) => {
            const row = summaryRows.find((item) => item.value === value)?.row;
            if (value === 'retry' ? !someFailed && !allFailed : !row || !doesFocusableExist(row))
              return;
            destination.current = row ?? SEARCH_FIELD;
            showSummary(false);
            if (value === 'retry' && (someFailed || allFailed)) onRetry();
          }}
        />
      )}
      {match && (
        <BestMatch
          item={match}
          term={term}
          onFocus={() => {
            setHeld(match);
            onHelpFocus();
          }}
        />
      )}
      <div className={styles.results}>
        {allFailed && <p className={styles.message}>{t('search.noAnswer')}</p>}
        {nothing && <p className={styles.message}>{t('search.nothingFound', { term })}</p>}
        <div ref={trackRef} className={styles.track}>
          {sportsSources && (
            <SportsResults
              term={term}
              sources={sportsSources}
              onFocusRow={onItemFocus}
              onContent={setSportsContent}
              onLayout={onSportsLayout}
              onLeave={onSportsLeave}
            />
          )}
          <Suggestions items={suggestions} onPick={onPick} onFocus={onHelpFocus} />
          {allFailed ? (
            <Help
              allFailed
              someFailed
              help={NO_HELP}
              onPick={onPick}
              onRetry={onRetry}
              onFocus={onHelpFocus}
            />
          ) : nothing && help !== undefined ? (
            <Help
              allFailed={false}
              someFailed={someFailed}
              help={help}
              onPick={onPick}
              onRetry={onRetry}
              onFocus={onHelpFocus}
            />
          ) : null}
          {named.map(tmdbRow)}
          {top.status === 'shown' && (
            <Row
              focusKey={TOP_KEY}
              title={t('search.topResults')}
              shape="poster"
              visible={4}
              items={top.items}
              onItemFocus={onTopFocus}
              onItemPress={onItemPress}
            />
          )}
          {plannedLast ? addonRows : plannedRows}
          {plannedLast ? plannedRows : addonRows}
        </div>
      </div>
    </>
  );
}

// Independent of the TV keyboard. While the remote is on the keypad, keep
// the keys mounted through each keystroke. Search or OK on the field commits.
function Keypad({
  onChange,
  submit,
  text,
}: {
  onChange: (text: string, key: string) => void;
  submit: () => void;
  text: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.keys}>
      {searchKeys.map((key) => {
        const label = key.length === 1 ? key : t('search.' + key);
        return (
          <Pressable
            key={key}
            label={label}
            focusKey={'search-key-' + key}
            className={styles.key}
            focusedClassName={styles.keyFocus}
            onPress={() => {
              if (key === 'submit') {
                submit();
                return;
              }
              onChange(
                key === 'clearText'
                  ? ''
                  : key === 'erase'
                    ? Array.from(text).slice(0, -1).join('')
                    : text + (key === 'space' ? ' ' : key),
                'search-key-' + key,
              );
            }}
          >
            {key === 'erase' ? '\u232b' : key === 'clearText' ? '\u00d7' : label}
          </Pressable>
        );
      })}
    </div>
  );
}

function SearchShelf({ source }: { source: DiscoverSource }) {
  const { t } = useTranslation();
  const { state } = useDiscoverPage(source, undefined, null, useScreenActive());
  const movies = source.catalog.type === 'movie';
  if (!state.items.length) return null;
  return (
    <div data-search-line="body" className={movies ? styles.films : styles.shows}>
      <h2>
        {source.catalog.name} {typeLabel(t, source.catalog.type)}
      </h2>
      {state.items.slice(0, movies ? 4 : 3).map((item, i) => (
        <Tile
          key={item.id}
          item={item}
          index={i}
          shape={movies ? 'poster' : 'landscape'}
          left={i * (movies ? 256 : 342)}
          top={72}
          focusKey={'search-browse-' + source.catalog.type + '-' + i}
          loadingLabel={item.name}
          onTileFocus={() => undefined}
          onTilePress={() => openDetails(item)}
        />
      ))}
    </div>
  );
}

function SearchBrowse({ sources }: { sources: readonly DiscoverSource[] }) {
  // Only ordinary, unrestricted browse catalogues, never a search query.
  if (isKidsProfile()) return null;
  return (
    <div className={styles.browse} data-search-right="">
      {['movie', 'series'].map((type) => {
        const source = sources.find(
          ({ catalog, addon }) =>
            catalog.type === type &&
            !addon.manifest.behaviorHints.adult &&
            canPersonalizeCatalog(catalog),
        );
        return source ? <SearchShelf key={type} source={source} /> : null;
      })}
    </div>
  );
}

function RecentSearches({ onPick }: { onPick: (term: string) => void }) {
  const { t } = useTranslation();
  const terms = useSyncExternalStore(recentSearches.subscribe, recentSearches.get);
  if (terms.length === 0) return <p className={styles.message}>{t('search.hint')}</p>;
  return (
    <div className={styles.recent}>
      <h2 className={styles.heading}>{t('search.recent')}</h2>
      {terms.map((term, index) => (
        <div key={term} className={styles.chip}>
          <Button focusKey={`search-recent-${index}`} label={term} onPress={() => onPick(term)} />
        </div>
      ))}
      <div className={styles.clear}>
        <Button
          focusKey="search-recent-clear"
          label={t('search.clearRecent')}
          onPress={() => {
            recentSearches.clear();
            void setFocus(SEARCH_FIELD);
          }}
        />
      </div>
    </div>
  );
}

/**
 * Search across every addon that can search, and what the words mean: a
 * genre, a mood, a year or a catalog's name. Results update as typing pauses.
 */
export function SearchScreen() {
  const { t } = useTranslation();
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);
  // Once sport is settled too, so a sports addon's search is never asked for
  // the moment before it is known to be one.
  const ready = collection.ready && sports.ready;
  // Sports catalogs leave the fan-out: Search answers for them from its own copy.
  const sources = useMemo(() => {
    if (!ready) return NO_SOURCES;
    const all = searchSources(collection.addons, sports.searchLeaveOut);
    return isKidsProfile() ? kidsSearchSources(all) : all;
  }, [ready, collection.addons, sports.searchLeaveOut]);
  // A kids profile has no Sports, so no Sports group either.
  const sportsSources = useMemo(() => {
    const leaveOut = sports.searchLeaveOut;
    if (!ready || !sports.shown || !leaveOut || isKidsProfile()) return null;
    return searchSources(collection.addons).filter((source) =>
      leaveOut(source.addon, source.catalog),
    );
  }, [ready, collection.addons, sports.shown, sports.searchLeaveOut]);
  // What the words can be answered from: the catalogs Discover browses, less sport's.
  const discover = useMemo(() => {
    if (!ready) return NO_DISCOVER;
    const leaveOut = sports.homeLeaveOut;
    return discoverSources(collection.addons).filter(
      (source) => !leaveOut?.(source.addon, source.catalog),
    );
  }, [ready, collection.addons, sports.homeLeaveOut]);
  const [text, setText] = useState(memory.text);

  const [summary, showSummary] = useState(false);
  const [term, setTerm] = useState(memory.term);

  const { root, lastKeyRef, lastResultRef } = useSearchRemote(term);
  const [selection, setSelection] = useState<Kind>('all');
  const [chosen, setChosen] = useState<Platform[]>([]);
  const tmdb = useSearchTmdbOn();
  const canFindPeople = tmdb && !isKidsProfile();
  const lookup = useSyncExternalStore(
    serviceStatus.subscribe,
    () => serviceStatus.get().availability === true,
  );
  const { country, loaded } = useReleaseSettings();
  const kind =
    (selection === 'people' && !canFindPeople) || (selection === 'sports' && !sportsSources)
      ? 'all'
      : selection;
  const canFilter = canFindPeople && lookup && loaded && kind !== 'people' && kind !== 'sports';
  const services = canFilter ? chosen : [];
  const filtered = useMemo(
    () => (kind === 'all' ? sources : sources.filter((s) => s.catalog.type === kind)),
    [sources, kind],
  );
  const filters: { id: Kind; name: string }[] = [
    { id: 'all', name: 'All' },
    { id: 'movie', name: 'Movies' },
    { id: 'series', name: t('library.series') },
  ];
  if (canFindPeople) filters.push({ id: 'people', name: 'People' });
  if (sportsSources) filters.push({ id: 'sports', name: t('sports.title') });
  useScreenFocus(SEARCH_FIELD, true, true);
  useEffect(loadRecentSearches, []);

  const search = useCallback((next: string) => {
    if (next === memory.term) return;
    forgetFocus(RESULT_PREFIX);
    memory.term = next;
    memory.slideRow = undefined;
    setTerm(next);
    showSummary(false);
    if (!next) {
      setSelection('all');
      setChosen([]);
    }
  }, []);

  useEffect(() => {
    memory.text = text;
    const next = termOf(text);
    const timer = setTimeout(() => search(next), next ? TYPING_PAUSE_MS : 0);
    return () => clearTimeout(timer);
  }, [text, search]);

  function resetRows() {
    forgetFocus(RESULT_PREFIX);
    memory.slideRow = undefined;
    lastResultRef.current = '';
    showSummary(false);
  }
  const pick = useCallback(
    (picked: string) => {
      void Promise.resolve(setFocus(SEARCH_FIELD)).then(() => {
        setText(picked);
        search(termOf(picked));
      });
    },
    [search],
  );
  const submit = () => {
    const next = termOf(text);
    search(next);
    if (next) recentSearches.add(next);
  };
  const hasSources = sources.length > 0 || !!sportsSources;
  const pending = termOf(text) !== term;
  return (
    <div className={styles.screen} ref={root} data-results={!!term || undefined}>
      <div className={styles.header}>
        <h1 className={styles.title}>{t('rail.search')}</h1>
        <div className={styles.field}>
          <span className={styles.searchIcon}>
            <RailIcon section="search" />
          </span>
          <TextField
            focusKey={SEARCH_FIELD}
            label={t('search.label')}
            placeholder={t('search.placeholder')}
            value={text}
            onChange={(next) => {
              lastKeyRef.current = '';
              setText(next);
            }}
            onSubmit={submit}
          />
        </div>
      </div>
      {ready && !hasSources ? (
        <p className={styles.message}>{t('search.noAddons')}</p>
      ) : (
        ready && (
          <>
            <Keypad
              text={text}
              onChange={(next, key) => {
                lastKeyRef.current = key;
                setText(next);
              }}
              submit={() => {
                void setFocus(SEARCH_FIELD);
                submit();
              }}
            />
            {!term && !pending ? (
              <>
                <RecentSearches onPick={pick} />
                <SearchBrowse sources={discover} />
              </>
            ) : (
              <div data-search-right="" className={styles.pane}>
                <div className={styles.filters} data-search-line="filters">
                  {filters.map(({ id, name }) => (
                    <Pressable
                      key={id}
                      focusKey={'search-filter-' + id}
                      label={name}
                      className={styles.filter + (kind === id ? ' ' + styles.selected : '')}
                      focusedClassName={styles.keyFocus}
                      onPress={() => {
                        if (kind === id) return;
                        resetRows();
                        setSelection(id);
                        if (id === 'people' || id === 'sports') setChosen([]);
                      }}
                    >
                      {name}
                    </Pressable>
                  ))}
                  {canFilter && (
                    <ServicePicker
                      focusKey="search-providers"
                      services={services}
                      onArrowPress={() => true}
                      onApply={(next) => {
                        resetRows();
                        setChosen(next);
                      }}
                    />
                  )}
                  {!pending && kind !== 'sports' && kind !== 'people' && !services.length && (
                    <Button
                      focusKey="search-summary"
                      label="Search results"
                      onPress={() => showSummary(true)}
                    >
                      Results
                    </Button>
                  )}
                </div>
                {pending ? (
                  <p className={styles.message} role="status">
                    Searching…
                  </p>
                ) : kind === 'people' ? (
                  <People key={term} term={term} />
                ) : kind === 'sports' && sportsSources ? (
                  <SportOnly key={term} term={term} sources={sportsSources} />
                ) : (
                  <Results
                    key={JSON.stringify([term, kind, services, country])}
                    kind={kind}
                    country={country}
                    services={services}
                    summary={summary}
                    showSummary={showSummary}
                    term={term}
                    text={text}
                    sources={filtered}
                    discover={discover}
                    sportsSources={kind === 'all' ? sportsSources : null}
                    onPick={pick}
                  />
                )}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}

function People({ term }: { term: string }) {
  const query = useMemo(() => searchService().multi(term), [term]);
  const state = useQuery(query);
  const [chosen, choose] = useState<number>();
  const people = state.data?.people;
  const person = people?.find((p) => p.id === chosen) ?? people?.[0];
  const credits = useMemo(
    () => (person ? searchService().person(person.id, roleOf(person.department), false) : null),
    [person],
  );
  const answer = useQuery(credits);
  const rows = answer.data?.titles;
  const retry = state.status === 'error' ? query : answer.status === 'error' ? credits : null;
  return (
    <>
      {!!people?.length && (
        <div data-search-line="body" className={styles.people}>
          {people.map((p) => (
            <Pressable
              key={p.id}
              focusKey={'search-person-' + p.id}
              label={p.name}
              className={styles.filter + (p === person ? ' ' + styles.selected : '')}
              focusedClassName={styles.keyFocus}
              onPress={() => {
                forgetFocus(RESULT_PREFIX);
                choose(p.id);
              }}
            >
              {p.name}
            </Pressable>
          ))}
        </div>
      )}
      {retry ? (
        <div className={styles.message} data-search-line="body">
          <Button
            focusKey="search-retry-person"
            label="Try again"
            onPress={() => {
              void setFocus('search-filter-people');
              retry.retry();
            }}
          />
        </div>
      ) : !people ? (
        <p className={styles.message}>Searching…</p>
      ) : !person ? (
        <p className={styles.message}>No people found. Try a different spelling.</p>
      ) : rows && !rows.length ? (
        <p className={styles.message}>No titles found for {person.name}.</p>
      ) : (
        <Row
          key={person.id}
          focusKey={'search-res-person-' + person.id}
          title={person.name}
          tag={TMDB_TAG}
          shape="poster"
          visible={4}
          items={rows ?? null}
          onItemFocus={() => undefined}
          onItemPress={(item) => {
            recentSearches.add(term);
            openDetails(item);
          }}
        />
      )}
    </>
  );
}

function SportOnly({ term, sources }: { term: string; sources: readonly CatalogSource[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState(false);
  const slide = useCallback((key: string) => {
    memory.slideRow = key;
    slideTrack(track.current, key);
  }, []);
  const layout = useCallback(() => slideTrack(track.current, memory.slideRow), []);
  const leave = useCallback(() => {
    void setFocus('search-filter-sports');
  }, []);
  return (
    <div className={styles.results}>
      {!found && <p className={styles.message}>No matching events yet.</p>}
      <div ref={track} className={styles.track}>
        <SportsResults
          term={term}
          sources={sources}
          onFocusRow={slide}
          onContent={setFound}
          onLayout={layout}
          onLeave={leave}
        />
      </div>
    </div>
  );
}
