import { rateTitle, loadSignals } from '@tv/data/recommendation-signals';
import { phone } from '@brand/tokens/design';
import { kidsDetailsAllowed, tmdbImageUrl } from '@bannertv/core';
import type { MetaDetail, MetaPreview, Video } from '@bannertv/protocol';
import { addonClient } from '@tv/data/addons';
import { describeAddonError, formatDate, metaFacts } from '@tv/data/describe';
import { library, watchedSet } from '@tv/data/library';
import { isWatched, markEpisodes, markFilm } from '@tv/data/marks';
import { progress } from '@tv/data/playback';
import { activeProfile, isKidsProfile } from '@tv/data/profiles';
import { useSimilarTitles } from '@tv/data/use-similar-titles';
import { tmdbClient, useTmdbDetails } from '@tv/data/tmdb';
import { useQuery } from '@tv/data/use-query';
import { resolutionLabel } from '@tv/player/describe';
import { streamFinder } from '@tv/player/finder';
import { OPEN_PAGE_REST_MS, usePrefetch } from '@tv/player/prefetch';
import { formatTime } from '@tv/player/media';
import { playTrailer } from '@tv/platform/youtube';
import {
  defaultSeason,
  episodeState,
  groupSeasons,
  type MarkOffer,
  markOffer,
  openingEpisode,
  type Season,
  type StartPoint,
  startPoint,
  type StartReader,
  startReader,
} from '@tv/screens/details/seasons';
import { Avatar } from '../ui/Avatar';
import { router, useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack, openCatalog, openPlayer, openStreams, openTitle } from '../nav/routes';
import { Artwork } from '../ui/Artwork';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { ChipRow } from '../ui/ChipRow';
import { Icon, type IconName, OutlineIcon } from '../ui/icons';
import { Sheet, SheetOption } from '../ui/Sheet';
import { readWatchHandoff, type WatchHandoff } from '@bannertv/protocol';
import { PhoneWatchSheet } from './PhoneWatchSheet';
import { CastList, GenreLinks } from './TitleLinks';
import { colors, radius, space, touch, type } from '../ui/theme';
import { Row, type RowItem } from '../ui/Row';
import { phoneArt } from '../ui/Tile';

/** Icon-only list toggle retains the title-specific spoken label. */
function ActionTile({
  label,
  icon,
  onPress,
  accessibilityLabel,
  compact = false,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  accessibilityLabel?: string;
  compact?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.tile,
        compact && styles.compact,
        pressed && styles.tilePressed,
      ]}
    >
      <Icon name={icon} size={20} color={colors.text} />
      {!compact && <Text style={styles.tileLabel}>{label}</Text>}
    </Pressable>
  );
}

type ReadyState = 'none' | 'finding' | 'ready' | 'nothing';

/**
 * Under Play: whether the stream Play will start has been found ("Best stream ready · 1080p").
 * It reads the finder Details' prefetch started and draws again only when the line's words
 * change, not on every addon's answer.
 */
function StreamReady({ type: titleType, videoId }: { type: string; videoId: string }) {
  const { t } = useTranslation();
  const finder = useMemo(() => streamFinder(titleType, videoId), [titleType, videoId]);
  const line = useSyncExternalStore(finder.subscribe, () => {
    const state = finder.get();
    const best = state.candidates[0];
    const kind: ReadyState = state.settled
      ? best
        ? 'ready'
        : 'nothing'
      : state.pending > 0 || state.entries.length > 0
        ? 'finding'
        : 'none';
    const quality = kind === 'ready' ? (resolutionLabel(best?.facts.resolution) ?? '') : '';
    return `${kind}|${quality}`;
  });
  const [kind, quality] = line.split('|') as [ReadyState, string];
  if (kind === 'none') return null;
  const text =
    kind === 'ready'
      ? [t('phone.streamReady'), quality].filter(Boolean).join(' · ')
      : kind === 'finding'
        ? t('phone.findingStream')
        : t('phone.noStreamYet');
  return (
    <View style={styles.ready} accessibilityLiveRegion="polite">
      <View
        style={[
          styles.readyDot,
          kind === 'ready' && styles.readyDotOn,
          kind === 'nothing' && styles.readyDotOff,
        ]}
      />
      {/* Two lines, so "All streams has the full list" still shows with large text. */}
      <Text style={styles.readyText} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

function SimilarRow({ item }: { item: MetaPreview }) {
  const { t } = useTranslation();
  const active = useIsFocused();
  const { available, items, failed, browse, retry } = useSimilarTitles(item, active);
  const tiles = useMemo<RowItem[] | null>(
    () => items?.map((other) => ({ item: other, key: `${other.type}:${other.id}` })) ?? null,
    [items],
  );
  if (!available || (!failed && items?.length === 0)) return null;
  return (
    <Row
      title={t('browsing.similarTitles')}
      tag={item.genres.slice(0, 2).join(' · ')}
      items={tiles}
      shape="poster"
      onPress={(entry) => openTitle(entry.item)}
      {...(failed
        ? {
            footer: (
              <View style={styles.actions}>
                <Text style={styles.body}>{t('browsing.similarUnavailable')}</Text>
                <Button label={t('common.tryAgain')} onPress={retry} />
              </View>
            ),
          }
        : {})}
      {...(browse
        ? {
            seeAllLabel: t('home.seeAll'),
            onSeeAll: () =>
              openCatalog({
                transportUrl: browse.addon.transportUrl,
                type: item.type,
                catalogId: browse.catalog.id,
                genre: browse.genre,
                title: t('phone.moreFrom', {
                  genre: browse.genre,
                  addon: browse.addon.manifest.name,
                }),
              }),
          }
        : {})}
    />
  );
}

/** The season each title last showed, for this run. */
const shownSeason = new Map<string, number>();

/** The Play button's words for where a series' page sends the viewer, as on the TV. */
function startLabel(t: ReturnType<typeof useTranslation>['t'], point: StartPoint): string {
  const { season, episode } = point.video;
  const numbered = season !== undefined && episode !== undefined;
  if (point.kind === 'resume') {
    return numbered
      ? t('details.resumeEpisode', { season, episode })
      : t('details.resumeFrom', { time: formatTime(point.at) });
  }
  if (point.kind === 'next') {
    return numbered ? t('home.nextEpisodeNote', { season, episode }) : t('home.nextNote');
  }
  return numbered ? t('browsing.playEpisode', { season, episode }) : t('phone.play');
}

function seasonLabel(t: ReturnType<typeof useTranslation>['t'], season: Season): string {
  if (season.number === null) return t('details.episodes');
  if (season.number === 0) return t('details.specials');
  return t('details.season', { number: season.number });
}

const EpisodeRow = memo(function EpisodeRow({
  fullList = false,
  video,
  index,
  extra,
  now,
  onPlay,
  onHold,
}: {
  fullList?: boolean;
  video: Video;
  index: number;
  extra?: { name?: string; overview?: string; stillPath?: string };
  now: number;
  onPlay: (video: Video) => void;
  /** A long press: mark it, or its season, watched or not. */
  onHold: (video: Video) => void;
}) {
  const { t } = useTranslation();
  useSyncExternalStore(watchedSet.subscribe, watchedSet.version);
  useSyncExternalStore(progress.subscribe, progress.version);
  const number = video.episode ?? index + 1;
  const name = video.title || extra?.name;
  const title = name
    ? t('details.episodeTitle', { number, title: name })
    : t('details.untitledEpisode', { number });
  const thumbnail = video.thumbnail ?? tmdbImageUrl(extra?.stillPath, 'w300');
  const overview = video.overview || extra?.overview;
  const state = episodeState(video, progress.get(video.id), watchedSet.has(video.id), now);
  const date = video.released
    ? state.kind === 'upcoming'
      ? t('details.airs', { date: formatDate(video.released) })
      : formatDate(video.released)
    : '';
  const upcoming = state.kind === 'upcoming';
  return (
    <Pressable
      onPress={() => onPlay(video)}
      onLongPress={() => onHold(video)}
      disabled={upcoming}
      accessibilityRole="button"
      accessibilityLabel={[title, date, state.kind === 'watched' ? t('details.watched') : '']
        .filter(Boolean)
        .join(', ')}
      style={({ pressed }) => [
        styles.episode,
        fullList && styles.listEpisode,
        pressed && styles.pressed,
        upcoming && styles.dim,
      ]}
    >
      <View testID={fullList ? 'episode-still' : undefined} style={fullList && styles.listStill}>
        <Artwork
          src={thumbnail}
          seed={video.id}
          style={fullList ? styles.listStill : styles.still}
          fallback={<Icon name="play" size={28} color={colors.textMuted} />}
        />
        {state.kind === 'watched' ? (
          <View style={styles.tick}>
            <Icon name="check" size={16} color={colors.bg} />
          </View>
        ) : null}
        {state.kind === 'started' ? (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round(state.fraction * 100)}%` }]} />
          </View>
        ) : null}
      </View>
      <View style={[styles.episodeText, fullList && styles.listCopy]}>
        <Text style={styles.episodeTitle} numberOfLines={2}>
          {title}
        </Text>
        {date ? <Text style={styles.episodeDate}>{date}</Text> : null}
        {overview ? (
          <Text style={styles.episodeOverview} numberOfLines={3}>
            {overview}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});

export function TitleScreen({
  type: titleType,
  showList = false,
  id,
  preview,
}: {
  type: string;
  id: string;
  showList?: boolean;
  preview?: MetaPreview;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compactActions = width / Math.max(1, fontScale) >= 378;
  const query = useMemo(() => addonClient.meta(titleType, id), [titleType, id]);
  const state = useQuery(query);
  const meta: MetaDetail | undefined = state.data;
  const item: MetaPreview | undefined = meta ?? preview;
  const failed = state.status === 'error' && !meta;
  const tmdb = useTmdbDetails(titleType, id);
  const extra = tmdb.details;
  const [now] = useState(Date.now);
  const [expanded, setExpanded] = useState(false);

  // Kids: the TV's Details rule, shared in core.
  const kids = isKidsProfile();
  const kidsMax = activeProfile()?.kids;
  const kidsDecided = !kids || (meta !== undefined && tmdb.settled);
  const kidsAllowed =
    !kids || (kidsDecided && meta !== undefined && kidsDetailsAllowed(meta, extra, kidsMax));

  const isMovie = titleType === 'movie';
  const hasEpisodes = !isMovie && meta !== undefined && meta.videos.length > 0;
  const canWatch = kidsAllowed && (isMovie || (meta !== undefined && !hasEpisodes));
  const watchVideoId = canWatch ? (meta?.behaviorHints.defaultVideoId ?? id) : null;

  useSyncExternalStore(progress.subscribe, progress.version);
  useSyncExternalStore(library.subscribe, library.version);
  useSyncExternalStore(watchedSet.subscribe, watchedSet.version);
  useEffect(() => {
    void progress.load();
  }, []);
  useEffect(() => {
    if (item && library.has(item.id)) void library.refresh(item);
  }, [item]);

  const resumeAt = watchVideoId === null ? undefined : progress.resumeAt(watchVideoId);
  // A series opens where the viewer is up to, with the same rules as the TV's Details.
  const seasons = useMemo(() => (meta ? groupSeasons(meta.videos) : []), [meta]);
  const reader: StartReader | undefined =
    hasEpisodes && kidsAllowed ? startReader(progress, watchedSet, id) : undefined;
  const start = reader && meta ? startPoint(meta, seasons, reader, now) : undefined;

  const primaryVideoId = watchVideoId ?? start?.video.id ?? null;
  // Nothing here moves focus: what Play plays is looked up once the page has been open a moment.
  usePrefetch(
    titleType,
    kidsAllowed ? primaryVideoId : null,
    item?.runtime,
    undefined,
    OPEN_PAGE_REST_MS,
  );

  const [seasonIndex, setSeasonIndex] = useState<number | null>(null);
  const shownIndex =
    seasonIndex ??
    shownSeason.get(id) ??
    (reader
      ? openingEpisode(seasons, start, reader).season
      : seasons.length > 0
        ? defaultSeason(seasons)
        : 0);
  const season = seasons[Math.min(shownIndex, seasons.length - 1)];
  const seasonQuery = useMemo(
    () =>
      extra?.kind === 'tv' && season?.number !== null && season?.number !== undefined
        ? tmdbClient.season(extra.tmdbId, season.number)
        : null,
    [extra, season],
  );
  const seasonExtras = useQuery(seasonQuery).data;
  // The episode long-pressed, while its sheet shows what marking it offers.
  const [tools, showTools] = useState(false);
  const [episodes, showEpisodes] = useState(showList);
  const [rating, showRating] = useState(false);
  const [held, setHeld] = useState<Video | null>(null);
  const [handoff, setHandoff] = useState<WatchHandoff | null>(null);
  const handoffFor = (videoId: string | null) =>
    !kids && videoId
      ? readWatchHandoff({
          type: titleType,
          metaId: id,
          videoId,
          startAt: Math.floor(progress.resumeAt(videoId) ?? 0),
        })
      : undefined;
  const primaryHandoff = handoffFor(primaryVideoId);
  const heldHandoff = handoffFor(held?.id ?? null);
  const offer: MarkOffer | null = held && season ? markOffer(held, season, isWatched, now) : null;
  const route = { metaId: id, type: titleType };

  const play = (videoId: string, startAt?: number) => {
    if (!item) return;
    openPlayer({
      type: titleType,
      metaId: id,
      videoId,
      preview: item,
      ...(startAt !== undefined ? { startAt } : {}),
    });
  };

  if (!item) {
    return (
      <View style={[styles.screen, styles.centre]}>
        {failed ? (
          <View style={styles.failed}>
            <Text style={styles.body}>{describeAddonError(t, state.error, t('rail.addons'))}</Text>
            <Button label={t('common.tryAgain')} onPress={() => query.retry()} />
            <Button label={t('common.back')} kind="quiet" onPress={goBack} />
          </View>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </View>
    );
  }

  const backdrop = item.background ?? (extra?.backdropPath ? undefined : item.poster);
  const backdropSrc = phoneArt(backdrop) ?? tmdbImageUrl(extra?.backdropPath, 'w1280');
  const facts = [...metaFacts(t, item), extra?.network].filter(Boolean).join(' · ');
  const certificate = extra?.certificate;
  const saved = library.has(item.id);
  const logoSrc = phoneArt(item.logo) ?? tmdbImageUrl(extra?.logoPath, 'w500');
  const title = (
    <Text style={styles.name} accessibilityRole="header">
      {item.name}
    </Text>
  );
  const trailer = item.trailers[0];
  const heroHeight = Math.max(
    phone.backdropH,
    Math.min(445, Math.round(width * 1.075)),
    Math.round((width * 9) / 16) + insets.top,
  );

  const viewer = activeProfile();
  const credits = (
    <>
      {' '}
      <GenreLinks item={item} type={titleType} />
      <CastList people={extra?.cast} names={meta?.cast ?? []} />
      {meta && meta.directors.length > 0 ? (
        <Text style={styles.facts}>
          {t('details.directors', { names: meta.directors.join(', ') })}
        </Text>
      ) : null}
    </>
  );
  const header = (
    <View>
      <View testID="title-art" style={{ height: heroHeight }}>
        <Artwork
          src={backdropSrc}
          retrySrc={backdrop}
          seed={item.id}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={['rgba(10,8,18,0.32)', 'rgba(10,8,18,0)', colors.bg]}
          locations={[0, 0.44, 1]}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          style={[styles.back, { top: Math.max(37, insets.top + space.s) }]}
        >
          <OutlineIcon name="back" size={22} weight={2.4} />
        </Pressable>
        <View style={[styles.titleTools, { top: Math.max(35, insets.top + space.s) }]}>
          {!kids && kidsAllowed && primaryVideoId !== null && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Title actions"
              onPress={() => showTools(true)}
              style={styles.moreDoor}
            >
              <Text style={styles.moreText}>··· More</Text>
            </Pressable>
          )}
          <Pressable
            style={styles.headerIcon}
            accessibilityRole="button"
            accessibilityLabel={t('phone.tabs.search')}
            onPress={() => router.navigate('/search')}
          >
            <OutlineIcon name="search" size={22} />
          </Pressable>
          {viewer && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('phone.switchProfile')}
              style={styles.headerIcon}
              onPress={() => router.push('/profiles')}
            >
              <Avatar profile={viewer} size={33} round />
            </Pressable>
          )}
        </View>
      </View>
      <View style={[styles.body, { marginTop: -Math.min(201, heroHeight * 0.48) }]}>
        {logoSrc ? (
          <View accessible accessibilityRole="header" accessibilityLabel={item.name}>
            <Artwork
              key={logoSrc}
              src={logoSrc}
              retrySrc={item.logo}
              seed={item.id}
              style={styles.logo}
              contentFit="contain"
              backdrop={false}
              fallback={title}
            />
          </View>
        ) : (
          title
        )}
        {facts || certificate ? (
          <View style={styles.factsRow}>
            {facts ? <Text style={styles.factsLine}>{facts}</Text> : null}
            {certificate ? <Text style={styles.certificate}>{certificate}</Text> : null}
          </View>
        ) : null}
        {item.description ? (
          <Pressable onPress={() => setExpanded((open) => !open)} accessibilityRole="button">
            <Text
              style={[styles.description, hasEpisodes && styles.seriesBlurb]}
              numberOfLines={expanded ? undefined : 3}
            >
              {item.description}
            </Text>
          </Pressable>
        ) : null}

        {kids && kidsDecided && !kidsAllowed ? (
          <Text style={styles.notice}>{t('kids.notForKids')}</Text>
        ) : null}

        <View style={styles.actions}>
          <View testID="title-actions" style={styles.primaryRow}>
            {watchVideoId !== null ? (
              <Button
                kind="play"
                icon="play"
                label={
                  resumeAt === undefined
                    ? t('phone.play')
                    : t('details.resumeFrom', { time: formatTime(resumeAt) })
                }
                accessibilityLabel={
                  resumeAt === undefined
                    ? t('details.watch')
                    : t('details.resumeFrom', { time: formatTime(resumeAt) })
                }
                onPress={() => play(watchVideoId)}
                style={styles.main}
              />
            ) : null}
            {start ? (
              <Button
                kind="play"
                icon="play"
                label={startLabel(t, start)}
                onPress={() => play(start.video.id, start.kind === 'again' ? 0 : undefined)}
                style={styles.main}
              />
            ) : null}
            {primaryVideoId !== null && kidsAllowed ? (
              <ActionTile
                icon="layers"
                label={compactActions ? t('phone.sources') : t('details.allStreams')}
                accessibilityLabel={t('details.allStreams')}
                onPress={() =>
                  openStreams({
                    type: titleType,
                    metaId: id,
                    videoId: primaryVideoId,
                    preview: item,
                  })
                }
              />
            ) : null}
            <ActionTile
              compact={compactActions}
              icon={saved ? 'check' : 'plus'}
              label={saved ? t('library.remove') : t('library.add')}
              accessibilityLabel={
                saved
                  ? t('library.removeLabel', { name: item.name })
                  : t('library.addLabel', { name: item.name })
              }
              onPress={() => void (saved ? library.remove(item.id) : library.add(meta ?? item))}
            />
          </View>
          {primaryVideoId !== null && kidsAllowed ? (
            <StreamReady type={titleType} videoId={primaryVideoId} />
          ) : null}
          <View style={styles.actionRow}>
            {primaryHandoff && (
              <Button
                label={t('phoneWatch.send')}
                kind="quiet"
                style={styles.handoff}
                onPress={() => setHandoff(primaryHandoff)}
              />
            )}

            {watchVideoId !== null && resumeAt !== undefined ? (
              <ActionTile
                icon="replay10"
                label={t('details.startOver')}
                onPress={() => play(watchVideoId, 0)}
              />
            ) : null}
            {watchVideoId !== null ? (
              <ActionTile
                icon={isWatched(watchVideoId) ? 'check' : 'unchecked'}
                label={t('browsing.watched')}
                accessibilityLabel={
                  isWatched(watchVideoId)
                    ? t('browsing.markTitleUnwatched', { name: item.name })
                    : t('browsing.markTitleWatched', { name: item.name })
                }
                onPress={() => markFilm(route, item, meta, watchVideoId, !isWatched(watchVideoId))}
              />
            ) : null}
            {!kids && !item.sport && (isMovie || titleType === 'series') && (
              <Button
                label="Rate"
                kind="quiet"
                onPress={() => {
                  void loadSignals().then(() => showRating(true));
                }}
              />
            )}
            {trailer && kidsAllowed ? (
              <ActionTile
                icon="movie"
                label={t('details.trailer')}
                onPress={() => void playTrailer(trailer)}
              />
            ) : null}
          </View>
        </View>

        {failed ? (
          <View style={styles.failed}>
            <Text style={styles.facts}>{describeAddonError(t, state.error, t('rail.addons'))}</Text>
            <Button label={t('common.tryAgain')} onPress={() => query.retry()} />
          </View>
        ) : null}

        <Sheet
          page={{ category: 'Titles & sources', src: backdropSrc ?? item.poster }}
          visible={rating && !kids}
          title="Rate this title"
          onClose={() => showRating(false)}
        >
          <SheetOption
            label="Like"
            onPress={() => {
              rateTitle(item, 'like');
              showRating(false);
            }}
          />
          <SheetOption
            label="Dislike"
            onPress={() => {
              rateTitle(item, 'dislike');
              showRating(false);
            }}
          />
          <SheetOption
            label="Clear rating"
            onPress={() => {
              rateTitle(item, undefined);
              showRating(false);
            }}
          />
        </Sheet>
        {!hasEpisodes && credits}
        {hasEpisodes && kidsAllowed && season && (
          <View style={styles.episodeHead}>
            <Text style={styles.sectionTitle}>Episodes</Text>
            <Button kind="quiet" label="All episodes" onPress={() => showEpisodes(true)} />
          </View>
        )}
        {hasEpisodes && kidsAllowed && seasons.length > 1 ? (
          // Out to the screen's edges, and opening on the season the viewer is up to.
          <ChipRow bleed selected={shownIndex} style={styles.seasons}>
            {seasons.map((option, index) => (
              <Chip
                key={`${option.number}`}
                label={seasonLabel(t, option)}
                on={index === shownIndex}
                onPress={() => {
                  shownSeason.set(id, index);
                  setSeasonIndex(index);
                }}
              />
            ))}
          </ChipRow>
        ) : hasEpisodes && kidsAllowed && season ? (
          <Text style={styles.sectionTitle}>{seasonLabel(t, season)}</Text>
        ) : null}
        {!isMovie && meta && !hasEpisodes && !canWatch && kidsAllowed ? (
          <Text style={styles.facts}>{t('details.noEpisodes')}</Text>
        ) : null}
      </View>
    </View>
  );

  const onMark = (whole: boolean) => {
    const target = held;
    setHeld(null);
    if (!target || !offer || !meta) return;
    // The list stays on this season, though the marks move where the viewer is up to.
    setSeasonIndex(shownIndex);
    if (whole) markEpisodes(route, meta, offer.out, !offer.allWatched);
    else markEpisodes(route, meta, [target], !offer.watched);
  };

  return (
    <>
      <FlatList
        style={styles.screen}
        data={hasEpisodes && kidsAllowed && season ? season.videos : []}
        keyExtractor={(video, index) => `${index}:${video.id}`}
        ListHeaderComponent={header}
        ListFooterComponent={
          kidsAllowed ? (
            <>
              {hasEpisodes && <View style={styles.body}>{credits}</View>}
              <SimilarRow item={item.genres.length ? item : (preview ?? item)} />
            </>
          ) : undefined
        }
        renderItem={({ item: video, index }) => (
          <EpisodeRow
            video={video}
            index={index}
            {...(video.episode !== undefined && seasonExtras?.[video.episode]
              ? { extra: seasonExtras[video.episode] }
              : {})}
            now={now}
            onPlay={(target) => play(target.id)}
            onHold={setHeld}
          />
        )}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        initialNumToRender={8}
        windowSize={9}
      />
      <Sheet
        visible={tools && !kids && kidsAllowed}
        page={{ category: 'Titles & sources', src: backdropSrc ?? item.poster }}
        title="Title actions"
        onClose={() => showTools(false)}
      >
        {primaryVideoId !== null && (
          <>
            <SheetOption
              label={
                resumeAt === undefined
                  ? 'Play'
                  : t('details.resumeFrom', { time: formatTime(resumeAt) })
              }
              onPress={() => {
                showTools(false);
                play(primaryVideoId);
              }}
            />
            <SheetOption
              label="Start over"
              onPress={() => {
                showTools(false);
                play(primaryVideoId, 0);
              }}
            />
            <SheetOption
              label="Streams"
              onPress={() => {
                showTools(false);
                openStreams({
                  type: titleType,
                  metaId: id,
                  videoId: primaryVideoId,
                  preview: item,
                });
              }}
            />
          </>
        )}
        <SheetOption
          label={saved ? t('library.remove') : t('library.add')}
          onPress={() => {
            showTools(false);
            void (saved ? library.remove(item.id) : library.add(meta ?? item));
          }}
        />
        {trailer && (
          <SheetOption
            label={t('details.trailer')}
            onPress={() => {
              showTools(false);
              void playTrailer(trailer);
            }}
          />
        )}
        {watchVideoId !== null && (
          <SheetOption
            label={isWatched(watchVideoId) ? 'Mark unwatched' : 'Mark as watched'}
            onPress={() => {
              showTools(false);
              markFilm(route, item, meta, watchVideoId, !isWatched(watchVideoId));
            }}
          />
        )}
        {!item.sport && (isMovie || titleType === 'series') && (
          <SheetOption
            label="Rate this title"
            onPress={() => {
              showTools(false);
              void loadSignals().then(() => showRating(true));
            }}
          />
        )}
        {primaryHandoff && (
          <SheetOption
            label="Watch on TV"
            onPress={() => {
              showTools(false);
              setHandoff(primaryHandoff);
            }}
          />
        )}
      </Sheet>
      <Sheet
        visible={episodes && kidsAllowed && !!season}
        page={{}}
        title={'Episodes · ' + item.name}
        onClose={() => showEpisodes(false)}
      >
        {episodes && season && (
          <>
            <View style={styles.listSeasons}>
              <ChipRow selected={shownIndex}>
                {seasons.map((s, i) => (
                  <Chip
                    key={i}
                    label={seasonLabel(t, s)}
                    on={i === shownIndex}
                    onPress={() => {
                      shownSeason.set(id, i);
                      setSeasonIndex(i);
                    }}
                  />
                ))}
              </ChipRow>
            </View>
            {season.videos.map((v, i) => (
              <EpisodeRow
                fullList
                key={v.id}
                video={v}
                index={i}
                now={now}
                onPlay={(target) => {
                  showEpisodes(false);
                  play(target.id);
                }}
                onHold={(target) => {
                  showEpisodes(false);
                  setHeld(target);
                }}
              />
            ))}
          </>
        )}
      </Sheet>
      {handoff && <PhoneWatchSheet offer={handoff} onClose={() => setHandoff(null)} />}
      <Sheet
        page={{ category: 'Titles & sources', src: backdropSrc ?? item.poster }}
        visible={offer !== null}
        {...(held
          ? { title: held.title || t('details.untitledEpisode', { number: held.episode ?? 1 }) }
          : {})}
        onClose={() => setHeld(null)}
      >
        {offer ? (
          <>
            {heldHandoff && (
              <SheetOption
                label={t('phoneWatch.send')}
                onPress={() => {
                  setHeld(null);
                  setHandoff(heldHandoff);
                }}
              />
            )}
            <SheetOption
              label={offer.watched ? t('browsing.markUnwatched') : t('browsing.markWatched')}
              onPress={() => onMark(false)}
            />
            {offer.season !== undefined ? (
              <SheetOption
                label={
                  offer.allWatched
                    ? t('browsing.markSeasonUnwatched', { season: offer.season })
                    : t('browsing.markSeasonWatched', { season: offer.season })
                }
                onPress={() => onMark(true)}
              />
            ) : null}
          </>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  titleTools: {
    position: 'absolute',
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  headerIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  moreDoor: {
    minWidth: 73,
    paddingHorizontal: 10,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.glass,
  },
  moreText: { ...type.label, color: colors.text },
  episodeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  screen: { flex: 1, backgroundColor: colors.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  back: {
    position: 'absolute',
    left: space.l,
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    backgroundColor: colors.control,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: colors.line,
    borderWidth: 1,
  },
  body: { paddingHorizontal: 20, gap: space.s },
  logo: { width: 205, height: 61, justifyContent: 'center' },
  name: { ...type.display, color: colors.text },
  factsRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m },
  factsLine: { ...type.meta, fontWeight: '600', color: colors.text, flexShrink: 1 },
  certificate: {
    ...type.small,
    fontWeight: '700',
    color: colors.textMuted,
    borderWidth: 1,
    borderColor: colors.textSubtle,
    borderRadius: radius.s,
    paddingHorizontal: space.s,
    paddingVertical: 1,
  },
  facts: { ...type.meta, color: colors.textMuted },
  notice: { ...type.body, color: colors.text },
  actions: { gap: space.s },
  primaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, alignItems: 'stretch' },
  main: { flexGrow: 1, minHeight: 44, borderRadius: 10, paddingHorizontal: 12 },
  compact: { width: touch.min, flexGrow: 0, paddingHorizontal: 0 },
  handoff: { minHeight: touch.min, paddingHorizontal: space.s, alignSelf: 'flex-start' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  ready: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: 2 },
  readyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textSubtle },
  readyDotOn: { backgroundColor: colors.accent },
  readyDotOff: { backgroundColor: colors.danger },
  readyText: { ...type.meta, fontWeight: '600', color: colors.textSoft, flexShrink: 1 },
  tile: {
    flexDirection: 'row',
    flexGrow: 1,
    maxWidth: '100%',
    minHeight: 44,
    paddingVertical: space.s,
    borderRadius: radius.l,
    backgroundColor: 'rgba(255,255,255,.1)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.s,
    borderColor: colors.line,
    borderWidth: 1,
  },
  tilePressed: { backgroundColor: colors.raised },
  tileLabel: {
    ...type.meta,
    flexShrink: 1,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  failed: { gap: space.s, alignItems: 'flex-start' },
  description: {
    ...type.meta,
    fontSize: 15,
    color: colors.textSoft,
    marginBottom: 0,
    lineHeight: 17.33,
  },
  seriesBlurb: { minHeight: 74 },
  seasons: { marginTop: 0 },
  sectionTitle: { ...type.heading, color: colors.text, marginTop: space.l },
  episode: {
    flexDirection: 'row',
    gap: space.m,
    paddingHorizontal: 0,
    paddingVertical: 0,
    marginHorizontal: 20,
    marginVertical: 5,
    borderRadius: radius.l,
    backgroundColor: colors.surface1,
  },
  pressed: { backgroundColor: colors.raised },
  dim: { opacity: 0.55 },
  still: {
    width: 126,
    height: 68,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.prismTop,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 4,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
  },
  fill: { height: 3, backgroundColor: colors.prismTop },
  // The full episode page has a wider gutter between rows than the inline list.
  // Real synopses and larger text can grow the row without stretching the still.
  listSeasons: { marginTop: 10, marginBottom: 6 },
  listEpisode: {
    marginHorizontal: 18,
    marginVertical: 8,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  listStill: {
    width: 125,
    aspectRatio: 1.87,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listCopy: { justifyContent: 'center' },
  episodeText: { flex: 1, gap: 2 },
  episodeTitle: { ...type.label, color: colors.text },
  episodeDate: { ...type.small, color: colors.textSubtle },
  episodeOverview: { ...type.small, color: colors.textMuted },
});
