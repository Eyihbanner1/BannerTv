import {
  type AddonAnswer,
  assessStream,
  bingeEntry,
  type BingeHint,
  cannotBeOutranked,
  closestCandidate,
  createStore,
  describeStream,
  estimateBitrate,
  type InstalledAddon,
  isLighter,
  type ItemSource,
  type OrderOptions,
  orderStreams,
  playableCandidates,
  type QualityReference,
  type QueryState,
  type StreamEntry,
  type StreamOrder,
  streamRequestHeaders,
  type TvCapabilities,
} from '@bannertv/core';
import type { Stream } from '@bannertv/protocol';
import type { EventPlay } from '../app/router';
import { addonClient, putVideosFirst } from '../data/addons';
import { trackMemory } from '../data/library';
import { preferences } from '../data/preferences';
import { bandwidth, sourceMemory } from '../data/playback';
import { itemSources } from '../data/sports';
import { sportsHistory } from '../data/sports-stability';
import { wantedAudio } from '../data/tracks';
import {
  knownCapabilities,
  subscribeRequestHeaderRelay,
  tvCapabilities,
} from '../platform/capabilities';
import { tuning } from '../platform/tuning';
import { playMark } from './play-marks';
import { cancelProbes, holdProbes, probeStream, type ProbeResult } from './probe';
import { noteRequestHeaders } from './request-headers';

/**
 * Once one stream could play, slower addons get this much longer to offer a
 * better one, unless the `settleAfterFirstMs` tuning switch says otherwise.
 */
export const SETTLE_AFTER_FIRST_MS = 2000;
/**
 * After the rest have settled, how much longer the addon whose release was
 * playing gets to answer for the next episode, before the usual choice.
 */
export const BINGE_WAIT_MS = 3000;
/** Auto-play tests at most this many links before giving up and trusting the ranking. */
const PROBE_LIMIT = 3;
/** A finder is reused for this long, matching how long stream lists are cached. */
const FINDER_LIFETIME_MS = 5 * 60 * 1000;
/** Running times assumed until the title's own is known, on the long side so bitrates are not overestimated. */
const ASSUMED_RUNTIME_S: Readonly<Record<string, number>> = { movie: 2 * 3600 };
const ASSUMED_EPISODE_RUNTIME_S = 3600;

export type ProbeState = 'testing' | ProbeResult;

export interface FinderState {
  /** The addons asked, in priority order: an entry's addonRank is its place here. */
  asked: InstalledAddon[];
  /** Addons that have not answered yet. */
  pending: number;
  /** Addons that could not answer, in priority order. */
  failed: InstalledAddon[];
  /** Every stream so far, in the addons' own order. */
  entries: StreamEntry[];
  /** What auto-play would try, best first. */
  candidates: StreamEntry[];
  /** Results of testing links, by entryKey. */
  probes: Readonly<Record<string, ProbeState>>;
  /** Every addon has answered, or long enough has passed since the first playable stream. */
  settled: boolean;
}

export interface StreamFinder {
  get(): FinderState;
  subscribe(listener: () => void): () => void;
  /** Asks the addons, unless they already answered recently. */
  start(): void;
  /** Asks every addon again, for "Try again". */
  retry(): void;
  /** Tests the top candidates one at a time, in the background. Stops at the first that works. */
  probe(): void;
  /**
   * The stream auto-play should start: the best one known to work, else the
   * best ranked. Waits until the finder settles; undefined when nothing can
   * play. `prefer`: the release of the episode before (Next episode, Up Next,
   * Episodes), which goes first when its addon has it here too.
   */
  choose(prefer?: BingeHint): Promise<StreamEntry | undefined>;
  /** The next candidate to fail over to, skipping links already tried or known to fail. */
  next(tried: ReadonlySet<string>): StreamEntry | undefined;
  /** A link that failed in the player, so it is not offered again for a while. */
  markFailed(entry: StreamEntry): void;
  /**
   * The best candidate needing clearly less data than `current`, which kept
   * buffering, skipping links already tried or known to fail. Never a clip,
   * nor one only in other languages than `reference` plays.
   */
  lighter(
    current: StreamEntry,
    tried: ReadonlySet<string>,
    reference?: QualityReference,
  ): StreamEntry | undefined;
  /** Another compatible feed of this event, even when resolution is unknown. */
  sportsBackup?(
    current: StreamEntry,
    tried: ReadonlySet<string>,
    reference: QualityReference,
  ): StreamEntry | undefined;
  /** What the order weighs streams by now: the connection, the addons' record. */
  orderOptions(): OrderOptions;
  /** The video's running time in seconds, for judging which streams are too heavy. */
  setRuntime(seconds: number | undefined): void;
  /** The running time bitrates are worked out with: the video's own, or an assumed one. */
  runtimeSeconds(): number;
  /** The video's own running time, when its page gave one. */
  knownRuntimeSeconds(): number | undefined;
  /**
   * Stops following the addons' answers, so the finder and its streams can be
   * let go. What it holds stays readable; start() follows them again.
   */
  destroy(): void;
}

/**
 * A stable key for a stream within its finder. The addon's position tells apart
 * two installs of one addon (the same id with other settings). Never contains
 * the link, which can carry account keys.
 */
export function entryKey(entry: StreamEntry): string {
  return `${entry.addonRank}:${entry.addonId}#${entry.rank}`;
}

/** Each debrid service's links are judged by the limit learnt for that service (TorBox, RD …). */
const serviceLimit = (service: string | undefined) => bandwidth.maxBitrate(service);

// Reading a stream's text is the costly part, and lists are rebuilt as each
// addon answers, so each stream object is read once.
const described = new WeakMap<
  Stream,
  { tv: TvCapabilities; entry: Omit<StreamEntry, 'addonRank'> }
>();

function buildEntries(
  answers: ReadonlyArray<AddonAnswer<Stream[]>>,
  tv: TvCapabilities,
): StreamEntry[] {
  const entries: StreamEntry[] = [];
  answers.forEach(({ addon, query }, addonRank) => {
    const streams = query.get().data ?? [];
    streams.forEach((stream, rank) => {
      let known = described.get(stream);
      if (!known || known.tv !== tv || known.entry.rank !== rank) {
        const facts = describeStream(stream);
        known = {
          tv,
          entry: {
            stream,
            addonId: addon.manifest.id,
            rank,
            facts,
            assessment: assessStream(stream, facts, tv),
          },
        };
        described.set(stream, known);
        // Android's player sends them when it opens the link.
        noteRequestHeaders(stream);
      }
      entries.push({ ...known.entry, addonRank });
    });
  });
  return entries;
}

/**
 * The title a video belongs to, for the audio language chosen for it: a
 * film's own id, or a series episode's id without ":season:episode". None
 * for a sports event, which follows the profile's choice.
 */
function titleOf(
  type: string,
  videoId: string,
  sources?: readonly ItemSource[],
): string | undefined {
  if (sources) return undefined;
  if (type === 'movie') return videoId;
  const episode = /^(.+):\d+:\d+$/.exec(videoId);
  return episode ? episode[1] : undefined;
}

function create(
  type: string,
  videoId: string,
  sources?: readonly ItemSource[],
  stability = false,
): StreamFinder {
  let answers: ReadonlyArray<AddonAnswer<Stream[]>> = [];
  let unsubscribe: Array<() => void> = [];
  let started = false;
  // Dropped: no longer following the addons, so what has arrived is all there is.
  let dropped = false;
  let firstPlayableAt: number | null = null;
  let settleTimer: number | undefined;
  let probing = false;
  let runtime: number | undefined;
  const failedLinks = new Set<string>();
  const probes: Record<string, ProbeState> = {};

  const state = createStore<FinderState>({
    asked: [],
    pending: 0,
    failed: [],
    entries: [],
    candidates: [],
    probes: {},
    settled: false,
  });

  const runtimeSeconds = () => runtime ?? ASSUMED_RUNTIME_S[type] ?? ASSUMED_EPISODE_RUNTIME_S;
  const title = titleOf(type, videoId, sources);
  // What the ranking last weighed from the profile: a new audio choice in the
  // player, or new limits in Settings, rank the streams again.
  let rankedWith = '';
  const weighed = () => {
    const { maxResolution, avoidHdr, streamChoice } = preferences.get();
    return [wantedAudio(title), maxResolution, avoidHdr, streamChoice].join('|');
  };

  function orderOptions(): OrderOptions {
    const memory = sourceMemory;
    const options: OrderOptions = {
      addonScore: (id) => memory.score(id),
      maxBitrate: bandwidth.maxBitrate(),
      maxBitrateFor: serviceLimit,
      runtimeSeconds: runtimeSeconds(),
    };
    if (stability) {
      // A live playlist has no file size or fixed running time. Rank from its
      // own history, independently of movie bandwidth and source records.
      delete options.addonScore;
      delete options.maxBitrate;
      delete options.maxBitrateFor;
      delete options.runtimeSeconds;
      options.sportsPenalty = (entry) => sportsHistory.preference(entry).penalty;
    }
    const audio = wantedAudio(title);
    if (audio !== null) options.audioLanguage = audio;
    const { maxResolution, avoidHdr } = preferences.get();
    if (maxResolution !== null) options.maxResolution = maxResolution;
    if (avoidHdr) options.avoidHdr = true;
    return options;
  }

  function rank(entries: readonly StreamEntry[]): StreamEntry[] {
    rankedWith = weighed();
    return playableCandidates(
      entries,
      stability ? 'fast' : preferences.get().streamChoice,
      knownCapabilities(),
      orderOptions(),
    ).filter((entry) => !failedLinks.has(entryKey(entry)));
  }

  function refresh() {
    const states: Array<QueryState<Stream[]>> = answers.map((answer) => answer.query.get());
    const pending = states.filter((s) => s.status === 'idle' || s.status === 'loading').length;
    const failed = answers.filter((_, i) => states[i]!.status === 'error').map((a) => a.addon);
    const entries = buildEntries(answers, knownCapabilities());
    const candidates = rank(entries);
    const settleAfterFirst = tuning.settleAfterFirstMs;
    if (candidates.length > 0 && firstPlayableAt === null) {
      firstPlayableAt = Date.now();
      settleTimer = window.setTimeout(refresh, settleAfterFirst);
      playMark(finder, 'first-stream');
    }
    const settled =
      dropped ||
      (started &&
        (pending === 0 ||
          (firstPlayableAt !== null && Date.now() - firstPlayableAt >= settleAfterFirst)));
    if (settled && settleTimer !== undefined) {
      clearTimeout(settleTimer);
      settleTimer = undefined;
    }
    if (settled && !state.get().settled) playMark(finder, 'settled');
    const asked = answers.map((answer) => answer.addon);
    state.set({ asked, pending, failed, entries, candidates, probes: { ...probes }, settled });
  }

  async function runProbes() {
    if (probing) return;
    probing = true;
    try {
      for (let tested = 0; tested < PROBE_LIMIT;) {
        // The test's hidden <video> cannot send an addon's request headers: those links go untested.
        const candidate = state
          .get()
          .candidates.find(
            (entry) => probes[entryKey(entry)] === undefined && !streamRequestHeaders(entry.stream),
          );
        if (!candidate || candidate.stream.source.kind !== 'url') return;
        if (state.get().candidates.some((entry) => probes[entryKey(entry)] === 'works')) return;
        const key = entryKey(candidate);
        probes[key] = 'testing';
        refresh();
        const result = await probeStream(candidate.stream.source.url);
        if (result === 'cancelled') {
          delete probes[key];
          refresh();
          return;
        }
        probes[key] = result;
        tested++;
        refresh();
      }
    } finally {
      probing = false;
    }
  }

  const finder: StreamFinder = {
    get: state.get,
    subscribe: state.subscribe,

    start() {
      if (started) {
        answers.forEach((answer) => answer.query.load());
        if (stability) refresh();
        return;
      }
      started = true;
      dropped = false;
      playMark(finder, 'finder-start');
      // A sports event asks only the addons that listed it, once per source.
      answers = sources ? addonClient.streamsFrom(sources) : addonClient.streams(type, videoId);
      unsubscribe = answers.map((answer) => answer.query.subscribe(refresh));
      // A lower limit after a stream kept buffering moves heavy streams down.
      unsubscribe.push(bandwidth.subscribe(refresh));
      // Another audio language or picture limit moves streams in or out of the way.
      const reweigh = () => {
        if (weighed() !== rankedWith) refresh();
      };
      unsubscribe.push(preferences.subscribe(reweigh), trackMemory.subscribe(reweigh));
      // Pairing a stream helper makes streams that need request headers playable on the LG.
      unsubscribe.push(subscribeRequestHeaderRelay(refresh));
      answers.forEach((answer) => answer.query.load());
      // Capabilities change the ranking, and arrive from the TV a moment after launch.
      void tvCapabilities().then(refresh);
      refresh();
    },

    retry() {
      if (!started) {
        finder.start();
        return;
      }
      failedLinks.clear();
      answers.forEach((answer) => answer.query.retry());
    },

    probe() {
      void runProbes();
    },

    choose(prefer) {
      finder.start();
      // Whether the addon of the release playing before is still to answer.
      const answering = (addonId: string) =>
        answers.some((answer) => {
          const { status } = answer.query.get();
          return (
            answer.addon.manifest.id === addonId && (status === 'idle' || status === 'loading')
          );
        });
      // The ranking needs the TV's answer, which can come after the addons'.
      return tvCapabilities().then(
        () =>
          new Promise<StreamEntry | undefined>((resolve) => {
            let waitUntil: number | undefined;
            let timer: number | undefined;
            let unsubscribe: (() => void) | undefined;
            let done = false;
            const finish = (entry: StreamEntry | undefined) => {
              done = true;
              clearTimeout(timer);
              unsubscribe?.();
              resolve(entry);
            };
            const decide = () => {
              if (done) return;
              const current = state.get();
              const binge = prefer && bingeEntry(current.candidates, prefer);
              const works = current.candidates.find((e) => probes[entryKey(e)] === 'works');
              const untried = current.candidates.find((e) => probes[entryKey(e)] !== 'failed');
              const best = works || untried || current.candidates[0];
              if (!current.settled) {
                // The release played last is chosen whatever comes later, so it starts as soon
                // as its addon has answered (ADR 0003 item 4).
                if (binge && !answering(binge.addonId)) finish(binge);
                // As does a stream nothing still to come could beat on its picture, once the
                // addon of the release played last has answered without it.
                else if (
                  best &&
                  !stability &&
                  (!prefer || !answering(prefer.addonId)) &&
                  cannotBeOutranked(
                    best,
                    preferences.get().streamChoice,
                    knownCapabilities(),
                    orderOptions(),
                  )
                ) {
                  finish(best);
                }
                return;
              }
              // A hint naming no release can find nothing: no wait for it.
              if (prefer?.bingeGroup && !binge && answering(prefer.addonId)) {
                waitUntil = waitUntil ?? Date.now() + BINGE_WAIT_MS;
                const left = waitUntil - Date.now();
                if (left > 0) {
                  if (timer === undefined) timer = window.setTimeout(decide, left);
                  return;
                }
              }
              finish(binge || best);
            };
            decide();
            if (!done) unsubscribe = state.subscribe(decide);
          }),
      );
    },

    next(tried) {
      return state
        .get()
        .candidates.find(
          (entry) => !tried.has(entryKey(entry)) && probes[entryKey(entry)] !== 'failed',
        );
    },

    markFailed(entry) {
      failedLinks.add(entryKey(entry));
      refresh();
    },

    lighter(current, tried, reference) {
      const seconds = runtimeSeconds();
      const lighter = state
        .get()
        .candidates.filter(
          (entry) =>
            !tried.has(entryKey(entry)) &&
            (!stability ||
              (entry.stream.source.kind === 'url' &&
                !tried.has(entry.stream.source.url) &&
                (current.stream.source.kind !== 'url' ||
                  entry.stream.source.url !== current.stream.source.url))) &&
            probes[entryKey(entry)] !== 'failed' &&
            isLighter(entry.facts, current.facts, seconds),
        );
      return closestCandidate(lighter, reference ?? { entry: current }, orderOptions());
    },

    sportsBackup(current, tried, reference) {
      const feeds = state
        .get()
        .candidates.filter(
          (entry) =>
            entry.stream.source.kind === 'url' &&
            !tried.has(entry.stream.source.url) &&
            (current.stream.source.kind !== 'url' ||
              entry.stream.source.url !== current.stream.source.url) &&
            !tried.has(entryKey(entry)) &&
            probes[entryKey(entry)] !== 'failed',
        );
      return closestCandidate(feeds, reference, orderOptions());
    },

    orderOptions,

    setRuntime(seconds) {
      const known = seconds !== undefined && isFinite(seconds) && seconds > 0 ? seconds : undefined;
      if (known === undefined || known === runtime) return;
      runtime = known;
      if (started || dropped) refresh();
    },

    runtimeSeconds,

    knownRuntimeSeconds: () => runtime,

    destroy() {
      unsubscribe.forEach((undo) => undo());
      unsubscribe = [];
      started = false;
      dropped = true;
      // Settled now, so a player still waiting in choose() goes on with what it has. Told
      // after the call, never during it: streamFinder() runs while a screen renders, and the
      // screen it replaces may still be following this finder.
      void Promise.resolve().then(refresh);
    },
  };
  return finder;
}

const finders = new Map<string, { finder: StreamFinder; createdAt: number }>();

/**
 * A sports event's finder is keyed by the event and by each install and item
 * it asks, as the collection has them now: an event that gains a source, or
 * whose key passes to another install's copy when an addon is removed, gets a
 * finder of its own. The addresses stay in this map, in memory: never logged
 * or saved.
 */
function eventKey(event: EventPlay, sources: readonly ItemSource[]): string {
  const asked = sources.map((s) => `${s.addon.transportUrl}\n${s.type}\n${s.id}`);
  return `event:${event.key}\n${asked.join('\n')}`;
}

/**
 * The finder for one video, shared by Details (prefetch), the player and All
 * streams. A sports event has one finder for all its sources, keyed by the
 * event and the installs it asks, as the collection has them now.
 */
export function streamFinder(type: string, videoId: string, event?: EventPlay): StreamFinder {
  const sources = event ? itemSources(event.sources) : undefined;
  const stability = !!event?.stability && !event.replay;
  const key =
    event && sources
      ? eventKey(event, sources) + (stability ? '\nstability' : '')
      : `${type}:${videoId}`;
  const now = Date.now();
  const existing = finders.get(key);
  if (existing && now - existing.createdAt < FINDER_LIFETIME_MS) return existing.finder;
  existing?.finder.destroy();
  // The new finder goes to the end, so the map stays oldest first.
  finders.delete(key);
  const finder = create(type, videoId, sources, stability);
  finders.set(key, { finder, createdAt: now });
  // Only a few videos are ever in play at once; drop the oldest.
  if (finders.size > 8) {
    const oldest = finders.keys().next().value!;
    finders.get(oldest)!.finder.destroy();
    finders.delete(oldest);
  }
  return finder;
}

/**
 * The player's own requests for this video go ahead of others waiting for a
 * request slot until the release it returns is called, when the `playFirst`
 * tuning switch is on: its streams (from each of a sports event's sources)
 * and its subtitles. Lookups ahead, on Details or for the next episode,
 * keep their place.
 */
export function putPlayerFirst(type: string, videoId: string, event?: EventPlay): () => void {
  const videos = [{ type, id: videoId }];
  if (event) itemSources(event.sources).forEach(({ type, id }) => videos.push({ type, id }));
  return putVideosFirst(videos);
}

/** Stops any link test, as focus moves on. */
export function stopProbing(): void {
  cancelProbes();
}

/** Stops any link test and allows none until released: the player has the TV's video decoder. */
export function holdProbing(): () => void {
  return holdProbes();
}

/** Whether a stream needs more data than this TV's connection is expected to keep up with. */
export function isHeavy(entry: StreamEntry, runtimeSeconds: number): boolean {
  const bitrate = estimateBitrate(entry.facts, runtimeSeconds);
  return bitrate !== undefined && bitrate > serviceLimit(entry.facts.service);
}

/**
 * All streams, in the order the viewer picked for that list, weighed as the
 * finder weighs them now (`finder.orderOptions()`): the connection, the
 * addons' record and the audio language wanted.
 */
export function listOrder(
  entries: readonly StreamEntry[],
  order: StreamOrder,
  options: OrderOptions,
): StreamEntry[] {
  return orderStreams(entries, order, knownCapabilities(), options);
}
