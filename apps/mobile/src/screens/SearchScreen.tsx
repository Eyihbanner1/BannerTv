import { useWindowDimensions } from 'react-native';
import { Sheet, SheetOption } from '../ui/Sheet';
import { PageCover } from '../ui/ScreenHeader';
import { Masthead } from '../ui/Masthead';
import { PageGlow } from '../ui/PageGlow';
import {
  type CatalogSource,
  topResults,
  type DiscoverSource,
  canPersonalizeCatalog,
  discoverSources,
  kidsSearchSources,
  type PlannedRow,
  type Query,
  type RemoteAnswer,
  searchSources,
  type Suggestion,
} from '@bannertv/core';
import { addonCollection } from '@tv/data/addons';
import { describeAddonError, typeLabel } from '@tv/data/describe';
import { isKidsProfile } from '@tv/data/profiles';
import { loadRecentSearches, recentSearches } from '@tv/data/search';
import {
  isSearchTitle,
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
  useQueryStates,
  useSmartSearch,
  visibleTitles,
} from '@tv/data/search-results';
import { sportsState } from '@tv/data/sports';
import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { MetaPreview } from '@bannertv/protocol';
import { useIsFocused } from 'expo-router';
import { useDiscoverPage } from '@tv/data/use-discover-page';
import { FlatList, ScrollView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openCatalog, openTitle } from '../nav/routes';
import { reportTyping } from '../runtime/whereabouts';
import { takeSearchRequests } from '../data/search-request';
import { phone } from '@brand/tokens/design';
import { BestMatch, PeoplePanel, RegionalPanel, SportsPanel } from './SearchPanels';
import { ServicePicker } from './ServicePicker';
import { useSearchTmdbOn } from '@tv/data/tmdb';
import { useWatchTaste } from '@tv/data/watch-taste';
import { serviceStatus } from '@tv/data/api';
import { type Platform, useReleaseSettings } from '@tv/data/releases';
import { Artwork } from '../ui/Artwork';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { ChipRow } from '../ui/ChipRow';
import { Icon, OutlineIcon } from '../ui/icons';
import { Message } from '../ui/Message';
import { Row, type RowItem } from '../ui/Row';
import { phoneArt } from '../ui/Tile';
import { TmdbLogo } from '../ui/TmdbLogo';
import { colors, gutter, radius, space, touch, type } from '../ui/theme';

const TYPING_PAUSE_MS = 350;
/** Results shown per section before "See all". */
const FIRST_RESULTS = 6;
/** Titles a row for what the words mean shows at most, as Home's rows. */
const MAX_ROW_ITEMS = 40;
/** Suggestions offered while typing. */
const MAX_SUGGESTIONS = 6;
// One element for every TMDB row's title.
const TMDB_TAG = <TmdbLogo />;
const NO_SOURCES: readonly CatalogSource[] = [];
const NO_DISCOVER: readonly DiscoverSource[] = [];

type Kind = 'all' | 'movie' | 'series' | 'people' | 'sports';
const KINDS: readonly Kind[] = ['all', 'movie', 'series'];
type Items = readonly MetaPreview[];
type Summary = { term: string; kind: Kind; movie: number; series: number; art?: string };

/** Whether the kind chip keeps things of this type. */
const keeps = (kind: Kind, type: string) => kind === 'all' || type === kind;

/** One found title: the poster, its name and what it is. Tapping opens Details. */
const Result = memo(function Result({
  item,
  tag,
  onPress,
}: {
  item: MetaPreview;
  tag: string;
  onPress: (item: MetaPreview) => void;
}) {
  const facts = [item.releaseInfo, tag].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={[item.name, item.releaseInfo].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.result, pressed && styles.pressed]}
    >
      <Artwork
        src={phoneArt(item.poster, 'small')}
        retrySrc={item.poster}
        seed={item.id}
        style={styles.poster}
      />
      <View style={styles.resultText}>
        <Text style={styles.resultName} numberOfLines={2}>
          {item.name}
        </Text>
        {facts ? (
          <Text style={styles.resultFacts} numberOfLines={1}>
            {facts}
          </Text>
        ) : null}
      </View>
      <OutlineIcon name="chevron" size={20} color={colors.textMuted} />
    </Pressable>
  );
});
const MIN_TERM_LENGTH = 2;
const termOf = (text: string) => {
  const term = text.trim().replace(/\s+/g, ' ');
  return term.length >= MIN_TERM_LENGTH ? term : '';
};

function SectionHeader({ title, tag }: { title: string; tag?: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {tag ? (
        <Text style={styles.sectionTag} numberOfLines={1}>
          {tag}
        </Text>
      ) : null}
    </View>
  );
}

/** Found titles one under another: the first few, then all of them on See all. */
function ResultList({
  items,
  tagOf,
  onPress,
}: {
  items: Items;
  tagOf: (item: MetaPreview) => string;
  onPress: (item: MetaPreview) => void;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST_RESULTS);
  return (
    <>
      {shown.map((item, index) => (
        <Result key={`${index}:${item.id}`} item={item} tag={tagOf(item)} onPress={onPress} />
      ))}
      {!all && items.length > FIRST_RESULTS ? (
        <Button
          kind="quiet"
          label={t('home.seeAll')}
          onPress={() => setAll(true)}
          style={styles.more}
        />
      ) : null}
    </>
  );
}

/** The best answers from every addon, each title once. */
const TopSection = memo(function TopSection({
  items,
  onPress,
}: {
  items: Items;
  onPress: (item: MetaPreview) => void;
}) {
  const { t } = useTranslation();
  const tagOf = useCallback((item: MetaPreview) => typeLabel(t, item.type), [t]);
  return (
    <View style={styles.section}>
      <SectionHeader title={t('search.topResults')} />
      <ResultList items={items} tagOf={tagOf} onPress={onPress} />
    </View>
  );
});

/** A row for what the words mean ("Comedy films"): the catalog Home asks, so it shares its copy. */
const PlannedSection = memo(function PlannedSection({
  row,
  items,
  onPress,
}: {
  row: PlannedRow;
  /** Null while the catalog is asked. */
  items: Items | null;
  onPress: (item: MetaPreview) => void;
}) {
  const { t } = useTranslation();
  const title = plannedTitle(t, row);
  // The catalog screen checks a kids profile's titles only as loosely as a Family
  // catalog needs: so a kids profile gets See all on Family rows alone.
  const seeAll = !isKidsProfile() || row.family;
  const rowItems = useMemo<RowItem[] | null>(
    () => items?.map((item, index) => ({ item, key: `${index}:${item.id}` })) ?? null,
    [items],
  );
  return (
    <Row
      title={title}
      tag={row.source.addon.manifest.name}
      items={rowItems}
      shape="poster"
      onPress={(entry) => onPress(entry.item)}
      seeAllLabel={t('home.seeAll')}
      {...(items && items.length > 0 && seeAll
        ? { onSeeAll: () => openCatalog({ ...plannedCatalog(row), title }) }
        : {})}
    />
  );
});

/** A row from TMDB ("With Tom Hanks", "Stand-up comedy films"), with TMDB's logo. */
const RemoteSection = memo(function RemoteSection({
  row,
  answer,
  items,
  onPress,
}: {
  row: RemoteRow;
  answer: RemoteAnswer | undefined;
  /** Null while TMDB is asked. */
  items: Items | null;
  onPress: (item: MetaPreview) => void;
}) {
  const { t } = useTranslation();
  const rowItems = useMemo<RowItem[] | null>(
    () => items?.map((item, index) => ({ item, key: `${index}:${item.id}` })) ?? null,
    [items],
  );
  return (
    <Row
      title={remoteTitle(t, row, answer)}
      tag={TMDB_TAG}
      items={rowItems}
      shape="poster"
      onPress={(entry) => onPress(entry.item)}
    />
  );
});

/** What to search for, under the box while typing: recent searches, people, titles and genres. */
function Suggestions({
  items,
  onPick,
}: {
  items: readonly Suggestion[];
  onPick: (text: string) => void;
}) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <ChipRow
      style={styles.suggestions}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={t('search.suggestions')}
    >
      {items.map((item) => (
        <Chip key={item.key} label={item.label} on={false} onPress={() => onPick(item.query)} />
      ))}
    </ChipRow>
  );
}

/** One addon catalog's own results, from the search the screen already asked. */
const AddonSection = memo(function AddonSection({
  source,
  tag,
  query,
  items,
  failed,
  error,
  onPress,
}: {
  source: CatalogSource;
  tag: string;
  query: Query<MetaPreview[]>;
  /** Null while the addon is asked. */
  items: Items | null;
  /** It failed with nothing to show. */
  failed: boolean;
  error: Error | undefined;
  onPress: (item: MetaPreview) => void;
}) {
  const { t } = useTranslation();
  const typeName = typeLabel(t, source.catalog.type);
  const tagOf = useCallback(() => typeName, [typeName]);
  return (
    <View style={styles.section}>
      <SectionHeader title={typeName} tag={tag} />
      {failed ? (
        <View style={styles.error}>
          <Text style={styles.muted}>
            {describeAddonError(t, error, source.addon.manifest.name)}
          </Text>
          <Button label={t('common.tryAgain')} onPress={() => query.retry()} />
        </View>
      ) : items === null ? (
        <View style={[styles.result, styles.placeholder]}>
          <View style={styles.poster} />
        </View>
      ) : (
        <ResultList items={items} tagOf={tagOf} onPress={onPress} />
      )}
    </View>
  );
});

/** The line that shows or hides each addon's own results under Top results. */
function FoldLine({ open, onPress }: { open: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.fold, pressed && styles.pressed]}
    >
      <Text style={styles.foldText} numberOfLines={1}>
        {t('phone.search.eachAddon')}
      </Text>
      <Icon name={open ? 'up' : 'down'} size={22} color={colors.textMuted} />
    </Pressable>
  );
}

/** Nothing found: a likely spelling, genres to search instead, and Try again if an addon failed. */
function Help({
  term,
  help,
  someFailed,
  canRetry,
  onPick,
  onRetry,
}: {
  term: string;
  help: SearchHelp;
  someFailed: boolean;
  canRetry: boolean;
  onPick: (text: string) => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const meant = help.didYouMean;
  return (
    <View style={styles.help}>
      <Text style={styles.lead}>{t('search.nothingFound', { term })}</Text>
      {meant !== undefined ? (
        <Pressable
          onPress={() => onPick(meant)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.meant, pressed && styles.pressed]}
        >
          <Text style={styles.meantText}>{t('search.didYouMean', { term: meant })}</Text>
        </Pressable>
      ) : null}
      {help.chips.length > 0 ? (
        <>
          <Text style={styles.muted}>{t('search.tryGenres')}</Text>
          <View style={styles.genres}>
            {help.chips.map((chip) => (
              <Chip
                key={chip.label}
                label={chip.label}
                on={false}
                onPress={() => onPick(chip.query)}
              />
            ))}
          </View>
        </>
      ) : null}
      {someFailed ? <Text style={styles.small}>{t('search.someNoAnswer')}</Text> : null}
      {canRetry ? <Button label={t('common.tryAgain')} onPress={onRetry} /> : null}
    </View>
  );
}

type Section =
  | { key: string; kind: 'waiting' }
  | { key: string; kind: 'top'; items: Items }
  | { key: string; kind: 'remote'; index: number }
  | { key: string; kind: 'planned'; index: number }
  | { key: string; kind: 'fold' }
  | { key: string; kind: 'addon'; index: number }
  | { key: string; kind: 'suggestions' };

/** Put the best match and ranked titles first. Keep every catalogue and its retry actions. */
function Results({
  term,
  text,
  kind,
  sources,
  services,
  country,
  onSummary,
  discover,
  onPick,
}: {
  term: string;
  /** The words as typed so far, which suggestions follow before they are searched. */
  text: string;
  kind: Kind;
  sources: readonly CatalogSource[];
  services: Platform[];
  country: string;
  onSummary: (summary: Summary) => void;
  /** Catalogs that can answer what the words mean. */
  discover: readonly DiscoverSource[];
  /** A spelling or genre from the help: search for it instead. */
  onPick: (text: string) => void;
}) {
  const { t } = useTranslation();
  const live = useWatchTaste(true);
  // A query keeps its initial ordering while opening a title and coming back.
  const [taste] = useState(live);
  const smart = useSmartSearch(term, sources, discover, taste);
  const { queries, states, failed, top, plannedLast } = smart;
  const results = useMemo(
    () =>
      kind === 'all'
        ? smart.results
        : smart.results.map((group) => group?.filter((item) => keeps(kind, item.type)) ?? null),
    [smart.results, kind],
  );
  // The understood rows the kind chip keeps.
  const planned = useMemo(
    () => smart.planned.filter((row) => keeps(kind, row.type)),
    [smart.planned, kind],
  );
  // The understood rows' own queries, read here too to know when they have answered.
  const plannedQueries = useMemo(() => planned.map((row) => plannedQuery(row)), [planned]);
  const plannedStates = useQueryStates(plannedQueries);
  // TMDB's rows: those for who or what the words name first, then those for what they mean.
  // A row of one type the chip leaves out is not asked.
  const remote = useMemo(
    () =>
      smart.named.concat(smart.remote).filter((row) => {
        const rowType = remoteRowType(row);
        return rowType === undefined || keeps(kind, rowType);
      }),
    [smart.named, smart.remote, kind],
  );
  const namedCount = useMemo(
    () => remote.filter((row) => smart.named.indexOf(row) !== -1).length,
    [remote, smart.named],
  );
  const remoteStates = useQueryStates(useMemo(() => remote.map((row) => row.query), [remote]));
  const eligible = useMemo(
    () =>
      results.map((items, i) =>
        sources[i]?.addon.manifest.behaviorHints.adult
          ? []
          : (items ?? []).filter(
              (item) => isSearchTitle(item) && (item.type === 'movie' || item.type === 'series'),
            ),
      ),
    [results, sources],
  );
  const suggestions = useMemo(
    () =>
      searchSuggestions(
        text,
        smart.multi,
        MAX_SUGGESTIONS,
        taste,
        eligible.flatMap((group) => group.slice(0, 12)),
      ),
    [text, smart.multi, taste, eligible],
  );
  const [unfolded, setUnfolded] = useState(false);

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
        return twin
          ? `${source.addon.manifest.name} · ${source.catalog.name}`
          : source.addon.manifest.name;
      }),
    [sources],
  );
  const plannedItems = useMemo(
    () =>
      planned.map((row, index) => {
        const data = plannedStates[index]?.data;
        return data ? visibleTitles(data, row.family).slice(0, MAX_ROW_ITEMS) : null;
      }),
    [planned, plannedStates],
  );
  const remoteItems = useMemo(
    () =>
      remote.map((row, index) => {
        const data = remoteStates[index]?.data;
        if (!data) return null;
        // A row like another title holds that title's type: the chip keeps the row or not.
        const rowType = remoteRowType(row, data);
        if (rowType !== undefined && !keeps(kind, rowType)) return [];
        return remoteTitles(data).filter((item) => keeps(kind, item.type));
      }),
    [remote, remoteStates, kind],
  );
  const topItems = useMemo(
    () => (top.status === 'shown' ? top.items.filter((item) => keeps(kind, item.type)) : []),
    [top, kind],
  );
  const best = useMemo(() => {
    const first = topItems[0];
    return first && eligible.some((group) => group.includes(first))
      ? first
      : topResults(smart.understanding, eligible, { taste }, 1)[0];
  }, [topItems, eligible, smart.understanding, taste]);
  const open = useCallback(
    (item: MetaPreview) => {
      recentSearches.add(term);
      openTitle(item);
    },
    [term],
  );

  useEffect(() => {
    if (services.length) return;
    const movies = new Set<string>(),
      series = new Set<string>();
    for (const group of [...results, ...remoteItems, ...plannedItems])
      for (const item of group ?? []) {
        if (item.type === 'movie') movies.add(item.id);
        if (item.type === 'series') series.add(item.id);
      }
    const cover = best ?? plannedItems[0]?.[0] ?? remoteItems[0]?.[0];
    onSummary({
      term,
      kind,
      movie: movies.size,
      series: series.size,
      art: cover?.background ?? cover?.poster,
    });
  }, [term, kind, services.length, onSummary, results, plannedItems, remoteItems, best]);
  const rowFailed = (index: number) => {
    const state = plannedStates[index];
    return state !== undefined && state.status === 'error' && state.data === undefined;
  };
  const remoteFailed = (index: number) => {
    const state = remoteStates[index];
    return state !== undefined && state.status === 'error' && state.data === undefined;
  };
  const searchFound = results.some((items) => (items?.length ?? 0) > 0);
  const plannedFound =
    plannedItems.some((items) => (items?.length ?? 0) > 0) ||
    remoteItems.some((items) => (items?.length ?? 0) > 0);
  // Only while the group is there: it says nothing as it goes.
  const found = searchFound || plannedFound;
  const done =
    smart.settled &&
    results.every((items) => items != null) &&
    plannedItems.every((items, index) => items !== null || rowFailed(index)) &&
    remoteItems.every((items, index) => items !== null || remoteFailed(index));
  const someFailed = failed.some(Boolean);
  const everyFailed = sources.length > 0 && failed.every(Boolean);
  const allFailed = done && !found && everyFailed;
  // TMDB was not reached to say who the words name: Try again asks it again too.
  const multiFailed =
    smart.multiQuery !== null &&
    smart.multi === undefined &&
    smart.multiQuery.get().status === 'error';
  const nothing = done && !found && !allFailed;
  const help = useMemo(
    () => (nothing ? searchHelp(term, discover) : undefined),
    [nothing, term, discover],
  );
  const retryFailed = () => {
    queries.forEach((query, index) => {
      if (failed[index]) query.retry();
    });
    plannedQueries.forEach((query, index) => {
      if (rowFailed(index)) query.retry();
    });
    remote.forEach((row, index) => {
      if (remoteFailed(index)) row.query.retry();
    });
    if (multiFailed) smart.multiQuery?.retry();
  };
  // An addon failed: a note says there may be more. TMDB's rows go quietly, as on the TV.
  const addonFailed = someFailed || planned.some((_, index) => rowFailed(index));
  const canRetry = addonFailed || multiFailed || remote.some((_, index) => remoteFailed(index));

  if (services.length)
    return (
      <RegionalPanel
        term={term}
        smart={smart}
        kind={kind}
        sources={sources}
        services={services}
        country={country}
      />
    );
  const sections: Section[] = [];
  // A TMDB row only adds to what the addons found: it goes quietly when it has nothing.
  const fromTmdb = (index: number) => {
    const items = remoteItems[index];
    return !remoteFailed(index) && !(items && items.length === 0);
  };
  // Until Top results is decided, the addons' sections wait behind the fold, so the list
  // only grows: they never fold away under the finger. With every addon failed it waits on,
  // for Try again, so there is nothing to wait for.
  const waiting = top.status === 'waiting' && sources.length > 0 && !everyFailed;
  if (waiting && !nothing && !allFailed) {
    sections.push({ key: 'waiting', kind: 'waiting' });
  }
  if (topItems.length > 0) sections.push({ key: 'top', kind: 'top', items: topItems });
  if (suggestions.length) sections.push({ key: 'suggestions', kind: 'suggestions' });
  for (let index = 0; index < namedCount; index++) {
    if (fromTmdb(index))
      sections.push({ key: 'remote-' + remote[index]!.key, kind: 'remote', index });
  }
  const understood: Section[] = [];
  for (let index = namedCount; index < remote.length; index++) {
    if (fromTmdb(index)) {
      understood.push({ key: `remote-${remote[index]!.key}`, kind: 'remote', index });
    }
  }
  planned.forEach((row, index) => {
    const items = plannedItems[index];
    // An understood row only adds to what the addons found: it goes quietly when it has nothing.
    if (rowFailed(index) || (items && items.length === 0)) return;
    understood.push({ key: `planned-${row.key}`, kind: 'planned', index });
  });
  // When every addon failed, one message says so instead of a section each.
  const addons: Section[] = [];
  if (!allFailed) {
    sources.forEach((source, index) => {
      const items = results[index];
      if (failed[index] === true || !items || items.length > 0) {
        addons.push({ key: `addon-${source.key}`, kind: 'addon', index });
      }
    });
  }
  const behindFold = waiting || topItems.length > 0;
  const folded: Section[] = [];
  if (addons.length > 0 && behindFold) folded.push({ key: 'fold', kind: 'fold' });
  if (!behindFold || unfolded) folded.push(...addons);
  sections.push(...(plannedLast ? folded.concat(understood) : understood.concat(folded)));
  const renderItem = ({ item: section }: { item: Section }) => {
    switch (section.kind) {
      case 'waiting':
        return (
          <View style={styles.section}>
            <View style={[styles.result, styles.placeholder]}>
              <View style={styles.poster} />
            </View>
          </View>
        );
      case 'top':
        return <TopSection items={section.items} onPress={open} />;
      case 'remote':
        return (
          <RemoteSection
            row={remote[section.index]!}
            answer={remoteStates[section.index]?.data}
            items={remoteItems[section.index] ?? null}
            onPress={open}
          />
        );
      case 'planned':
        return (
          <PlannedSection
            row={planned[section.index]!}
            items={plannedItems[section.index] ?? null}
            onPress={open}
          />
        );
      case 'fold':
        return <FoldLine open={unfolded} onPress={() => setUnfolded((was) => !was)} />;
      case 'addon':
        return (
          <AddonSection
            source={sources[section.index]!}
            tag={tags[section.index]!}
            query={queries[section.index]!}
            items={results[section.index] ?? null}
            failed={failed[section.index] === true}
            error={states[section.index]?.error}
            onPress={open}
          />
        );
      case 'suggestions':
        return <Suggestions items={suggestions} onPick={onPick} />;
    }
  };

  let footer;
  if (allFailed) {
    footer = (
      <Message
        lead={t('search.noAnswer')}
        action={{ label: t('common.tryAgain'), onPress: retryFailed }}
      />
    );
  } else if (nothing && help) {
    footer = (
      <Help
        term={term}
        help={help}
        someFailed={someFailed}
        canRetry={canRetry}
        onPick={onPick}
        onRetry={retryFailed}
      />
    );
  } else if (done && addonFailed) {
    footer = (
      <Message
        lead={t('search.someNoAnswer')}
        action={{ label: t('common.tryAgain'), onPress: retryFailed }}
      />
    );
  }
  return (
    <FlatList
      data={sections}
      keyExtractor={(section) => section.key}
      renderItem={renderItem}
      ListHeaderComponent={
        best ? <BestMatch key={best.type + best.id} item={best} term={term} /> : undefined
      }
      ListFooterComponent={footer}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: space.xxl }}
    />
  );
}

function BrowseShelf({ source }: { source: DiscoverSource }) {
  const { t } = useTranslation();
  const active = useIsFocused();
  const { state } = useDiscoverPage(source, undefined, null, active);
  const items = useMemo(
    () =>
      state.items
        .filter(isSearchTitle)
        .slice(0, 10)
        .map((item) => ({ item, key: item.type + '-' + item.id })),
    [state.items],
  );
  return items.length ? (
    <Row
      title={source.catalog.name + ' ' + typeLabel(t, source.catalog.type)}
      items={items}
      shape={source.catalog.type === 'movie' ? 'poster' : 'landscape'}
      onPress={({ item }) => openTitle(item)}
    />
  ) : null;
}

export function SearchScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [overview, showOverview] = useState(false);
  const [text, setText] = useState('');
  const [summary, report] = useState<Summary>();
  const onSummary = useCallback(
    (next: Summary) =>
      report((old) =>
        old &&
        old.term === next.term &&
        old.kind === next.kind &&
        old.movie === next.movie &&
        old.series === next.series &&
        old.art === next.art
          ? old
          : next,
      ),
    [],
  );
  const [selection, select] = useState<Kind>('all');
  const [chosen, choose] = useState<Platform[]>([]);
  const canFindPeople = useSearchTmdbOn() && !isKidsProfile();
  const lookup = useSyncExternalStore(
    serviceStatus.subscribe,
    () => serviceStatus.get().availability === true,
  );
  const { country, loaded } = useReleaseSettings();
  const setKind = (value: Kind) => {
    if (value === 'sports' || value === 'people') choose([]);
    select(value);
  };
  const [term, setTerm] = useState('');
  const { height: available, fontScale } = useWindowDimensions();
  const resultsCover = !!term && available >= 760 && fontScale <= 1.15;
  const collection = useSyncExternalStore(addonCollection.subscribe, addonCollection.get);
  const sports = useSyncExternalStore(sportsState.subscribe, sportsState.get);
  const recent = useSyncExternalStore(recentSearches.subscribe, recentSearches.get);
  // Once sport is settled too, so a sports addon's search is never asked for the moment
  // before it is known to be one.
  const ready = collection.ready && sports.ready;
  // Sports catalogs leave the general results, as on the TV: the Sports group answers for them.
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
  // The catalogs that can answer what the words mean, without sport. planSearch keeps a kids
  // profile to its own catalogs.
  const discover = useMemo(() => {
    if (!ready) return NO_DISCOVER;
    const leaveOut = sports.homeLeaveOut;
    return discoverSources(collection.addons).filter(
      (source) => !leaveOut?.(source.addon, source.catalog),
    );
  }, [ready, collection.addons, sports.homeLeaveOut]);
  const kind =
    (selection === 'people' && !canFindPeople) || (selection === 'sports' && !sportsSources)
      ? 'all'
      : selection;
  const canFilter = canFindPeople && lookup && loaded && kind !== 'sports' && kind !== 'people';
  const services = canFilter ? chosen : [];
  const current =
    summary?.term === term && summary.kind === kind && !services.length ? summary : undefined;
  const kinds = KINDS.slice();
  if (term && canFindPeople) kinds.push('people');
  if (term && sportsSources) kinds.push('sports');
  const picker = term && canFilter ? <ServicePicker services={services} onApply={choose} /> : null;
  // The kind chip narrows what is asked, as it always has.
  const shownSources = useMemo(
    () => (kind === 'all' ? sources : sources.filter((source) => source.catalog.type === kind)),
    [sources, kind],
  );
  const pick = useCallback((next: string) => {
    setText(next);
    setTerm(termOf(next));
  }, []);
  const kindLabel = (value: Kind) =>
    value === 'people'
      ? 'People'
      : value === 'sports'
        ? t('sports.title')
        : value === 'all'
          ? t('library.all')
          : value === 'movie'
            ? t('library.films')
            : t('library.series');

  useEffect(() => {
    loadRecentSearches();
  }, []);
  // A name from a title's cast: it goes in the box and is searched at once, of every kind.
  useEffect(
    () =>
      takeSearchRequests((next) => {
        setText(next);
        select('all');
        choose([]);
        setTerm(termOf(next));
      }),
    [],
  );
  useEffect(() => {
    const next = termOf(text);
    const timer = setTimeout(
      () => {
        setTerm(next);
        if (!next) {
          select('all');
          choose([]);
        }
      },
      next ? TYPING_PAUSE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <View
      style={[
        styles.screen,
        {
          paddingTop: resultsCover
            ? Math.max(30, insets.top + 4)
            : Math.max(28, insets.top + space.m),
        },
      ]}
    >
      <PageGlow />
      <Masthead search={false} action={{ label: 'Results', onPress: () => showOverview(true) }} />
      {overview && (
        <Sheet visible title="Search results" onClose={() => showOverview(false)}>
          {kinds.map((value) => {
            const n = value === 'movie' || value === 'series' ? current?.[value] : undefined;
            return (
              <SheetOption
                key={value}
                label={value === 'all' ? t('search.topResults') : kindLabel(value)}
                detail={
                  value === 'all'
                    ? term
                    : n === undefined
                      ? undefined
                      : n + (n === 1 ? ' result' : ' results')
                }
                selected={kind === value}
                inlineDetail
                onPress={() => {
                  setKind(value);
                  showOverview(false);
                }}
              />
            );
          })}
        </Sheet>
      )}
      {resultsCover ? (
        <View style={{ marginHorizontal: 17, marginBottom: 17 }}>
          <PageCover title="Search results" category="Home & discovery" src={current?.art} />
        </View>
      ) : (
        <Text style={styles.title} accessibilityRole="header">
          {t('phone.tabs.search')}
        </Text>
      )}
      <View
        testID="search-field"
        style={[
          styles.field,
          resultsCover && styles.coverQuery,
          resultsCover && { top: Math.max(30, insets.top + 4) + 83 },
        ]}
      >
        <OutlineIcon name="search" size={20} color={colors.textMuted} weight={2.2} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('search.placeholder')}
          placeholderTextColor={colors.textSubtle}
          style={styles.input}
          returnKeyType="search"
          autoCorrect={false}
          onFocus={() => reportTyping(true)}
          onBlur={() => reportTyping(false)}
          onSubmitEditing={() => {
            const now = termOf(text);
            setTerm(now);
            if (now) recentSearches.add(now);
          }}
          accessibilityLabel={t('search.label')}
        />
        {text ? (
          <Pressable
            onPress={() => setText('')}
            accessibilityRole="button"
            accessibilityLabel={t('phone.close')}
            style={styles.clearText}
          >
            <OutlineIcon name="close" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {resultsCover ? (
        <View style={styles.shortcuts}>
          {kinds
            .filter((value) => value !== 'sports')
            .map((value) => {
              const count = value === 'movie' || value === 'series' ? current?.[value] : undefined;
              const detail =
                value === 'all'
                  ? term
                  : count
                    ? String(count) + (count === 1 ? ' result' : ' results')
                    : '';
              return (
                <Pressable
                  key={value}
                  testID={'search-kind-' + value}
                  accessibilityLabel={kindLabel(value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: kind === value }}
                  onPress={() => setKind(value)}
                  style={({ pressed }) => [
                    styles.shortcut,
                    kind === value && styles.selected,
                    pressed && styles.pressed,
                  ]}
                >
                  {value === 'people' ? (
                    <Icon name="more" size={17} color={colors.prismTop} />
                  ) : (
                    <OutlineIcon
                      name={value === 'all' ? 'sparkles' : value === 'movie' ? 'info' : 'chevron'}
                      color={colors.prismTop}
                      size={17}
                    />
                  )}
                  <Text numberOfLines={1} style={styles.shortcutName}>
                    {value === 'all' ? t('search.topResults') : kindLabel(value)}
                  </Text>
                  {!!detail && (
                    <Text numberOfLines={1} style={styles.count}>
                      {detail}
                    </Text>
                  )}
                  {value === 'movie' && (
                    <OutlineIcon name="chevron" color={colors.prismTop} size={14} />
                  )}
                </Pressable>
              );
            })}
          {(!!sportsSources || !!picker) && (
            <ChipRow inset={0} keyboardShouldPersistTaps="handled">
              {!!sportsSources && (
                <Chip
                  label={t('sports.title')}
                  on={kind === 'sports'}
                  onPress={() => setKind('sports')}
                />
              )}
              {picker}
            </ChipRow>
          )}
        </View>
      ) : (
        <ChipRow
          style={styles.chips}
          selected={kinds.indexOf(kind)}
          keyboardShouldPersistTaps="handled"
        >
          {kinds.map((value) => (
            <Chip
              key={value}
              label={kindLabel(value)}
              on={kind === value}
              onPress={() => setKind(value)}
            />
          ))}
          {picker}
        </ChipRow>
      )}
      {!ready ? null : sources.length === 0 && !sportsSources ? (
        <Message lead={t('search.noAddons')} />
      ) : term && kind === 'sports' && sportsSources ? (
        <SportsPanel key={term} term={term} sources={sportsSources} />
      ) : term && kind === 'people' ? (
        <PeoplePanel key={term} term={term} />
      ) : term ? (
        <Results
          key={JSON.stringify([term, kind, country, services])}
          term={term}
          text={text}
          kind={kind}
          sources={shownSources}
          services={services}
          onSummary={onSummary}
          country={country}
          discover={discover}
          onPick={pick}
        />
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled">
          {recent.length > 0 && (
            <View style={styles.recent}>
              <Text style={styles.heading}>{t('search.recent')}</Text>
              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pills}
              >
                {recent.map((entry) => (
                  <Pressable
                    key={entry}
                    onPress={() => {
                      setText(entry);
                      setTerm(entry);
                    }}
                    style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}
                    accessibilityRole="button"
                  >
                    <Icon name="search" size={18} color={colors.textSubtle} />
                    <Text style={styles.recentText}>{entry}</Text>
                  </Pressable>
                ))}
                <Button
                  kind="quiet"
                  label={t('search.clearRecent')}
                  onPress={() => recentSearches.clear()}
                  style={styles.clear}
                />
              </ScrollView>
            </View>
          )}
          {!isKidsProfile() &&
            ['movie', 'series'].map((type) => {
              if (kind !== 'all' && kind !== type) return null;
              const source = discover.find(
                ({ catalog, addon }) =>
                  catalog.type === type &&
                  !addon.manifest.behaviorHints.adult &&
                  canPersonalizeCatalog(catalog),
              );
              return source ? <BrowseShelf key={type} source={source} /> : null;
            })}
          {!recent.length && <Message lead={t('search.hint')} />}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  title: {
    ...type.display,
    fontSize: 26,
    lineHeight: 32,
    color: colors.text,
    paddingHorizontal: gutter,
    marginBottom: 17,
  },
  field: {
    marginHorizontal: gutter,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.control,
    borderRadius: 10,
    paddingLeft: 14,
    borderColor: colors.prismTop,
    borderWidth: 1,
    paddingRight: 6,
  },
  coverQuery: { position: 'absolute', left: 13, right: 13, marginHorizontal: 17, minHeight: 48 },
  shortcuts: { marginHorizontal: 17, marginBottom: 7, gap: 7 },
  count: { ...type.meta, color: colors.prismTop, fontWeight: '700', maxWidth: '55%' },
  shortcut: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    paddingHorizontal: 14,
    gap: 10,
    backgroundColor: colors.surface1,
  },
  shortcutName: { ...type.label, flex: 1, color: colors.text },
  selected: { backgroundColor: '#38294f' },
  input: { flex: 1, ...type.body, fontSize: 16, fontWeight: '600', color: colors.text },
  clearText: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ChipRow keeps both strips from giving up height to the list below them.
  chips: { marginTop: 14, marginBottom: space.s },
  suggestions: { marginTop: space.s },
  section: { paddingHorizontal: gutter, paddingTop: space.m, gap: space.m },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  sectionTitle: { ...type.heading, color: colors.text, flexShrink: 1 },
  sectionTag: { ...type.small, color: colors.prismTop, flexShrink: 1 },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: radius.l,
    backgroundColor: colors.surface1,
    padding: 8,
  },
  placeholder: { opacity: 0.6 },
  poster: {
    width: phone.resultPosterW,
    height: phone.resultPosterH,
    borderRadius: radius.m,
    backgroundColor: colors.surface2,
  },
  resultText: { flex: 1, gap: space.xs, paddingRight: 4 },
  resultName: { ...type.body, fontSize: 16, fontWeight: '700', color: colors.text },
  resultFacts: { ...type.meta, color: colors.textMuted },
  more: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  fold: {
    marginHorizontal: gutter,
    marginTop: space.l,
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    borderRadius: radius.m,
    backgroundColor: colors.surface1,
    paddingHorizontal: 14,
  },
  foldText: { ...type.label, fontSize: 16, color: colors.text, flex: 1 },
  help: { padding: space.xl, gap: space.m, alignItems: 'flex-start' },
  lead: { ...type.body, color: colors.textMuted },
  meant: { minHeight: touch.min, justifyContent: 'center' },
  meantText: { ...type.label, fontSize: 16, color: colors.accent },
  genres: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  small: { ...type.small, color: colors.textSubtle },
  recent: { paddingHorizontal: gutter, paddingTop: space.s, gap: space.xs },
  heading: { ...type.meta, color: colors.prismTop },
  pills: { gap: space.s, alignItems: 'center' },
  recentRow: {
    flexDirection: 'row',
    gap: space.s,
    alignItems: 'center',
    backgroundColor: colors.surface2,
    paddingHorizontal: space.m,
    borderRadius: 24,
    minHeight: touch.chip,
  },
  pressed: { opacity: 0.6 },
  recentText: { ...type.label, color: colors.text },
  clear: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  error: { gap: space.s, alignItems: 'flex-start' },
  muted: { ...type.body, color: colors.textMuted },
});
