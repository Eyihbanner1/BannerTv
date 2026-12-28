import {
  askStillWatching,
  BACK_TO_MS,
  bingeEntry,
  bingeHint,
  type CreditsCard,
  creditsCardAt,
  creditsCount,
  creditsCue,
  endAction,
  guessIntro,
  guessSettles,
  introKnown,
  type IntroGuess,
  inLastStretch,
  languageName,
  nextVideo,
  offersBackTo,
  parseRuntime,
  playedCard,
  qualityChoices,
  type QualityReference,
  rearms,
  secondsToEnd,
  SKIP_LANDS_AFTER_MS,
  skipAt,
  skipCardDone,
  skipKey,
  skipRearms,
  type StreamEntry,
  UP_NEXT_AFTER_END_S,
  UP_NEXT_BEFORE_END_S,
  upNextStage,
} from '@bannertv/core';
import type { MetaDetail, MetaPreview, Video } from '@bannertv/protocol';
import { addonClient } from '@tv/data/addons';
import { addonsDidntAnswer } from '@tv/data/describe';
import { playedVideos, progress, releaseMemory, rememberedRelease } from '@tv/data/playback';
import { preferences } from '@tv/data/preferences';
import { learnedIntros, useEpisodeMarks } from '@tv/data/skips';
import { chooseAudioLanguage, wantedAudio } from '@tv/data/tracks';
import { useQuery } from '@tv/data/use-query';
import { noteInput, sinceInput } from '@tv/navigation/activity';
import { audioDetail, audioSummary, audioSwitch, pickAudio } from '@tv/player/audio';
import { problemText, resolutionLabel, streamBadges } from '@tv/player/describe';
import { entryKey, holdProbing, streamFinder } from '@tv/player/finder';
import { formatTime } from '@tv/player/media';
import { playProblem } from '@tv/player/problem';
import {
  createPlaybackSession,
  INITIAL_SESSION_STATE,
  type PlaybackSession,
} from '@tv/player/session';
import { autoplaysSinceInput, countAutoplay } from '@tv/player/sleep';
import { formatOffset } from '@tv/player/timing';
import { useOfferNotice } from '@tv/screens/player/use-offer-notice';
import { type SubtitleChoice, useSubtitles } from '@tv/screens/player/use-subtitles';
import { useScrobble } from '@tv/screens/player/use-scrobble';
import { motion } from '@brand/tokens/design';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import type { VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  type GestureResponderEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack, openPlayer, type PlayerRoute, remembersPlace } from '../nav/routes';
import { localStorage } from '../runtime/web-globals';
import { reportScreen } from '../runtime/whereabouts';
import { Artwork } from '../ui/Artwork';
import { Button } from '../ui/Button';
import { Icon, OutlineIcon } from '../ui/icons';
import { StreamList } from '../ui/StreamList';
import { colors, radius, space, touch, type } from '../ui/theme';
import { phoneArt } from '../ui/Tile';
import { EpisodesPanel, EpisodesRow } from './EpisodesPanel';
import { InfoPanel } from './InfoPanel';
import { holdLandscape } from './orientation';
import {
  BACKGROUND_PAUSE_DELAY_MS,
  phonePlayer,
  liveQuality,
  limitLiveQuality,
  pictureSize,
  pictureInPicture,
  pictureShown,
  playerClock,
  syncPausedPosition,
  setPlayerRate,
} from './phone-host';
import { ScenePreview, sceneFrames } from './ScenePreview';
import { SeekBar } from './SeekBar';
import { Picture, PictureNote, noteScreen, pictureNow } from './Picture';
import {
  ASSUMED_VIDEO,
  fingersOf,
  movePinch,
  type Pinch,
  pictureChoice,
  type PictureFrame,
  type PictureKind,
  pictureFitStore,
  sameFrame,
  snapOf,
  startPinch,
  FIT,
  FILL,
  switchedFrame,
  touchSpread,
} from './picture-fit';
import { ChoiceRow } from './ChoiceRow';
import { PanelColumn, PanelOption, SidePanel } from './SidePanel';
import { SkipRipple } from './SkipRipple';
import { SleepPanel, SleepRow, SleepScreen, SleepWarning } from './SleepTimer';
import { SpeedPanel, SpeedRow } from './SpeedPanel';
import { SubtitleStyleChoices } from './SubtitleStyle';
import { SubtitleText } from './SubtitleText';
import { isSwipe, startsAtEdge, swipeMoves, swipeTarget } from './swipe-seek';
import {
  addSkip,
  DOUBLE_TAP_MS,
  type PendingSkip,
  readTap,
  skipTotal,
  type TapSide,
  tapSide,
} from './tap-skip';
import { TracksPanel, type PanelView } from './TracksPanel';
import { useSleepTimer } from './use-sleep-timer';
import { asVideoElement, PhoneVideoElement } from './video-element';

const CONTROLS_HIDE_MS = motion.controlsHide;
/** A skip on a broadcast, which goes at once rather than adding up. */
const SKIP_S = 10;
/** The next episode's streams are looked up this long before the end. */
const PREFETCH_NEXT_S = 120;
/** The Skip intro pill's height, and how far up it sits while the controls show the seek bar. */
const SKIP_PILL_H = 40;
const SKIP_RAISED = 112;
/** The Back to pill sits just under the title row: its padding, its buttons and a small gap. */
const BACK_TO_TOP = space.m + touch.min + space.s;
/** How long the note a change of picture fit shows. */
const FIT_NOTE_MS = 1500;
const noop = () => () => undefined;

/** The picture's size and place: this phone's choice for each title (picture-fit.ts). */
const pictureFits = pictureFitStore(localStorage);

/**
 * In a browser (the web build) fingers on the player are the player's, as on the phone, where
 * nothing else takes them: two would otherwise zoom the whole page instead of the picture.
 * React Native has no such style, so its types do not know it; React Native for Web does.
 */
const ownTouches =
  Platform.OS === 'web' ? ({ touchAction: 'none' } as unknown as ViewStyle) : undefined;

type Panel =
  | 'tracks'
  | 'style'
  | 'picture'
  | 'more'
  | 'streams'
  | 'quality'
  | 'episodes'
  | 'info'
  | 'speed'
  | 'sleep'
  | null;

function episodeLabel(video: Video | undefined): string | undefined {
  if (!video || video.season === undefined || video.episode === undefined) return undefined;
  return `S${video.season}:E${video.episode}${video.title ? ` · ${video.title}` : ''}`;
}

export function PlayerScreen({ route }: { route: PlayerRoute }) {
  const { type: titleType, metaId, videoId } = route;
  // A sports event: streams from the addons that listed it only, and no Continue Watching card.
  const sportsEvent = route.event;
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  // Keep the title, captions and More reachable with a notch or large text.
  // In compact layouts these same actions stay in More.
  const wideControls =
    height >= 310 &&
    width > height &&
    width - Math.max(space.xl, insets.left) - Math.max(space.xl, insets.right) >=
      640 * Math.max(1, fontScale);
  // The speed the session sets goes on to Android's player.
  const element = useMemo(() => new PhoneVideoElement(setPlayerRate), []);
  const finder = useMemo(
    () => streamFinder(titleType, videoId, sportsEvent),
    [titleType, videoId, sportsEvent],
  );
  const [session, setSession] = useState<PlaybackSession | null>(null);
  const [nothing, setNothing] = useState(false);
  const [resumedAt, setResumedAt] = useState(0);
  // Episodes out by the time the player opened count as next.
  const [openedAt] = useState(() => Date.now());
  const state = useSyncExternalStore(
    session ? session.subscribe : noop,
    session ? session.get : () => INITIAL_SESSION_STATE,
  );
  const finderState = useSyncExternalStore(finder.subscribe, finder.get);
  const shown = useSyncExternalStore(pictureShown.subscribe, pictureShown.get);
  const pip = useSyncExternalStore(pictureInPicture.subscribe, pictureInPicture.get);
  const liveTracks = useSyncExternalStore(liveQuality.subscribe, liveQuality.get);
  const renderedSize = useSyncExternalStore(pictureSize.subscribe, pictureSize.get);
  const broadcast = state.live || !remembersPlace(route) || titleType === 'tv';
  const videoView = useRef<VideoView>(null);
  const prefs = useSyncExternalStore(preferences.subscribe, preferences.get);

  // The title's full record, for the episode list and the Continue Watching card. A sports
  // event's page comes from the addon that listed it, never another one.
  const metaQuery = useMemo(
    () => (titleType === 'movie' || sportsEvent ? null : addonClient.meta(titleType, metaId)),
    [titleType, metaId, sportsEvent],
  );
  const meta: MetaDetail | undefined = useQuery(metaQuery).data;
  const item: MetaPreview | undefined = meta ?? route.preview;
  useEffect(() => finder.setRuntime(parseRuntime(item?.runtime)), [finder, item?.runtime]);

  // Open: one session per video, as the TV's PlayerScreen.
  useEffect(() => {
    const releaseLandscape = holdLandscape();
    const releaseProbing = holdProbing();
    const created = createPlaybackSession({
      video: asVideoElement(element),
      type: titleType,
      metaId,
      videoId,
      finder,
      autoFailover: !route.chosen,
      preserveLiveSource: true,
      // A match saves nothing and never resumes; a replay keeps its place like any other video,
      // but never goes on Continue Watching.
      remember: remembersPlace(route),
      continueRow: !sportsEvent,
    });
    // The session lives as long as this effect: made here, destroyed in its cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(created);
    finder.start();
    let cancelled = false;
    void Promise.all([progress.load(), releaseMemory.load()])
      .catch(() => undefined)
      .then(async () => {
        if (cancelled) return;
        // From saved progress a few seconds early (resumeLeadIn); a place carried over exactly.
        const start = route.startAt ?? progress.resumeFrom(videoId) ?? 0;
        setResumedAt(start);
        // The release played last for the title goes first, as the next episode's does.
        const release =
          remembersPlace(route) && !sportsEvent ? rememberedRelease(metaId) : undefined;
        const entry = route.stream ?? (await finder.choose(route.binge ?? release));
        if (cancelled) return;
        if (entry) created.play(entry, start);
        else setNothing(true);
      });
    return () => {
      cancelled = true;
      created.destroy();
      releaseProbing();
      releaseLandscape();
    };
    // One session per mounted player: the route is keyed by video.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => reportScreen('player'), []);

  // A series' episodes share the show's choice: the route's metaId is the show's for each. A
  // title never chosen for opens as the last of its kind was left: a match or a live channel
  // (Stremio's tv type, or any stream that turns out to be live) as the last broadcast, a film
  // or series as the last film.
  const pictureKind: PictureKind =
    sportsEvent || titleType === 'tv' || state.live ? 'live' : 'film';
  const pictureFit = useMemo(() => pictureFits.title(metaId, pictureKind), [metaId, pictureKind]);
  const fit = useSyncExternalStore(pictureFit.subscribe, pictureFit.get);

  const waiting = !nothing && (state.status === 'idle' || state.status === 'loading');
  const problem = nothing || state.status === 'failed';
  const problemWords = problem ? problemText(t, playProblem(nothing, finderState, state)) : null;
  const buffering = state.status === 'buffering';
  const playing = state.status === 'playing' || buffering;
  const ended = state.status === 'ended';

  // Controls: shown on a tap, hidden again after a while of playing.
  const [controls, setControls] = useState(true);
  const [muted, setMuted] = useState(() => phonePlayer().muted);
  // The host reuses one player. A temporary mute must not silence the next title.
  useEffect(() => {
    const player = phonePlayer();
    const original = player.muted;
    return () => {
      player.muted = original;
    };
  }, []);
  const toggleMute = () => {
    poke();
    const player = phonePlayer();
    const next = !player.muted;
    player.muted = next;
    setMuted(next);
  };
  const [panel, setPanel] = useState<Panel>(null);
  // Each opening of Audio and subtitles starts on its columns, though the body of a panel
  // still fading out may be drawn yet.
  const [tracksOpenings, setTracksOpenings] = useState(0);
  const [trackView, setTrackView] = useState<PanelView>('main');
  const [scrubbing, setScrubbing] = useState(false);
  // Taps on the controls, which start the wait to hide them again (the clock does not).
  const [pokes, setPokes] = useState(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const poke = useCallback(() => {
    noteInput();
    setControls(true);
    setPokes((count) => count + 1);
  }, []);
  useEffect(() => {
    clearTimeout(hideTimer.current);
    if (controls && state.status === 'playing' && panel === null && !scrubbing) {
      hideTimer.current = setTimeout(() => setControls(false), CONTROLS_HIDE_MS);
    }
    return () => clearTimeout(hideTimer.current);
  }, [controls, state.status, panel, scrubbing, pokes]);
  // A problem closes the other sheets; its Sources button opens the stream list over it.
  if (problem && panel !== null && panel !== 'streams') setPanel(null);

  // The app going to the background saves, and pauses unless the film went on in a small
  // window (picture-in-picture), as hiding the TV app does.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = AppState.addEventListener('change', (next) => {
      clearTimeout(timer);
      if (next === 'background' && session) {
        session.saveProgress();
        timer = setTimeout(() => {
          if (AppState.currentState !== 'active' && !pictureInPicture.get()) session.pause();
        }, BACKGROUND_PAUSE_DELAY_MS);
      } else if (next === 'active') {
        setControls(true);
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [session]);
  // Leaving the player ends the small window too.
  useEffect(() => () => pictureInPicture.set(false), []);
  const startPip = () => {
    setPanel(null);
    void videoView.current?.startPictureInPicture();
  };

  // What IntroDB marks in this episode, as on the TV: the intro and recap (with an intro
  // learned from the viewer's own skips where it has none) and the end credits, for Up Next
  // when its mark fits this file. Never for sports.
  const marks = useEpisodeMarks(titleType, metaId, videoId, !sportsEvent);
  const cue = state.clip || state.live ? undefined : creditsCue(marks.credits, state.duration);

  const subtitles = useSubtitles(
    titleType,
    videoId,
    metaId,
    state.entry,
    session,
    state,
    // The title's own running time judges a file's length until the video's is known.
    parseRuntime(item?.runtime),
  );
  useScrobble(
    session,
    state,
    { type: titleType, metaId, videoId },
    finder.runtimeSeconds,
    finder.knownRuntimeSeconds,
    cue?.start,
  );
  // The progress saved counts the episode watched from the credits.
  const creditsAt = cue?.start;
  useEffect(() => session?.markCredits(creditsAt), [session, creditsAt]);

  // The language the viewer chose before, once per stream and engine.
  const audioDecided = useRef('');
  useEffect(() => {
    if (!session || !state.entry || state.audio.length < 2) return;
    const key = `${entryKey(state.entry)}|${state.engine ?? ''}`;
    if (audioDecided.current === key) return;
    audioDecided.current = key;
    const wanted = wantedAudio(metaId);
    if (!wanted) return;
    const match = pickAudio(state.audio, wanted, !sportsEvent);
    if (match && !match.active) session.selectAudio(match.id);
  }, [session, state.entry, state.engine, state.audio, metaId, sportsEvent]);

  // The Continue Watching card: name, artwork and episode (the session saves the position).
  // Never for sports, replays included: the row would ask every addon with the id's prefix for
  // its page, not the one that listed it.
  const recorded = useRef('');
  useEffect(() => {
    if (sportsEvent || state.status !== 'playing' || state.live || !item) return;
    const card = playedCard(item, videoId, meta, { metaId, type: titleType });
    const key = [videoId, meta ? 'meta' : '', card.season, card.episode, card.next?.videoId].join(
      '|',
    );
    if (recorded.current === key) return;
    recorded.current = key;
    playedVideos.record(card);
  }, [sportsEvent, state.status, state.live, item, meta, videoId, metaId, titleType]);

  // Next episode.
  const next = useMemo(
    () => (meta ? nextVideo(meta, videoId, openedAt) : undefined),
    [meta, videoId, openedAt],
  );
  const current = meta?.videos.find((video) => video.id === videoId);
  const offersNext = !!next && !state.live && !state.clip;
  // As long before the credits pill as before the last 30 seconds' count.
  const toCredits = cue ? cue.start - state.position : Infinity;
  // The sleep timer, as on the TV: as it runs out it closes what is open and pauses.
  const sleep = useSleepTimer(metaId, session, state, offersNext, pip, () => {
    setPanel(null);
    setControls(false);
  });
  const keepSleep = sleep.carryOn;
  useEffect(() => {
    if (!next) return;
    if (
      ended ||
      (state.duration > 0 && state.duration - state.position <= PREFETCH_NEXT_S) ||
      toCredits <= PREFETCH_NEXT_S - UP_NEXT_BEFORE_END_S
    ) {
      streamFinder(titleType, next.id).start();
    }
  }, [next, ended, state.duration, state.position, titleType, toCredits]);

  const playEpisode = useCallback(
    (target: Video) => {
      session?.saveProgress();
      keepSleep();
      const binge = bingeHint(state.entry);
      const stream =
        binge && bingeEntry(streamFinder(titleType, target.id).get().candidates, binge);
      openPlayer(
        {
          type: titleType,
          metaId,
          videoId: target.id,
          ...(item ? { preview: item } : {}),
          ...(stream ? { stream } : {}),
          ...(binge ? { binge } : {}),
        },
        'replace',
      );
    },
    [session, state.entry, titleType, metaId, item, keepSleep],
  );

  // Up Next and the end of a video, decided by core's endAction as on the TV.
  const [dismissed, setDismissed] = useState(false);
  const [askAtEnd, setAskAtEnd] = useState<boolean | null>(null);
  const [afterEnd, setAfterEnd] = useState<number | null>(null);
  const [countSeen, setCountSeen] = useState(false);
  // A skip still adding up (the 10 s buttons, double taps, below) holds Up Next as a sheet
  // does, as on the TV: a count does not run out under it and start the next episode.
  const [pending, setPending] = useState<PendingSkip | null>(null);
  const held =
    panel !== null || waiting || problem || scrubbing || pending !== null || sleep.asleep;
  const inStretch = offersNext && inLastStretch(state.position, state.duration, state.rate);
  // Not when the sleep timer stops at this end.
  const counting = inStretch && !dismissed && !held && !sleep.sleepsHere;
  // As the credits start, the pill offers the next episode or Watch credits; with "Start next
  // at credits" on and a mark for this very release, it counts a few seconds and plays it,
  // unless "Still watching?" is due. Otherwise the last 30 seconds count down as before.
  // Neither when the sleep timer stops at this end, as on the TV.
  const stage = offersNext
    ? upNextStage(state.position, state.duration, state.rate, cue?.start)
    : 'none';
  const [creditsCard, setCreditsCard] = useState<CreditsCard | null>(null);
  if (!waiting) {
    const counts = () =>
      prefs.nextAtCredits &&
      !!cue?.startsNext &&
      !sleep.sleepsHere &&
      !(
        prefs.stillWatching &&
        askStillWatching({ autoplaysSinceInput: autoplaysSinceInput(), sinceInputMs: sinceInput() })
      );
    let card =
      offersNext && !ended ? creditsCardAt(creditsCard, state.position, cue?.start, counts) : null;
    // On a stream the mark is not exact for, or once the sleep timer stops at this end, the count
    // stops for good: back on the marked one, or with the timer off or put off, the pill only
    // offers, never starting the next episode at once.
    if (card && card.counts && (!cue?.startsNext || sleep.sleepsHere)) {
      card = { ...card, counts: false };
    }
    if (card !== creditsCard) setCreditsCard(card);
  }
  // Only while the file playing is the release marked: another stream cut a little
  // differently stops the count, and the ending plays out.
  const creditsCounts =
    !!creditsCard &&
    creditsCard.counts &&
    !!cue?.startsNext &&
    !creditsCard.gone &&
    !dismissed &&
    !sleep.sleepsHere;
  const creditsUp =
    !!creditsCard &&
    !creditsCard.gone &&
    !ended &&
    !held &&
    !sleep.sleepsHere &&
    playing &&
    (stage === 'credits' || creditsCounts);
  const creditsLeft =
    creditsCard && creditsCounts
      ? creditsCount(creditsCard, state.position, state.duration, state.rate)
      : null;
  // Run out while something held it: it counts no more, and the ending plays out.
  if (creditsCard && creditsCounts && creditsLeft === 0 && !creditsUp && !waiting) {
    setCreditsCard({ ...creditsCard, counts: false });
  }
  const creditsDue = creditsUp && creditsCounts && creditsLeft === 0;
  useEffect(() => {
    if (!creditsDue || !next) return;
    countAutoplay();
    playEpisode(next);
    // Only the count running out matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creditsDue]);
  const count = ended
    ? (afterEnd ?? UP_NEXT_AFTER_END_S)
    : (secondsToEnd(state.position, state.duration, state.rate) ?? 0);
  // What Next episode counts with the controls up: to the next episode at the credits, or to
  // the end, or nothing over credits it only offers it over.
  const nextCount = creditsUp ? creditsLeft : counting ? count : null;
  if (dismissed && !waiting && !ended && rearms(state.position, state.duration, state.rate)) {
    setDismissed(false);
  }
  // Whether the count was on screen as the episode played into its end: the next one then
  // starts as it ends. Kept through the pause the video makes as it ends.
  const seen = counting && playing && !controls ? true : !counting && !ended ? false : countSeen;
  if (seen !== countSeen) setCountSeen(seen);
  // "Still watching?", decided once as the video ends, and kept until the viewer answers.
  if (!ended && askAtEnd !== null) setAskAtEnd(null);
  if (!ended && afterEnd !== null) setAfterEnd(null);
  if (ended && askAtEnd === null) {
    setAskAtEnd(
      prefs.stillWatching &&
        askStillWatching({
          autoplaysSinceInput: autoplaysSinceInput(),
          sinceInputMs: sinceInput(),
        }),
    );
  }
  const decision = ended
    ? endAction({
        hasNext: offersNext,
        live: state.live,
        dismissed,
        held,
        countedOnScreen: seen || afterEnd === 0,
        sleepsHere: sleep.sleepsHere,
        stillWatching: askAtEnd === true,
      })
    : null;
  // An end nobody saw counted down gets a short count of its own.
  if (decision === 'hold' && !held && afterEnd === null) setAfterEnd(UP_NEXT_AFTER_END_S);
  if (decision === 'sleep') sleep.fallAsleep();
  // The sleep timer's last minute, in Up Next's corner, over the picture alone.
  const warningUp = sleep.warning && !held && !controls && !problem && !pip;
  // Carry on watching plays on from where the timer paused, with the controls up to say where;
  // Back leaves it paused. At an end it stopped, Up Next counts instead, with the controls down
  // so its card shows.
  const wake = (carryOn: boolean) => {
    sleep.wake();
    if (ended) setAskAtEnd(false);
    else {
      if (carryOn) session?.resume();
      poke();
    }
  };
  useEffect(() => {
    if (decision === 'leave') goBack();
    else if (decision === 'play' && next) {
      countAutoplay();
      playEpisode(next);
    }
  }, [decision, next, playEpisode]);
  useEffect(() => {
    if (afterEnd === null || afterEnd <= 0 || held) return;
    const timer = setTimeout(() => setAfterEnd((left) => (left === null ? null : left - 1)), 1000);
    return () => clearTimeout(timer);
  }, [afterEnd, held]);

  // Back closes a sheet first, then leaves.
  const dismissSleepWarning = sleep.dismissWarning;
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (panel !== null) {
        setPanel(null);
        return true;
      }
      // Over the credits pill (the controls hide it), or a Next episode count it stops: Watch
      // credits. With the controls up over a pill that only offers, Back leaves, as before.
      if (creditsUp && (!controls || creditsCounts)) {
        setCreditsCard((card) => card && { ...card, gone: true });
        return true;
      }
      if (counting || (ended && decision === 'hold')) {
        setDismissed(true);
        return true;
      }
      if (warningUp) {
        dismissSleepWarning();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [
    panel,
    counting,
    ended,
    decision,
    creditsUp,
    controls,
    creditsCounts,
    warningUp,
    dismissSleepWarning,
  ]);

  // Back to: after a jump of two minutes or more, whichever way it was made, a pill offers for
  // a few seconds to go back to where the viewer was. A new big jump replaces the offer, and
  // going back offers nothing more. Never on a broadcast.
  const [backTo, setBackTo] = useState<{ at: number } | null>(null);
  useEffect(() => {
    if (!backTo) return;
    const timer = setTimeout(() => setBackTo(null), BACK_TO_MS);
    return () => clearTimeout(timer);
  }, [backTo]);
  // A skip by hand that looks like the intro, until playback shows it was (learned-intros.ts):
  // one of an intro's length early in an episode is learned once playback goes on from where
  // it landed, and the series' next episode offers Skip intro at the same place, as on the TV.
  const introGuess = useRef<IntroGuess | null>(null);
  const learnsIntro = titleType === 'series' && !sportsEvent && !state.live && !state.clip;
  /**
   * Goes to `to` from `from`: where the video was, trusted, as the jump began. `byHand`: a tap,
   * swipe or the bar, which may be the intro skipped; not Skip intro or Skip recap.
   */
  const jump = useCallback(
    (from: number, to: number, byHand = true) => {
      if (!session) return;
      session.seek(to);
      if (!session.get().live && offersBackTo(from, to)) setBackTo({ at: from });
      if (!byHand) return;
      // A jump from inside IntroDB's recap is that recap's.
      const inRecap = marks.segments.some(
        (segment) => segment.kind === 'recap' && from >= segment.start && from < segment.end,
      );
      // Nor in an episode whose intro IntroDB times or says it has none.
      if (!learnsIntro || introKnown(marks)) introGuess.current = null;
      else if (!inRecap) introGuess.current = guessIntro(introGuess.current, from, to);
    },
    [session, marks, learnsIntro],
  );
  const position = state.position;
  useEffect(() => {
    const guess = introGuess.current;
    if (!guess || waiting) return;
    const verdict = guessSettles(guess, position);
    if (verdict === 'wait') return;
    introGuess.current = null;
    // IntroDB may have answered since the skip: its own word wins.
    if (verdict === 'learn' && !introKnown(marks)) learnedIntros.learn(metaId, guess);
  }, [position, waiting, metaId, marks]);

  // Taps: one shows or hides the controls; two on a side start a skip of ten seconds, and each
  // tap after that adds ten more (tap-skip.ts). The 10 s buttons add to the same total. It
  // shows in a ripple on that side and lands once, a moment after the last tap or press, with
  // a light buzz, as the TV's remote adds up presses. Not on a broadcast, where taps and the
  // buttons skip at once as they always have, nor while a stream opens or fails, a panel is
  // open or a finger is on the bar or swiping. A skip adding up as one of those comes is let
  // go: what it counted from is no longer playing, or the viewer has chosen another way.
  const lastTap = useRef<{ at: number; side: TapSide } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const skipsAddUp =
    !!session && !waiting && !problem && !state.live && panel === null && !scrubbing;
  if (pending && !skipsAddUp) setPending(null);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      setPending(null);
      // Taps that came back to where they began go nowhere, and say nothing.
      if (skipTotal(pending) === 0) return;
      jump(pending.origin, pending.target);
      Haptics.selectionAsync().catch(() => undefined);
    }, SKIP_LANDS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [pending, jump]);
  const skip = useCallback(
    (seconds: number) => {
      if (!session) return;
      const origin = session.trustedPosition() ?? session.get().position;
      session.seek(origin + seconds);
    },
    [session],
  );
  /** One tap or press of a skip: -1 back, 1 forward. */
  const skipBy = (direction: -1 | 1) => {
    if (!session) return;
    if (state.live) {
      skip(direction * SKIP_S);
      return;
    }
    if (!skipsAddUp) return;
    const position = session.trustedPosition() ?? state.position;
    setPending((adding) => addSkip(adding, direction, position, state.duration));
  };
  const onSurfaceTap = (x: number, width: number) => {
    noteInput();
    const side = tapSide(x, width);
    const now = Date.now();
    if (readTap(lastTap.current, pending !== null, now, side) !== 'single') {
      clearTimeout(tapTimer.current);
      lastTap.current = null;
      skipBy(side === 'left' ? -1 : 1);
      return;
    }
    lastTap.current = { at: now, side };
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setControls((shownNow) => !shownNow), DOUBLE_TAP_MS);
  };
  const surfaceWidth = useRef(1);

  // Swipe to seek: a finger dragged sideways across the picture moves where to play from, with
  // a still of that scene, and the player goes there as it lifts. Taps and double taps work as
  // before; a touch only becomes a swipe once it has moved sideways, and one starting at the
  // screen's edge is left to Android's back gesture. Not on a broadcast, while a stream opens or
  // fails, or with a panel open.
  const [swipe, setSwipe] = useState<{ origin: number; target: number } | null>(null);
  // Where a finger on the seek bar is, and where the video was as it went down, for the same
  // scene preview and for Back to.
  const [barAt, setBarAt] = useState<number | null>(null);
  const [barFrom, setBarFrom] = useState(0);
  // Where the finger went down, in the page.
  const touchStart = useRef({ x: 0, y: 0 });
  const swipeAllowed = !!session && !waiting && !problem && !state.live && panel === null;
  const swipeLands = (origin: number, pageX: number) =>
    swipeTarget(origin, pageX - touchStart.current.x, surfaceWidth.current, state.duration);
  const endSwipe = (pageX: number | null) => {
    const from = swipe;
    setSwipe(null);
    setScrubbing(false);
    if (!from || pageX === null || !session) return;
    const target = swipeLands(from.origin, pageX);
    if (!swipeMoves(from.origin, target)) return;
    jump(from.origin, target);
    Haptics.selectionAsync().catch(() => undefined);
  };
  const swipeHandlers = {
    onStartShouldSetResponderCapture: (event: GestureResponderEvent) => {
      touchStart.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
      // The tap below still takes the touch; it only becomes a swipe once it moves sideways.
      return false;
    },
    onMoveShouldSetResponderCapture: (event: GestureResponderEvent) => {
      if (!swipeAllowed || swipe) return false;
      const start = touchStart.current;
      return (
        !startsAtEdge(start.x, surfaceWidth.current) &&
        isSwipe(event.nativeEvent.pageX - start.x, event.nativeEvent.pageY - start.y)
      );
    },
    onResponderGrant: () => {
      if (!session) return;
      const origin = session.trustedPosition() ?? session.get().position;
      noteInput();
      clearTimeout(tapTimer.current);
      lastTap.current = null;
      setScrubbing(true);
      setControls(false);
      setSwipe({ origin, target: origin });
      sceneFrames.ahead(origin, state.duration);
    },
    onResponderMove: (event: GestureResponderEvent) => {
      if (!swipe) return;
      const target = swipeLands(swipe.origin, event.nativeEvent.pageX);
      if (target !== swipe.target) setSwipe({ origin: swipe.origin, target });
    },
    onResponderRelease: (event: GestureResponderEvent) => endSwipe(event.nativeEvent.pageX),
    onResponderTerminate: () => endSwipe(null),
    // A second finger makes it a pinch (below), and the swipe goes nowhere.
    onResponderTerminationRequest: (event: GestureResponderEvent) =>
      touchSpread(event.nativeEvent.touches) !== null,
  };

  // The picture's size and place (picture-fit.ts): anything from the whole frame (fit) through
  // covering the screen (fill) to a little beyond, so a wide film kept in a TV-shaped frame with
  // its black bars fills the phone's width. Two fingers pinch it to size as they move, landing
  // on fit and fill with a light buzz, and where it overhangs, moving them together moves it, so
  // the viewer chooses what is cut off: the score at the top of a match, say. More has a switch
  // between fit and fill. The phone keeps the choice for the title as the fingers lift.
  const picture = useMemo(() => pictureNow(), []);
  // The note says how the picture is while the fingers move it (held), and for a moment after.
  const [fitNote, setFitNote] = useState<{ held: boolean } | null>(null);
  useEffect(() => {
    if (!fitNote || fitNote.held) return;
    const timer = setTimeout(() => setFitNote(null), FIT_NOTE_MS);
    return () => clearTimeout(timer);
  }, [fitNote]);
  const changeFit = (next: PictureFrame) => {
    if (sameFrame(next, pictureFit.get())) return;
    pictureFit.set(next);
    setFitNote({ held: false });
  };
  const choice = pictureChoice(fit);
  const pictureValue = t(
    choice === 'fit'
      ? 'phone.pictureFit'
      : choice === 'fill'
        ? 'phone.pictureFill'
        : 'phone.pictureCustom',
  );
  // The pinch under way, from two fingers down to the first lifting; null otherwise.
  const pinch = useRef<Pinch | null>(null);
  // Not while a stream opens or fails, a panel is open or the film is in its small window.
  const pinchAllowed = shown && !waiting && !problem && !pip && panel === null;
  const wantsPinch = (event: GestureResponderEvent) =>
    pinchAllowed && touchSpread(event.nativeEvent.touches) !== null;
  // Keeps what the fingers made as the first of them lifts, once, rather than at every move.
  const endPinch = () => {
    const ended = pinch.current;
    pinch.current = null;
    if (!ended) return;
    if (!sameFrame(ended.frame, ended.from)) pictureFit.set(ended.frame);
    picture.set((now) => (now.moving ? { ...now, moving: null } : now));
    // The note stays a moment longer, then goes.
    setFitNote((note) => (note?.held ? { held: false } : note));
  };
  // On the whole screen, so a pinch takes over from whatever the first finger was on: a tap, a
  // swipe or a button, none of which then goes ahead. The seek bar alone keeps its finger.
  const pinchHandlers = {
    onStartShouldSetResponderCapture: wantsPinch,
    onMoveShouldSetResponderCapture: wantsPinch,
    onResponderGrant: (event: GestureResponderEvent) => {
      noteInput();
      clearTimeout(tapTimer.current);
      lastTap.current = null;
      const fingers = fingersOf(event.nativeEvent.touches);
      pinch.current = fingers
        ? startPinch(picture.get().moving ?? pictureFit.get(), fingers)
        : null;
    },
    // Each move draws the picture alone (Picture.tsx), not this screen: the frame goes to its
    // store, and the note is held up once, as the picture first changes.
    onResponderMove: (event: GestureResponderEvent) => {
      const from = pinch.current;
      const fingers = fingersOf(event.nativeEvent.touches);
      const { screen, video } = picture.get();
      // Ended by a lifted finger, down to one finger, or not measured yet.
      if (!from || !fingers || !screen) return;
      const next = movePinch(from, fingers, screen, video ?? ASSUMED_VIDEO);
      pinch.current = next;
      if (next.frame === from.frame) return;
      if (sameFrame(from.frame, from.from)) setFitNote({ held: true });
      picture.set((now) => ({ ...now, moving: next.frame }));
      const snap = snapOf(next.frame);
      if (snap && snap !== snapOf(from.frame)) Haptics.selectionAsync().catch(() => undefined);
    },
    // A finger lifting ends the pinch: one set down again, or the next two of three, would
    // otherwise be measured against fingers no longer there.
    onResponderEnd: endPinch,
    onResponderRelease: endPinch,
    onResponderTerminate: endPinch,
    // The fingers left on the glass after a pinch never become a swipe or a tap.
    onResponderTerminationRequest: () => false,
  };
  // Frames for the scene preview come from the stream playing; another stream starts over.
  const frameKey =
    shown && state.entry && !state.live ? `${entryKey(state.entry)}|${state.engine ?? ''}` : null;
  useEffect(() => sceneFrames.reset(frameKey), [frameKey]);
  // Each frame takes a second or more over the network, so a few either side of the place
  // playing are taken as the controls come up, ready for a swipe or a drag soon after. Once as
  // they come up: the video moves on too little while they show to need more.
  const framesAhead = frameKey !== null && controls && (playing || state.status === 'paused');
  useEffect(() => {
    const at = framesAhead ? session?.trustedPosition() : undefined;
    if (at !== undefined) sceneFrames.ahead(at, state.duration);
  }, [framesAhead, session, state.duration]);

  // Skip intro and Skip recap, from IntroDB's timings as on the TV: a pill in the corner for a
  // few seconds as the intro or recap starts, and again whenever the controls are up during it.
  // It only offers; it never skips by itself. Never over a clip, a broadcast or sports.
  const skips = marks.segments;
  const skipping =
    state.clip || state.live ? undefined : skipAt(skips, state.position, state.duration);
  // The intro or recap the pill was for, and where it first showed.
  const [skipShown, setSkipShown] = useState<{ key: string; at: number } | null>(null);
  if (skipping && !waiting) {
    const key = skipKey(skipping);
    if (!skipShown || skipShown.key !== key || skipRearms(skipShown.at, state.position)) {
      setSkipShown({ key, at: state.position });
    }
  }
  const skipFresh =
    !!skipping &&
    skipShown?.key === skipKey(skipping) &&
    !skipCardDone(skipShown.at, state.position, state.rate);
  const skipUp =
    !!skipping && !waiting && !problem && panel === null && !scrubbing && (controls || skipFresh);
  const skipSegment = () => {
    if (!session || !skipping) return;
    noteInput();
    // A skip still adding up would undo it.
    setPending(null);
    jump(session.trustedPosition() ?? state.position, skipping.end, false);
    // A learned intro skipped can be corrected as the skip it was learned from.
    introGuess.current = skipping.learned ? { start: skipping.start, end: skipping.end } : null;
  };
  const goBackTo = () => {
    if (!session || !backTo) return;
    noteInput();
    setPending(null);
    setBackTo(null);
    session.seek(backTo.at);
    // Going back is not playback going on from a skip: no intro is learned from it.
    introGuess.current = null;
  };

  // The scene preview, for a swipe or a finger on the bar, names the intro or recap it lands in.
  const [still, setStill] = useState<number | null>(null);
  useEffect(() => {
    if (still === null) return;
    const timer = setTimeout(() => setStill(null), 4000);
    return () => clearTimeout(timer);
  }, [still]);
  const stillVisible =
    controls && wideControls && !panel && !state.live && !waiting && !pip && still !== null;
  const previewAt = swipe ? swipe.target : (barAt ?? (stillVisible ? still : null));
  const previewIn =
    previewAt === null
      ? undefined
      : skips.find((segment) => previewAt >= segment.start && previewAt < segment.end);
  const previewTag = previewIn
    ? t(previewIn.kind === 'intro' ? 'phone.sceneIntro' : 'phone.sceneRecap')
    : undefined;

  // Quality, as on the TV: at each resolution, the stream closest to what plays, in the
  // language heard and at its length, never a clip.
  const heard = state.audio.find((track) => track.active)?.lang || undefined;
  const length = state.duration > 0 ? state.duration : undefined;
  const reference = useMemo(
    (): QualityReference | undefined =>
      state.entry ? { entry: state.entry, audioLanguage: heard, lengthSeconds: length } : undefined,
    [state.entry, heard, length],
  );
  const choices = useMemo(
    () =>
      broadcast ? [] : qualityChoices(finderState.candidates, reference, finder.orderOptions()),
    [broadcast, finderState.candidates, reference, finder],
  );
  const currentQuality = state.entry?.facts.resolution ?? 'other';
  // Whether Quality offers something smaller than what is playing.
  const lowerChoice = useMemo(() => {
    const index = choices.findIndex((c) => (c.resolution ?? 'other') === currentQuality);
    if (index < 0) return choices.length > 1;
    return choices.slice(index + 1).some((c) => c.resolution !== undefined);
  }, [choices, currentQuality]);
  const showTools = wideControls && panel === null && !waiting && !!state.entry;
  const dockPreview = showTools && height - insets.bottom >= 380 && fontScale <= 1.1 && !swipe;
  const qualityValue = broadcast
    ? liveTracks.limit
      ? 'Up to ' + liveTracks.limit.height + 'p'
      : 'Auto'
    : (resolutionLabel(state.entry?.facts.resolution) ?? t('player.otherQuality'));
  // The note about a quality switch lasts while that stream opens.
  const [switching, setSwitching] = useState<{ entry: StreamEntry; label?: string } | null>(null);
  useEffect(() => {
    if (!session || !switching) return;
    return session.subscribe(() => {
      const { entry, status } = session.get();
      if (entry !== switching.entry || (status !== 'idle' && status !== 'loading')) {
        setSwitching(null);
      }
    });
  }, [session, switching]);
  const pickQuality = (value: string) => {
    setPanel(null);
    // The resolution already playing stays as it is, whichever stream at it is playing.
    if (broadcast || value === currentQuality) return;
    const choice = choices.find((c) => (c.resolution ?? 'other') === value);
    if (!session || !choice) return;
    // A paused film stays paused, and a note says what is coming.
    if (state.status === 'paused') syncPausedPosition();
    session.play(choice.entry, session.carryOn(), {
      chosen: true,
      paused: state.status === 'paused',
    });
    const label = resolutionLabel(choice.resolution);
    setSwitching(label ? { entry: choice.entry, label } : { entry: choice.entry });
  };

  // "English audio: switch stream", as on the TV: audio in the language wanted (the app's own
  // when none was chosen) from another stream, when this one has no track in it.
  const switchLanguage = wantedAudio(metaId) || i18n.language;
  const switchTo = useMemo(
    () =>
      !broadcast && reference
        ? audioSwitch(
            state.audio,
            reference,
            finderState.candidates,
            switchLanguage,
            finder.orderOptions(),
          )
        : undefined,
    [broadcast, state.audio, reference, finderState.candidates, switchLanguage, finder],
  );
  const switchDetail = switchTo && resolutionLabel(switchTo.facts.resolution);
  /** Plays the other stream from where the film is, and keeps the language for the title. */
  const switchForAudio = (entry: StreamEntry, language: string) => {
    setPanel(null);
    if (!session) return;
    chooseAudioLanguage(metaId, language);
    session.noteChoice('audio');
    if (state.status === 'paused') syncPausedPosition();
    session.play(entry, session.carryOn(), { chosen: true, paused: state.status === 'paused' });
    setSwitching({ entry });
  };

  // The player's own time, at the speed playing, so drawn subtitles keep pace at any speed.
  const clock = useCallback(() => playerClock() ?? element.currentTime, [element]);
  const offerNotice = useOfferNotice(subtitles.offer, videoId);
  const title = item?.name ?? '';
  const subtitle = episodeLabel(current);
  // The picture's note, just changed, goes first; never over what the screen says while a
  // stream opens. It draws itself as the fingers move (Picture.tsx).
  const pictureNoteUp = !!fitNote && !waiting;
  const toast = (() => {
    if (pictureNoteUp) return undefined;
    if (switching && waiting && state.entry === switching.entry) {
      return switching.label
        ? t('player.switchingTo', { quality: switching.label })
        : t('player.switchingStream');
    }
    if (state.offline) return t('player.offline');
    if (state.reconnecting && waiting) return t('player.reconnecting');
    if (state.steppedDown && waiting) return t('player.steppingDown');
    if (state.failedOver && waiting) return t('player.tryingAnother');
    if (state.struggling && buffering) {
      return t(lowerChoice ? 'player.keepsBuffering' : 'player.keepsBufferingStreams');
    }
    if (subtitles.failed && !waiting) return t('player.subtitlesFailed');
    // Last of all: last episode's timing, offered in Timing.
    if (offerNotice && subtitles.offer) {
      const amount = formatOffset(subtitles.offer.offset);
      return t('player.offerToast', {
        amount: subtitles.offer.drift ? t('player.offerAmountDrift', { amount }) : amount,
      });
    }
    return undefined;
  })();

  const tryAgain = () => {
    if (!session) return;
    if (nothing) {
      setNothing(false);
      finder.retry();
      void finder.choose().then((entry) => {
        if (entry) session.play(entry, resumedAt);
        else setNothing(true);
      });
    } else if (state.entry) {
      session.play(state.entry, session.carryOn());
    }
  };

  const pickStream = (entry: StreamEntry) => {
    setPanel(null);
    if (!session) return;
    if (state.entry && entryKey(entry) === entryKey(state.entry)) return;
    session.play(entry, state.entry ? session.carryOn() : resumedAt, {
      chosen: true,
      handPicked: true,
      paused: state.status === 'paused',
    });
  };

  const chooseSubtitle = (choice: SubtitleChoice) => {
    subtitles.choose(choice);
    setPanel(null);
  };

  const backdrop = item?.background ?? item?.poster;

  // Live broadcasts keep the two time-shift buttons on the tool row.
  const liveToolbar = showTools && state.live;
  const landscapePrompt = wideControls && height >= 370 && width >= 750 && fontScale <= 1.06;
  const [dismissedSkip, setDismissedSkip] = useState<string | null>(null);
  const promptRight = Math.max(insets.right, 28);
  const backward = (
    <Pressable
      onPress={() => {
        poke();
        skipBy(-1);
      }}
      accessibilityRole="button"
      accessibilityLabel={t('phone.back10')}
      style={styles.skipButton}
    >
      <Icon name="replay10" size={32} />
    </Pressable>
  );
  const forward = (
    <Pressable
      onPress={() => {
        poke();
        skipBy(1);
      }}
      accessibilityRole="button"
      accessibilityLabel={t('phone.forward10')}
      style={styles.skipButton}
    >
      <Icon name="forward10" size={32} />
    </Pressable>
  );
  return (
    <View
      style={[styles.screen, ownTouches]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        surfaceWidth.current = width;
        noteScreen(picture, { width, height });
      }}
      {...pinchHandlers}
    >
      <StatusBar hidden />
      {shown ? (
        <Picture
          now={picture}
          kept={fit}
          pip={pip}
          live={pictureKind === 'live'}
          viewRef={videoView}
          player={phonePlayer()}
          nativeControls={false}
          allowsPictureInPicture
          // Home or a swipe away while a film plays keeps it going in a small window.
          startsPictureInPictureAutomatically={playing && !problem}
          onPictureInPictureStart={() => {
            pictureInPicture.set(true);
            setPanel(null);
            setControls(false);
          }}
          onPictureInPictureStop={() => {
            pictureInPicture.set(false);
            // The small window was closed rather than opened full again: stop there.
            if (AppState.currentState !== 'active' && session) {
              session.pause();
              session.saveProgress();
            }
          }}
        />
      ) : null}

      <View style={StyleSheet.absoluteFill} {...swipeHandlers}>
        {/* Measured in the page, as the swipe is: the picture fills the screen, and the web
            build's taps arrive as clicks, which have no locationX. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={(event) => onSurfaceTap(event.nativeEvent.pageX, surfaceWidth.current)}
          accessibilityLabel={controls ? undefined : t('phone.playLabel')}
        />
      </View>

      <SubtitleText
        cues={subtitles.cues}
        offset={subtitles.offset}
        clock={clock}
        raised={controls}
        look={prefs.subtitleStyle}
      />

      {!pip && (waiting || problem) ? (
        <View style={StyleSheet.absoluteFill}>
          {backdrop ? (
            <Artwork
              src={phoneArt(backdrop)}
              retrySrc={backdrop}
              seed={metaId}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View style={[StyleSheet.absoluteFill, styles.dim]} />
        </View>
      ) : null}

      {waiting && !pip ? (
        <View style={styles.centre} pointerEvents="none">
          <ActivityIndicator color={colors.prismTop} size="large" />
          <Text style={styles.waitTitle}>{title}</Text>
          {subtitle ? <Text style={styles.waitLine}>{subtitle}</Text> : null}
          <Text style={styles.waitLine}>{toast ?? t('phone.findingStream')}</Text>
        </View>
      ) : null}

      {buffering && !pip ? (
        <View style={styles.centre} pointerEvents="none">
          <ActivityIndicator color={colors.prismTop} size="large" />
        </View>
      ) : null}

      {problem && !pip ? (
        <View style={styles.centre}>
          <View
            testID="playback-prompt"
            style={[styles.problem, landscapePrompt && styles.retryPrompt]}
          >
            <Text style={styles.problemTitle}>{problemWords?.title}</Text>
            {problemWords?.lines.map((line) => (
              <Text key={line} style={styles.problemText}>
                {line}
              </Text>
            ))}
            {finderState.failed.length > 0 ? (
              <Text style={styles.problemText}>{addonsDidntAnswer(t, finderState.failed)}</Text>
            ) : null}
            <View style={styles.problemButtons}>
              {!nothing && session?.hasNext() ? (
                <Button
                  kind="primary"
                  label={t('player.problem.tryAnother')}
                  onPress={() => session.playNext()}
                />
              ) : null}
              <Button label={t('phone.sources')} onPress={() => setPanel('streams')} />
              <Button label={t('common.tryAgain')} onPress={tryAgain} />
              <Button label={t('common.back')} kind="quiet" onPress={goBack} />
            </View>
          </View>
        </View>
      ) : null}

      {controls && !problem && !pip ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.controls,
            {
              paddingLeft: Math.max(insets.left, wideControls ? 34 : space.xl),
              paddingRight: Math.max(insets.right, wideControls ? 34 : space.xl),
            },
          ]}
          pointerEvents="box-none"
        >
          <LinearGradient
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            colors={[
              'rgba(6,4,12,0.88)',
              'rgba(6,4,12,0.16)',
              'rgba(6,4,12,0.13)',
              'rgba(6,4,12,0.94)',
            ]}
            locations={[0, 0.37, 0.56, 1]}
          />
          <View style={[styles.top, { paddingTop: Math.max(wideControls ? 12 : 14, insets.top) }]}>
            <Pressable
              onPress={goBack}
              accessibilityRole="button"
              accessibilityLabel={t('phone.leavePlayer')}
              style={[styles.iconButton, wideControls && styles.wideBack]}
              hitSlop={wideControls ? 6 : 0}
            >
              <OutlineIcon name="back" size={wideControls ? 18 : 22} />
            </Pressable>
            <View style={styles.titles}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {state.live && !showTools ? <Text style={styles.live}>{t('phone.live')}</Text> : null}
            {!showTools && (
              <Pressable
                onPress={() => {
                  setTrackView('main');
                  setTracksOpenings((count) => count + 1);
                  setPanel('tracks');
                }}
                disabled={waiting}
                accessibilityRole="button"
                accessibilityLabel={t('phone.audioAndSubtitles')}
                accessibilityState={{ disabled: waiting }}
                style={[styles.iconButton, waiting && styles.disabled]}
              >
                <OutlineIcon name="captions" size={22} weight={1.8} />
              </Pressable>
            )}
            <Pressable
              onPress={() => setPanel('more')}
              accessibilityRole="button"
              accessibilityLabel={t('phone.moreOptions')}
              style={wideControls ? styles.moreTarget : styles.iconButton}
            >
              <View testID="player-more" style={wideControls ? styles.more : undefined}>
                <Icon name="more" size={wideControls ? 16 : 22} />
                {wideControls && <Text style={styles.moreLabel}>{t('phone.more')}</Text>}
              </View>
            </Pressable>
            {showTools && state.live ? (
              <Text numberOfLines={1} style={[styles.qualityBadge, styles.live]}>
                {t('phone.live')}
              </Text>
            ) : showTools ? (
              <Text numberOfLines={1} style={styles.qualityBadge}>
                {qualityValue}
              </Text>
            ) : null}
            {showTools && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={muted ? 'Unmute' : 'Mute'}
                onPress={toggleMute}
                hitSlop={3}
                style={styles.soundButton}
              >
                <View style={styles.soundCircle}>
                  <OutlineIcon name={muted ? 'silent' : 'sound'} size={19} />
                </View>
              </Pressable>
            )}
          </View>

          {/* On short screens the preview needs the transport area. */}
          {!waiting && (barAt === null || dockPreview) ? (
            <View
              testID="transport"
              style={[
                styles.middle,
                wideControls && styles.centered,
                liveToolbar && styles.liveCenter,
              ]}
              pointerEvents={barAt === null ? 'box-none' : 'none'}
            >
              {!liveToolbar && backward}
              <Pressable
                onPress={() => {
                  poke();
                  session?.togglePlay();
                }}
                testID="transport-play"
                style={({ pressed }) => [styles.playButton, pressed && styles.playPressed]}
                accessibilityRole="button"
                accessibilityLabel={t(playing ? 'phone.pauseLabel' : 'phone.playLabel')}
              >
                <Icon name={playing ? 'pause' : 'play'} size={40} color={colors.onPlay} />
              </Pressable>
              {!liveToolbar && forward}
            </View>
          ) : (
            <View style={[styles.middle, wideControls && styles.centered]} pointerEvents="none" />
          )}

          <View
            style={[
              styles.bottom,
              {
                paddingBottom: Math.max(insets.bottom, wideControls ? 6 : space.l),
                paddingHorizontal: wideControls ? 4 : 0,
                gap: showTools ? 0 : space.xs,
              },
            ]}
          >
            {!state.live ? (
              <SeekBar
                inline={showTools}
                // While a skip adds up, the bar shows where it will land.
                position={pending ? pending.target : state.position}
                duration={state.duration}
                onSeek={(seconds) => {
                  poke();
                  jump(barFrom, seconds);
                }}
                onScrubbing={setScrubbing}
                onScrubAt={(seconds) => {
                  if (seconds !== null && barAt === null) {
                    setBarFrom(session?.trustedPosition() ?? state.position);
                  }
                  setBarAt(seconds);
                }}
                {...(offersNext && next
                  ? {
                      right: (
                        <Pressable
                          onPress={() => playEpisode(next)}
                          accessibilityRole="button"
                          hitSlop={(touch.min - touch.chip) / 2}
                          style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
                        >
                          <Text style={styles.pillText}>
                            {nextCount !== null
                              ? t('phone.nextIn', { seconds: nextCount })
                              : t('phone.nextEpisode')}
                          </Text>
                        </Pressable>
                      ),
                    }
                  : {})}
              />
            ) : null}
            {showTools && (
              <View style={styles.tools}>
                <Pressable
                  onPress={() => {
                    setTrackView('main');
                    setTracksOpenings((count) => count + 1);
                    setPanel('tracks');
                  }}
                  disabled={waiting}
                  accessibilityRole="button"
                  accessibilityLabel={t('phone.audioAndSubtitles')}
                  accessibilityState={{ disabled: waiting }}
                  style={[styles.shortcut, waiting && styles.disabled]}
                >
                  <OutlineIcon name="captions" size={22} weight={1.8} />
                  <Text numberOfLines={1} style={styles.toolLabel}>
                    {t('phone.audioTool')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t('player.quality')}, ${qualityValue}`}
                  style={({ pressed }) => [styles.shortcut, pressed && styles.pillPressed]}
                  onPress={() => setPanel('quality')}
                >
                  <OutlineIcon name="rows" size={19} />
                  <Text style={styles.toolLabel} numberOfLines={1}>
                    {t('player.quality')}
                  </Text>
                </Pressable>
                {!state.live && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${t('player.speed.title')}, ${t('player.speed.rate', { rate: state.rate || 1 })}`}
                    style={({ pressed }) => [styles.shortcut, pressed && styles.pillPressed]}
                    onPress={() => setPanel('speed')}
                  >
                    <OutlineIcon name="clock" size={19} />
                    <Text style={styles.toolLabel}>
                      {t('player.speed.rate', { rate: state.rate || 1 })}
                    </Text>
                  </Pressable>
                )}
                {liveToolbar && (
                  <>
                    {backward}
                    {forward}
                  </>
                )}
                <View style={styles.toolSpace} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('phone.sources')}
                  style={({ pressed }) => [styles.shortcut, pressed && styles.pillPressed]}
                  onPress={() => setPanel('streams')}
                >
                  <Icon name="layers" size={19} />
                  <Text style={styles.toolLabel}>{t('phone.sources')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onLongPress={() => setPanel(metaQuery ? 'episodes' : 'info')}
                  onPress={() => {
                    if (metaQuery || state.live || !state.duration) {
                      setPanel(metaQuery ? 'episodes' : 'info');
                      return;
                    }
                    poke();
                    setStill(
                      still === null ? (session?.trustedPosition() ?? state.position) : null,
                    );
                  }}
                  style={({ pressed }) => [styles.shortcut, pressed && styles.pillPressed]}
                >
                  <OutlineIcon
                    name={metaQuery ? 'library' : state.live || !state.duration ? 'info' : 'clock'}
                    size={19}
                  />
                  <Text style={styles.toolLabel}>
                    {!metaQuery && !state.live && state.duration > 0
                      ? 'Preview'
                      : t(metaQuery ? 'player.episodes' : 'player.info')}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      ) : null}

      {/* Over the controls, so its total reads while they are up; it takes no touches. Keyed by
          side, so it fades in afresh where the total turns round. */}
      {pending ? (
        <SkipRipple
          key={pending.side}
          side={pending.side}
          total={skipTotal(pending)}
          target={pending.target}
        />
      ) : null}

      {previewAt !== null && !problem ? (
        <ScenePreview
          at={previewAt}
          origin={swipe ? swipe.origin : barAt !== null ? barFrom : previewAt}
          duration={state.duration}
          swiping={swipe !== null}
          dockBottom={dockPreview ? 90 + insets.bottom : 0}
          {...(previewTag ? { tag: previewTag } : {})}
        />
      ) : null}

      {skipUp && skipping && landscapePrompt && !controls && dismissedSkip !== skipKey(skipping) ? (
        <View
          testID="player-drawer"
          style={[styles.miniDrawer, { top: Math.round((height - 181) / 2), right: promptRight }]}
        >
          <View style={styles.drawerHeader}>
            <Text style={styles.promptHeading}>Skip intro or recap</Text>
            <Pressable
              accessibilityLabel={t('phone.close')}
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => setDismissedSkip(skipKey(skipping))}
              style={styles.closePrompt}
            >
              <Text style={styles.promptHeading}>×</Text>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            style={[styles.promptRow, styles.preferredRow]}
            onPress={skipSegment}
          >
            <Text style={styles.promptLabel}>
              {t(skipping.kind === 'intro' ? 'player.skipIntro' : 'player.skipRecap')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={styles.promptRow}
            onPress={() => setDismissedSkip(skipKey(skipping))}
          >
            <Text style={styles.promptLabel}>{t('phone.keepWatching')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.promptRow} onPress={poke}>
            <Text style={styles.promptLabel}>{t('phone.playerTools')}</Text>
          </Pressable>
        </View>
      ) : skipUp && skipping && (controls || dismissedSkip !== skipKey(skipping)) ? (
        <Pressable
          onPress={skipSegment}
          accessibilityRole="button"
          hitSlop={(touch.min - SKIP_PILL_H) / 2}
          style={({ pressed }) => [
            styles.skipPill,
            {
              right: Math.max(insets.right, space.xl),
              // Over the seek bar while the controls are up.
              bottom: controls
                ? (showTools ? 126 : SKIP_RAISED) + insets.bottom
                : Math.max(insets.bottom, space.xl),
            },
            pressed && styles.skipPillPressed,
          ]}
        >
          <Text style={styles.skipPillText}>
            {t(skipping.kind === 'intro' ? 'player.skipIntro' : 'player.skipRecap')}
          </Text>
        </Pressable>
      ) : null}

      {/* Top centre, under the title row: Skip intro, Up Next and Next episode all sit bottom
          right and subtitles at the bottom, so it never covers any of them, and it stays where
          it is as the controls come and go. It makes way for the scene preview. */}
      {backTo && !waiting && !problem && !state.live && previewAt === null ? (
        <Pressable
          onPress={goBackTo}
          accessibilityRole="button"
          accessibilityLabel={t('phone.backToLabel', { time: formatTime(backTo.at) })}
          hitSlop={(touch.min - SKIP_PILL_H) / 2}
          style={({ pressed }) => [
            styles.skipPill,
            styles.backToPill,
            pressed && styles.skipPillPressed,
          ]}
        >
          <Text style={styles.skipPillText}>
            {t('phone.backTo', { time: formatTime(backTo.at) })}
          </Text>
        </Pressable>
      ) : null}

      {!controls &&
      !problem &&
      !pip &&
      !sleep.asleep &&
      (creditsUp || (counting && playing) || (ended && decision === 'hold')) &&
      next ? (
        <View
          testID="playback-prompt"
          style={[
            styles.upNext,
            { right: Math.max(insets.right, space.xl) },
            landscapePrompt && [
              styles.wideNext,
              { right: Math.max(insets.right, 37), bottom: Math.max(insets.bottom, 33) },
            ],
          ]}
        >
          {landscapePrompt && backdrop && (
            <Artwork
              src={phoneArt(backdrop)}
              retrySrc={backdrop}
              seed={metaId}
              style={styles.nextArt}
            />
          )}
          <Text style={styles.upNextTitle}>{t('phone.upNext')}</Text>
          <Text style={styles.upNextLine} numberOfLines={1}>
            {episodeLabel(next) ?? next.title}
          </Text>
          <View style={styles.upNextButtons}>
            <Button
              kind="primary"
              label={
                creditsUp && creditsLeft === null
                  ? t('phone.playNow')
                  : `${t('phone.playNow')} (${creditsUp ? creditsLeft : count})`
              }
              onPress={() => playEpisode(next)}
            />
            {creditsUp ? (
              <Button
                label={t('phone.watchCredits')}
                onPress={() => setCreditsCard((card) => card && { ...card, gone: true })}
              />
            ) : (
              <Button label={t('phone.keepWatching')} onPress={() => setDismissed(true)} />
            )}
          </View>
        </View>
      ) : null}

      {warningUp ? (
        <SleepWarning
          timer={sleep.timer}
          episode={!!current}
          right={Math.max(insets.right, space.xl)}
          onAdd={sleep.add}
          onOff={() => sleep.choose('off')}
        />
      ) : null}

      {ended && decision === 'ask' && next && !pip ? (
        <View style={styles.centre}>
          {landscapePrompt ? (
            <View
              testID="player-drawer"
              style={[
                styles.miniDrawer,
                { right: promptRight, top: Math.round((height - 143) / 2) },
              ]}
            >
              <View style={styles.drawerHeader}>
                <Text style={styles.promptHeading}>{t('phone.stillWatching')}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={t('phone.stillWatchingLead')}
                onPress={() => {
                  noteInput();
                  playEpisode(next);
                }}
                style={[styles.promptRow, styles.preferredRow]}
              >
                <Text style={styles.promptLabel}>{t('phone.nextEpisode')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={goBack} style={styles.promptRow}>
                <Text style={styles.promptLabel}>{t('phone.stop')}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.problem}>
              <Text style={styles.problemTitle}>{t('phone.stillWatching')}</Text>
              <Text style={styles.problemText}>{t('phone.stillWatchingLead')}</Text>
              <View style={styles.problemButtons}>
                <Button
                  kind="primary"
                  label={t('phone.nextEpisode')}
                  onPress={() => {
                    noteInput();
                    playEpisode(next);
                  }}
                />
                <Button label={t('phone.stop')} onPress={goBack} />
              </View>
            </View>
          )}
        </View>
      ) : null}

      {(pictureNoteUp || toast) && !waiting && !pip ? (
        <View style={styles.toast} pointerEvents="none">
          {pictureNoteUp ? (
            <PictureNote
              now={picture}
              kept={fit}
              textStyle={styles.toastText}
              hintStyle={styles.toastHint}
            />
          ) : (
            <Text style={styles.toastText}>{toast}</Text>
          )}
        </View>
      ) : null}

      <SleepScreen visible={sleep.asleep && !pip} onWake={wake} />

      <SidePanel
        visible={panel === 'tracks'}
        title={t('phone.audioAndSubtitles')}
        edge={trackView === 'main'}
        rows={trackView === 'versions' ? 6 : 8}
        onClose={() => setPanel(null)}
      >
        {/* SidePanel builds its body only while it can be seen, so the panel mounts afresh at
            each opening and its rows take their places anew. */}
        {() => (
          <TracksPanel
            key={tracksOpenings}
            view={trackView}
            setView={setTrackView}
            subtitles={subtitles}
            entry={state.entry}
            onChoose={chooseSubtitle}
            onStyle={() => setPanel('style')}
            // The clock the subtitles are drawn by, read as a line is tapped.
            clock={() => ({ time: clock(), speed: state.rate || 1, paused: !playing })}
            audioRows={
              // The Audio tab: the stream's audio tracks, then another stream in the language
              // wanted when this one has none in it.
              state.audio.length > 0 || switchTo
                ? [
                    ...state.audio.map((track) => {
                      const detail = audioDetail(track);
                      return (
                        <ChoiceRow
                          key={track.id}
                          label={audioSummary(track)}
                          {...(detail ? { line: detail } : {})}
                          selected={track.active}
                          onPress={() => {
                            session?.noteChoice('audio');
                            session?.selectAudio(track.id);
                            if (track.lang) chooseAudioLanguage(metaId, track.lang);
                            setPanel(null);
                          }}
                        />
                      );
                    }),
                    switchTo ? (
                      <ChoiceRow
                        key="audio-switch"
                        label={t('player.audioSwitch', { language: languageName(switchLanguage) })}
                        {...(switchDetail ? { line: switchDetail } : {})}
                        onPress={() => switchForAudio(switchTo, switchLanguage)}
                      />
                    ) : null,
                  ]
                : null
            }
          />
        )}
      </SidePanel>

      <SidePanel
        visible={panel === 'style'}
        rows={5}
        title={t('player.style')}
        onClose={() => setPanel('tracks')}
      >
        {() => <SubtitleStyleChoices />}
      </SidePanel>

      <SidePanel
        visible={panel === 'more'}
        title={t('phone.playerTools')}
        onClose={() => setPanel(null)}
      >
        {/* Rows wrap at large text, and the list scrolls once they no longer fit. */}
        {() => (
          <ScrollView>
            <PanelColumn>
              {!state.live && !state.clip && state.entry && session && state.duration > 0 && (
                <PanelOption
                  label={t('details.startOver')}
                  icon="replay10"
                  wrap
                  onPress={() => {
                    jump(session.trustedPosition() ?? position, 0, false);
                    setPanel(null);
                  }}
                />
              )}
              <PanelOption
                opensPanel
                outline="rows"
                label={t('player.quality')}
                detail={qualityValue}
                accessibilityLabel={`${t('player.quality')}, ${qualityValue}`}
                disabled={!state.entry}
                wrap
                onPress={() => setPanel('quality')}
              />
              <PanelOption
                opensPanel
                icon="layers"
                label={t('phone.sources')}
                wrap
                onPress={() => setPanel('streams')}
              />
              {metaQuery ? (
                <EpisodesRow
                  listed={!!meta && meta.videos.length > 0}
                  onPress={() => setPanel('episodes')}
                />
              ) : null}
              <PanelOption
                opensPanel
                outline="info"
                label={t('player.info')}
                wrap
                onPress={() => setPanel('info')}
              />
              {!state.live ? (
                <SpeedRow
                  rate={state.rate}
                  disabled={!state.entry}
                  onPress={() => setPanel('speed')}
                />
              ) : null}
              <SleepRow timer={sleep.timer} episode={!!current} onPress={() => setPanel('sleep')} />
              {shown ? (
                // Fit or Fill, or Custom once pinched to another size or moved. A tap switches
                // fit to fill centred, and anything else back to the whole picture
                // (switchedFrame), the one choice that never cuts anything off.
                <PanelOption
                  icon="settings"
                  label={t('phone.pictureSize')}
                  detail={pictureValue}
                  accessibilityLabel={`${t('phone.pictureSize')}, ${pictureValue}`}
                  wrap
                  onPress={() => {
                    setPanel(null);
                    changeFit(switchedFrame(fit));
                  }}
                />
              ) : null}
              {shown ? (
                <>
                  <PanelOption label="Picture controls" wrap onPress={() => setPanel('picture')} />
                  <PanelOption label={t('phone.pictureInPicture')} wrap onPress={startPip} />
                </>
              ) : null}
            </PanelColumn>
          </ScrollView>
        )}
      </SidePanel>

      <SidePanel
        visible={panel === 'picture'}
        title="Picture controls"
        compact
        rows={5}
        onClose={() => setPanel('more')}
      >
        {() => (
          <ScrollView>
            <PanelColumn>
              <PanelOption
                compact
                label="Fit to screen"
                selected={choice === 'fit'}
                onPress={() => {
                  changeFit(FIT);
                  setPanel(null);
                }}
              />
              <PanelOption
                compact
                label="Fill screen"
                selected={choice === 'fill'}
                onPress={() => {
                  changeFit(FILL);
                  setPanel(null);
                }}
              />
              <PanelOption
                compact
                label="Custom zoom"
                {...(choice === 'custom' ? { detail: pictureValue } : {})}
                wrap
                selected={choice === 'custom'}
                onPress={() => {
                  setPanel(null);
                  setFitNote({ held: false });
                }}
              />
              <PanelOption
                compact
                label="Move with two fingers"
                onPress={() => {
                  setPanel(null);
                  setFitNote({ held: false });
                }}
              />
              <PanelOption compact label={t('phone.pictureInPicture')} wrap onPress={startPip} />
            </PanelColumn>
          </ScrollView>
        )}
      </SidePanel>
      <SidePanel
        visible={panel === 'episodes'}
        rows={6}
        title={t('player.episodes')}
        onClose={() => setPanel(null)}
      >
        {() =>
          meta ? (
            <EpisodesPanel
              meta={meta}
              videoId={videoId}
              onPlay={playEpisode}
              onClose={() => setPanel(null)}
            />
          ) : null
        }
      </SidePanel>

      <SidePanel
        visible={panel === 'info'}
        rows={7}
        title={t('player.info')}
        onClose={() => setPanel(null)}
      >
        {() => (
          <InfoPanel
            title={title}
            episode={current}
            item={item}
            position={state.position}
            duration={state.duration}
            rate={state.rate}
            live={state.live}
          />
        )}
      </SidePanel>

      <SidePanel
        visible={panel === 'speed'}
        rows={5}
        title={t('player.speed.title')}
        onClose={() => setPanel(null)}
      >
        {() => (
          <SpeedPanel
            rate={state.rate}
            onChoose={(rate) => {
              setPanel(null);
              session?.setRate(rate);
            }}
          />
        )}
      </SidePanel>

      <SidePanel
        visible={panel === 'sleep'}
        title={t('player.sleep.title')}
        onClose={() => setPanel(null)}
      >
        {() => (
          <SleepPanel
            timer={sleep.timer}
            episode={!!current}
            live={state.live}
            onChoose={(choice) => {
              setPanel(null);
              sleep.choose(choice);
            }}
          />
        )}
      </SidePanel>

      <SidePanel
        visible={panel === 'quality'}
        edge
        title={t('player.quality')}
        onClose={() => setPanel(null)}
      >
        {() => (
          <ScrollView>
            {broadcast ? (
              <>
                <Text style={styles.sheetNote}>
                  {liveTracks.sizes.length > 1
                    ? 'Limit quality on this feed. The picture adjusts as your connection changes.'
                    : 'No other quality on this feed. Choosing another stream may change the channel.'}
                </Text>
                <ChoiceRow
                  label="Auto"
                  selected={!liveTracks.limit}
                  {...(renderedSize
                    ? { line: 'Current picture · ' + renderedSize.height + 'p' }
                    : {})}
                  onPress={() => {
                    limitLiveQuality(null);
                    setPanel(null);
                  }}
                />
                {liveTracks.sizes.length > 1 &&
                  liveTracks.sizes.map((size) => (
                    <ChoiceRow
                      key={size.height}
                      label={'Up to ' + size.height + 'p'}
                      selected={liveTracks.limit?.height === size.height}
                      onPress={() => {
                        limitLiveQuality(size);
                        setPanel(null);
                      }}
                    />
                  ))}
                <ChoiceRow
                  label={t('phone.sources')}
                  line="Choose a different feed"
                  chevron
                  onPress={() => setPanel('streams')}
                />
              </>
            ) : choices.length <= 1 ? (
              <Text style={styles.sheetNote}>
                {choices.length === 1
                  ? t('player.onlyQuality', {
                      quality: resolutionLabel(choices[0]?.resolution) ?? t('player.otherQuality'),
                    })
                  : t('player.noOtherQuality')}
              </Text>
            ) : null}
            {!broadcast &&
              choices.map((choice) => {
                const value = choice.resolution ?? 'other';
                const here = value === currentQuality;
                // What else is known of the stream it would play: HDR, sound, size, cached.
                const entry = here && state.entry ? state.entry : choice.entry;
                const line = [
                  here ? t('player.playingNow') : undefined,
                  ...streamBadges({ ...entry.facts, resolution: undefined }),
                  entry.facts.cached === true ? t('streams.cached') : undefined,
                  choice.otherLanguages
                    ? t('player.otherAudio', {
                        languages: choice.otherLanguages.map(languageName).join(', '),
                      })
                    : undefined,
                ].filter((part): part is string => !!part);
                return (
                  <ChoiceRow
                    key={value}
                    label={resolutionLabel(choice.resolution) ?? t('player.otherQuality')}
                    {...(line.length > 0 ? { line: line.join(' · ') } : {})}
                    selected={here}
                    onPress={() => pickQuality(value)}
                  />
                );
              })}
          </ScrollView>
        )}
      </SidePanel>

      <SidePanel
        visible={panel === 'streams'}
        rows={5}
        title={t('phone.sources')}
        onClose={() => setPanel(null)}
      >
        {() => (
          <StreamList
            finder={finder}
            {...(state.entry ? { playingKey: entryKey(state.entry) } : {})}
            onPick={pickStream}
            background={colors.sheet}
          />
        )}
      </SidePanel>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.playerBg },
  dim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  centre: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    padding: space.xl,
  },
  waitTitle: { ...type.title, color: colors.text, textAlign: 'center' },
  waitLine: { ...type.body, color: colors.textMuted, textAlign: 'center' },
  retryPrompt: { width: 413, minHeight: 213, justifyContent: 'center' },
  miniDrawer: {
    position: 'absolute',
    width: 455,
    borderRadius: 18,
    backgroundColor: colors.glass,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
  },
  drawerHeader: {
    height: 45,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  promptHeading: { ...type.body, fontSize: 18, fontWeight: '700', color: colors.text },
  closePrompt: {
    width: 44,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.control,
  },
  promptRow: {
    height: 38,
    justifyContent: 'center',
    borderRadius: 9,
    paddingHorizontal: 14,
    backgroundColor: colors.surface1,
    borderBottomWidth: 4,
    borderBottomColor: colors.glass,
  },
  preferredRow: { backgroundColor: colors.selected },
  promptLabel: { ...type.meta, fontWeight: '600', color: colors.text },
  wideNext: { width: 614, minHeight: 178, paddingLeft: 175, justifyContent: 'center' },
  nextArt: { position: 'absolute', left: 24, top: 43, width: 132, height: 93, borderRadius: 10 },
  problem: {
    maxWidth: 520,
    backgroundColor: colors.glass,
    borderRadius: 24,
    padding: space.xl,
    gap: space.s,
    borderWidth: 1,
    borderColor: colors.line,
  },
  problemTitle: { ...type.title, color: colors.text },
  problemText: { ...type.body, color: colors.textMuted },
  problemButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginTop: space.s },
  controls: { justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingTop: space.m },
  wideBack: { width: 36, height: 36, borderRadius: 18, marginVertical: 6 },
  iconButton: {
    width: touch.min,
    height: touch.min,
    borderRadius: touch.min / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.line,
  },
  disabled: { opacity: 0.45 },
  titles: { flex: 1, marginLeft: space.xs },
  title: { ...type.body, fontSize: 18, fontWeight: '700', color: colors.text },
  subtitle: { ...type.small, color: colors.textSoft },
  live: {
    ...type.label,
    color: colors.text,
    backgroundColor: '#D7263D',
    paddingHorizontal: space.s,
    borderRadius: 14,
    overflow: 'hidden',
    paddingVertical: 3,
  },
  // Calm controls: line glyphs, no fills, and one soft circle behind Play.
  middle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 0,
    width: '100%',
    maxWidth: 248,
    alignSelf: 'center',
  },
  skipButton: {
    width: 48,
    height: 48,
    borderRadius: 48 / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.barBuffer,
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 64 / 2,
    backgroundColor: colors.playFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPressed: { backgroundColor: colors.prismTop },
  bottom: { gap: space.xs },
  liveCenter: { width: 64, marginLeft: -32 },
  centered: {
    position: 'absolute',
    top: '48%',
    marginTop: -32,
    width: 248,
    left: '50%',
    marginLeft: -124,
  },
  soundButton: {
    width: 42,
    height: 48,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  soundCircle: {
    width: 37,
    height: 37,
    borderRadius: 19,
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityBadge: {
    marginLeft: 58,
    minWidth: 48,
    ...type.small,
    fontWeight: '700',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.barBuffer,
    paddingHorizontal: 6,
    paddingVertical: 2,
    color: colors.textSoft,
    maxWidth: 115,
  },
  moreTarget: { minHeight: 48, justifyContent: 'center' },
  moreLabel: { ...type.meta, color: colors.text, fontWeight: '600' },
  more: {
    minHeight: 33,
    minWidth: 73,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 22,
    paddingHorizontal: 8,
    backgroundColor: colors.control,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toolSpace: { flex: 1 },
  toolLabel: { ...type.label, fontWeight: '600', color: colors.text, flexShrink: 1 },
  shortcut: {
    minWidth: touch.min,
    minHeight: 44,
    // Keep the full tap target below the glyphs and above the system gesture area.
    paddingBottom: 22,
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    paddingHorizontal: 6,
    flexShrink: 1,
  },
  pill: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.control,
  },
  pillPressed: { backgroundColor: colors.controlPress },
  // Skip intro: quiet, as the controls are: a dark pill with a fine edge, no fill colour.
  skipPill: {
    position: 'absolute',
    height: SKIP_PILL_H,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.prismTop,
    backgroundColor: colors.glass,
  },
  skipPillPressed: { backgroundColor: colors.controlPress },
  skipPillText: { ...type.label, color: colors.text },
  // Back to looks as Skip intro does.
  backToPill: { top: BACK_TO_TOP, alignSelf: 'center' },
  pillText: { ...type.meta, fontWeight: '700', color: colors.text },
  upNext: {
    position: 'absolute',
    bottom: space.xl,
    width: 320,
    backgroundColor: colors.glass,
    borderRadius: 22,
    padding: space.l,
    gap: space.xs,
    borderWidth: 1,
    borderColor: colors.line,
  },
  upNextTitle: { ...type.small, color: colors.prismTop, fontWeight: '700' },
  upNextLine: { ...type.label, color: colors.text },
  upNextButtons: { flexDirection: 'row', gap: space.s, marginTop: space.s },
  toast: {
    position: 'absolute',
    top: space.xl,
    alignSelf: 'center',
    backgroundColor: colors.glass,
    borderRadius: radius.pill,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderWidth: 1,
    borderColor: colors.line,
  },
  toastText: { ...type.label, color: colors.text, textAlign: 'center' },
  toastHint: { ...type.small, color: colors.textMuted, textAlign: 'center' },
  sheetNote: { ...type.small, color: colors.textMuted, padding: space.m },
});
