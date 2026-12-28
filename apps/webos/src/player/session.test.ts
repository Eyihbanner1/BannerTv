import {
  BANNERTV_DEMO_ID,
  type LiveWindow,
  type PlayRecord,
  type Resolution,
  type StreamEntry,
} from '@bannertv/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labStream } from '../lab/player';
import { type Tuning, TUNING_DEFAULTS } from '../platform/tuning';
import { type Engine, type EngineListener, type EngineTrack, PlaybackError } from './engines/types';
import type { FileTextCost, FileTextReport } from './file-subtitles';
import { entryKey, type StreamFinder } from './finder';
import {
  clearLandings,
  LANDING_KEY,
  LANDING_SETTLE_MS,
  type LandingMode,
  recentLandings,
} from './landing';
import {
  clockShows,
  LIVE_TICK_MS,
  createPlaybackSession,
  REBUFFER_WINDOW_MS,
  SMOOTH_AFTER_S,
  START_TIMEOUT_MS,
  STALL_MS,
} from './session';

interface FakeEngine extends Engine {
  listener: EngineListener;
  audio: EngineTrack[];
  text: EngineTrack[];
  /** Where load() was asked to start, in seconds. */
  startAt?: number;
  /** Whether the engine says the stream is live. */
  live?: boolean;
  /** What the broadcast keeps, as the engine reads it. */
  window?: LiveWindow;
  /** How often the session told it the viewer moved the clock. */
  seeks: number;
  /** What the session asked of it beside the engine's name: the file whose own subtitles to read. */
  options?: { file?: { name?: string } };
  /** Whether the file's own tracks may still be listed, and how reading them went. */
  coming: boolean;
  report: FileTextReport | null;
}

// plays: whether load() starts the video, as the TV's player does at once.
// fallback: the engine that takes over, once, from one that refuses a stream.
// holds: whether load() says the file's own tracks may still come, as a Matroska file's do.
const fake = vi.hoisted(() => ({
  engines: [] as FakeEngine[],
  plays: false,
  fallback: undefined as Engine['name'] | undefined,
  holds: false,
}));

// What the session keeps: where playback was, which addons worked, and how much data plays smoothly.
const kept = vi.hoisted(() => ({
  progress: vi.fn(),
  cleared: vi.fn(),
  sourceMemory: vi.fn(),
  releases: vi.fn(() => Promise.resolve()),
  frame: vi.fn(),
  scorecard: vi.fn<(play: PlayRecord) => boolean>(() => true),
  bandwidth: {
    maxBitrate: (service?: string) => (service === 'TB' ? 25e6 : 40e6),
    struggled: vi.fn<(bitrate: number, ceiling?: number, service?: string) => void>(),
    smooth: vi.fn<(bitrate: number, service?: string) => void>(),
    subscribe: () => () => undefined,
  },
}));

// The tester's switches, which a test can change.
const tuned = vi.hoisted(() => ({}) as Tuning);

vi.mock(import('../platform/tuning'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, tuning: Object.assign(tuned, actual.TUNING_DEFAULTS) };
});

// The play stage marks the session sets, by the finder they belong to.
const marks = vi.hoisted(() => ({ playMark: vi.fn() }));

vi.mock('./play-marks', () => ({ playMark: marks.playMark }));

vi.mock('../data/playback', () => ({
  progress: { record: kept.progress, clear: kept.cleared },
  sourceMemory: { record: kept.sourceMemory },
  releaseMemory: { remember: kept.releases },
  rememberFirstFrame: kept.frame,
  scorecard: { record: kept.scorecard },
  bandwidth: kept.bandwidth,
}));

// The BannerTV account, asked to send what was saved soon once playback stops.
const account = vi.hoisted(() => ({ pushSoon: vi.fn() }));

vi.mock('../data/sync', () => ({ pushAccountSoon: account.pushSoon }));

// Engines that load at once and hold whatever tracks the test gives them.
vi.mock('./engines/choose', () => ({
  chooseEngine: () => Promise.resolve('hls.js'),
  fallbackEngine: (_name: Engine['name'], _url: string, tried: ReadonlySet<Engine['name']>) =>
    fake.fallback && !tried.has(fake.fallback) ? fake.fallback : undefined,
  createEngine: (
    name: Engine['name'],
    video: HTMLVideoElement,
    listener: EngineListener,
    options?: { file?: { name?: string } },
  ) => {
    const engine: FakeEngine = {
      name,
      listener,
      options,
      audio: [],
      text: [],
      seeks: 0,
      coming: false,
      report: null,
      textComing: () => engine.coming,
      fileText: () => engine.report,
      seeked: () => {
        engine.seeks++;
      },
      load: (_url, startAt) => {
        engine.startAt = startAt;
        if (fake.holds) {
          engine.coming = true;
          engine.report = { state: 'waiting' };
        }
        if (fake.plays) void video.play();
        return Promise.resolve();
      },
      isLive: () => engine.live === true,
      liveWindow: () => (engine.live ? (engine.window ?? null) : null),
      audioTracks: () => engine.audio,
      selectAudio: (id) => {
        engine.audio = engine.audio.map((track) => ({ ...track, active: track.id === id }));
      },
      textTracks: () => engine.text,
      selectText: (id) => {
        engine.text = engine.text.map((track) => ({ ...track, active: track.id === id }));
      },
      destroy: () => undefined,
    };
    fake.engines.push(engine);
    return engine;
  },
}));

/** The parts of a media element the session listens to. */
class FakeVideo extends EventTarget {
  paused = true;
  currentTime = 0;
  playbackRate = 1;
  // A two-hour film, so the bitrates below follow from the sizes.
  duration = 7200;
  // Left out unless a test says the stream has told its length (HAVE_METADATA is 1).
  readyState?: number;

  play() {
    if (this.paused) {
      this.paused = false;
      this.fire('play');
    }
    return Promise.resolve();
  }

  pause() {
    if (!this.paused) {
      this.paused = true;
      this.fire('pause');
    }
  }

  fire(type: string) {
    this.dispatchEvent(new Event(type));
  }
}

const first = labStream({ label: 'First', url: 'https://media.example.com/first.mkv' }, 0)!;
const second = labStream({ label: 'Second', url: 'https://media.example.com/second.mkv' }, 1)!;

/** A stream with the size and resolution an addon would give, so its bitrate is known. */
function sized(file: string, rank: number, gigabytes: number, resolution: Resolution): StreamEntry {
  const entry = labStream({ label: file, url: `https://media.example.com/${file}.mkv` }, rank)!;
  return { ...entry, facts: { ...entry.facts, sizeBytes: gigabytes * 1e9, resolution } };
}

// Over two hours: 80, 50, 30 and about 17 Mbit/s.
const remux = sized('remux', 2, 72, '2160p');
const web4k = sized('web4k', 3, 45, '2160p');
const bluray = sized('bluray', 4, 27, '1080p');
const web = sized('web', 5, 15, '1080p');

interface SetupOptions {
  sportsStability?: boolean;
  backup?: StreamEntry;
  /** What finder.lighter() offers, best first. Nothing lighter by default. */
  lighter?: StreamEntry[];
  autoFailover?: boolean;
  preserveLiveSource?: boolean;
  remember?: boolean;
  continueRow?: boolean;
  fileSubtitles?: boolean;
  /** The running time the title's page gives, in seconds. None by default. */
  runtime?: number;
  /** A film, tt1, by default. */
  type?: string;
  videoId?: string;
}

function setup(options: SetupOptions = {}) {
  const video = new FakeVideo();
  const markFailed = vi.fn<(entry: StreamEntry) => void>();
  const offered = options.lighter ?? [];
  const lighter = vi.fn((_current: StreamEntry, tried: ReadonlySet<string>) =>
    offered.find((entry) => !tried.has(entryKey(entry))),
  );
  const finder = {
    next: (tried: ReadonlySet<string>) =>
      [first, second].find((entry) => !tried.has(entryKey(entry))),
    markFailed,
    sportsBackup: (_current: StreamEntry, tried: ReadonlySet<string>) =>
      options.backup && !tried.has(entryKey(options.backup)) ? options.backup : undefined,
    lighter,
    runtimeSeconds: () => options.runtime ?? 7200,
    knownRuntimeSeconds: () => options.runtime,
  } as unknown as StreamFinder;
  const session = createPlaybackSession({
    video: video as unknown as HTMLVideoElement,
    type: options.type ?? 'movie',
    metaId: 'tt1',
    videoId: options.videoId ?? 'tt1',
    finder,
    autoFailover: options.autoFailover ?? true,
    preserveLiveSource: options.preserveLiveSource ?? false,
    sportsStability: options.sportsStability,
    remember: options.remember,
    continueRow: options.continueRow,
    fileSubtitles: options.fileSubtitles,
  });
  return { video, session, markFailed, lighter };
}

/** Lets the engine choice and load, which are promises, run. */
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function lastEngine(): FakeEngine {
  return fake.engines[fake.engines.length - 1]!;
}

const track = (id: string, active = false): EngineTrack => ({ id, lang: id, label: id, active });

type Session = ReturnType<typeof createPlaybackSession>;

/** Opens `entry` at `at` seconds and gets it to its first picture. */
async function start(
  session: Session,
  video: FakeVideo,
  entry: StreamEntry,
  at = 0,
  options?: { chosen?: boolean; handPicked?: boolean },
) {
  session.play(entry, at, options);
  await settle();
  void video.play();
  video.fire('playing');
  if (at > 0) {
    video.currentTime = at;
    video.fire('timeupdate');
  }
}

/** Plays on for `seconds` without buffering, the clock and the picture moving together. */
function playFor(video: FakeVideo, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    vi.advanceTimersByTime(1000);
    video.currentTime += 1;
    video.fire('timeupdate');
  }
}

/** Stops to buffer and is still waiting `ms` later. */
function wait(video: FakeVideo, ms: number) {
  video.fire('waiting');
  vi.advanceTimersByTime(ms);
}

/** Stops to buffer for `ms`, then plays on. */
function rebuffer(video: FakeVideo, ms: number) {
  wait(video, ms);
  video.fire('playing');
}

/**
 * Three waits of a second and a half within half a minute: more than the
 * connection gives. The third is still going on, as the session judges it a
 * second in.
 */
function struggle(video: FakeVideo) {
  for (let i = 0; i < 3; i++) {
    playFor(video, 10);
    if (i < 2) rebuffer(video, 1500);
    else wait(video, 1500);
  }
}

/**
 * The stream stops loading after it played: it is opened again once, where it
 * was, and that stops too before a picture, so the session goes on as it did
 * before opening streams again.
 */
async function stopTwice() {
  lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
  await settle();
  lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
  await settle();
}

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  vi.useFakeTimers();
  fake.engines.length = 0;
  fake.plays = false;
  fake.fallback = undefined;
  fake.holds = false;
  kept.progress.mockClear();
  kept.cleared.mockClear();
  kept.sourceMemory.mockClear();
  kept.releases.mockClear();
  kept.frame.mockClear();
  kept.scorecard.mockClear();
  kept.bandwidth.struggled.mockClear();
  kept.bandwidth.smooth.mockClear();
  account.pushSoon.mockClear();
  marks.playMark.mockClear();
  Object.assign(tuned, TUNING_DEFAULTS);
  // Each landing read is printed for the TV round; here the log is read instead.
  clearLandings();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a paused stream', () => {
  it('is not failed over when the viewer paused it while it buffered', async () => {
    const { video, session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    void video.play();
    video.fire('playing');
    video.fire('waiting');
    expect(session.get().status).toBe('buffering');

    session.pause();
    await vi.advanceTimersByTimeAsync(STALL_MS * 2);
    expect(markFailed).not.toHaveBeenCalled();
    expect(session.get()).toMatchObject({ status: 'paused', entry: first });

    // Played again and still starved, it is opened again where it was, then moves on as before.
    session.resume();
    video.fire('waiting');
    await vi.advanceTimersByTimeAsync(STALL_MS);
    expect(markFailed).not.toHaveBeenCalled();
    expect(session.get()).toMatchObject({ entry: first, reconnecting: true });
    await settle();
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream did not start'));
    expect(markFailed).toHaveBeenCalledWith(first);
    expect(session.get().entry).toBe(second);
  });

  it('is not failed over by a starved stream reporting it is waiting just after the pause', async () => {
    const { video, session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    void video.play();
    video.fire('playing');

    session.pause();
    video.fire('waiting');
    await vi.advanceTimersByTimeAsync(STALL_MS * 2);
    expect(markFailed).not.toHaveBeenCalled();
    expect(session.get()).toMatchObject({ status: 'paused', entry: first });
  });

  it('does not run out its start time while the viewer has it paused', async () => {
    const { session, markFailed } = setup();
    session.play(first, 0);
    await settle();

    session.pause();
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS * 2);
    expect(markFailed).not.toHaveBeenCalled();

    session.resume();
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    expect(markFailed).toHaveBeenCalledWith(first);
    expect(session.get().entry).toBe(second);
  });

  it('shows as paused when OK pauses it before the first picture, and starts its clock again on Play', async () => {
    fake.plays = true;
    const { video, session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    expect(video.paused).toBe(false);
    expect(session.get().status).toBe('loading');

    session.togglePlay();
    expect(session.get().status).toBe('paused');
    expect(vi.getTimerCount()).toBe(0);

    session.resume();
    expect(session.get().status).toBe('loading');
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    expect(markFailed).toHaveBeenCalledWith(first);
  });

  it.each(['loadedmetadata', 'durationchange'] as const)(
    'enables Play on %s when the decoder opens already paused',
    async (event) => {
      fake.plays = false;
      const { video, session, markFailed } = setup();
      session.play(second, 19, { chosen: true, paused: true });
      await settle();
      video.readyState = 1;
      video.fire(event);
      expect(session.get()).toMatchObject({ entry: second, status: 'paused' });
      expect(video.paused).toBe(true);
      await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS * 2);
      expect(markFailed).not.toHaveBeenCalled();
      session.resume();
      expect(session.get().status).toBe('loading');
    },
  );

  it('opens paused when it replaces one the viewer had paused, and starts its clock on Play', async () => {
    fake.plays = true;
    const { video, session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    void video.play();
    video.fire('playing');
    session.pause();

    // Quality on the paused film: the other stream opens paused, with no start clock.
    session.play(second, 12, { chosen: true, paused: true });
    await settle();
    expect(video.paused).toBe(true);
    expect(session.get()).toMatchObject({ status: 'paused', entry: second });
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS * 2);
    expect(markFailed).not.toHaveBeenCalled();

    session.resume();
    expect(session.get().status).toBe('loading');
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    expect(markFailed).toHaveBeenCalledWith(second);
  });

  it('stays paused on the stream that takes over when the one opened paused fails', async () => {
    fake.plays = true;
    const { video, session } = setup();
    session.play(first, 12, { chosen: true, paused: true });
    await settle();
    expect(session.get().status).toBe('paused');

    lastEngine().listener.fatal(new PlaybackError('network', 'The link has expired'));
    await settle();
    expect(session.get()).toMatchObject({ status: 'paused', entry: second, failedOver: true });
    expect(video.paused).toBe(true);
    expect(lastEngine().startAt).toBe(12);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('carries a place picked on a stream opened paused to the next one, and tells the engine', async () => {
    fake.plays = true;
    const { session } = setup();
    session.play(first, 2400, { chosen: true, paused: true });
    await settle();

    // Start over before the first picture, with the film's length known.
    session.seek(0);
    expect(lastEngine().seeks).toBe(1);
    expect(session.carryOn()).toBe(0);
  });

  it('opens a fallback engine where the viewer moved a stream opened paused', async () => {
    fake.plays = true;
    fake.fallback = 'native';
    const { video, session } = setup();
    session.play(first, 2400, { chosen: true, paused: true });
    await settle();
    session.seek(2430);

    lastEngine().listener.fatal(new PlaybackError('format', 'hls.js cannot play this'));
    await settle();
    expect(lastEngine()).toMatchObject({ name: 'native', startAt: 2430 });
    expect(session.get()).toMatchObject({ status: 'paused', entry: first });

    // The element the first engine let go of reads 0 for a moment: that is not a place.
    video.currentTime = 0;
    video.fire('timeupdate');
    expect(session.carryOn()).toBe(2430);
  });

  it('stays paused when the engine starts the video after the viewer paused', async () => {
    fake.plays = true;
    const { video, session } = setup();
    session.play(first, 0);
    // Hidden or paused while the engine was still being chosen.
    session.pause();
    await settle();
    expect(video.paused).toBe(true);
    expect(session.get().status).toBe('paused');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('tracks the viewer chose', () => {
  it('are chosen again when Try again opens the same stream in a new engine', async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    const before = lastEngine();
    before.text = [track('eng|English')];
    before.audio = [track('eng|English', true), track('fre|French')];
    before.listener.tracks();
    session.selectText('eng|English');
    session.selectAudio('fre|French');

    session.play(first, 42);
    await settle();
    const after = lastEngine();
    expect(after).not.toBe(before);
    after.text = [track('eng|English')];
    after.audio = [track('eng|English', true), track('fre|French')];
    after.listener.tracks();
    expect(session.get().text).toEqual([track('eng|English', true)]);
    expect(session.get().audio).toEqual([track('eng|English'), track('fre|French', true)]);
  });

  it('are not carried over to another stream', async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    lastEngine().text = [track('eng|English')];
    session.selectText('eng|English');

    session.play(second, 0);
    await settle();
    lastEngine().text = [track('eng|English')];
    lastEngine().listener.tracks();
    expect(session.get().text).toEqual([track('eng|English')]);
  });
});

describe("cues of the stream's own subtitles", () => {
  const cue = (start: number, end: number, text: string) => ({
    start,
    end,
    lines: [[{ text }]],
  });

  it('are added to as hls.js and Shaka hand them over, each once', async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    const { listener } = lastEngine();
    listener.cues('eng', [cue(1, 2, 'One'), cue(3, 4, 'Two')]);
    // Sent again after an audio switch, with one more.
    listener.cues('eng', [cue(3, 4, 'Two'), cue(5, 6, 'Three')]);
    expect(session.get().streamCues.eng).toEqual([
      cue(1, 2, 'One'),
      cue(3, 4, 'Two'),
      cue(5, 6, 'Three'),
    ]);
  });

  it("are replaced whole when the engine says so, as Android's are when a line closes", async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    const { listener } = lastEngine();
    listener.cues('2:0', [cue(1, Infinity, 'Hello')], true);
    expect(session.get().streamCues['2:0']).toEqual([cue(1, Infinity, 'Hello')]);
    listener.cues('2:0', [cue(1, 3, 'Hello')], true);
    expect(session.get().streamCues['2:0']).toEqual([cue(1, 3, 'Hello')]);
    // Another track's are left as they are, and an empty list clears the track.
    listener.cues('2:1', [cue(2, Infinity, 'Bonjour')], true);
    listener.cues('2:0', [], true);
    expect(session.get().streamCues).toEqual({ '2:0': [], '2:1': [cue(2, Infinity, 'Bonjour')] });
  });

  it('take a whole track’s timing at once, which the lines it hands over later add none to', async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    const { listener } = lastEngine();
    listener.cues('eng', [cue(1, 2, 'One')]);
    listener.timings?.({
      'mkv:2': [
        { start: 1, end: 2.5 },
        { start: 4, end: 5 },
      ],
    });
    // A block's own length can differ from the index's: no near copy of the line.
    listener.cues('mkv:2', [cue(1, 2.49, 'One'), cue(4, 5, 'Two')], true);
    expect(session.get().streamTimings).toEqual({
      eng: [{ start: 1, end: 2 }],
      'mkv:2': [
        { start: 1, end: 2.5 },
        { start: 4, end: 5 },
      ],
    });
    expect(session.get().streamCues['mkv:2']).toEqual([cue(1, 2.49, 'One'), cue(4, 5, 'Two')]);
  });

  it('from a stream played before are dropped', async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    const before = lastEngine();
    before.listener.cues('2:0', [cue(1, Infinity, 'Old')], true);
    session.play(second, 0);
    await settle();
    before.listener.cues('2:0', [cue(1, Infinity, 'Old, late')], true);
    expect(session.get().streamCues).toEqual({});
  });
});

describe("the video file's own subtitles", () => {
  const cost: FileTextCost = {
    requests: 1,
    bytes: 65536,
    walks: 1,
    lines: 0,
    lineRequests: 0,
    lineBytes: 0,
    failedReads: 0,
  };

  it('are asked for by the file’s name, and their state comes in with the tracks', async () => {
    const { session } = setup();
    const named = {
      ...first,
      stream: {
        ...first.stream,
        behaviorHints: { ...first.stream.behaviorHints, filename: 'Film.2023.1080p.mkv' },
      },
    };
    session.play(named, 0);
    await settle();
    const engine = lastEngine();
    expect(engine.options).toEqual({ file: { name: 'Film.2023.1080p.mkv' } });
    engine.coming = true;
    engine.report = { state: 'reading' };
    engine.listener.tracks();
    expect(session.get()).toMatchObject({ textComing: true, fileText: { state: 'reading' } });
    engine.coming = false;
    engine.text = [{ id: 'mkv:2', lang: 'en', label: '', active: false, picture: false }];
    engine.report = { state: 'none', why: 'no-index', ms: 10, cost };
    engine.listener.tracks();
    expect(session.get()).toMatchObject({
      textComing: false,
      fileText: { state: 'none', why: 'no-index' },
    });
    session.play(second, 0);
    expect(session.get()).toMatchObject({ textComing: false, fileText: null, streamTimings: {} });
  });

  it('hold the choice from the moment the engine is named, before it lists any track', async () => {
    fake.holds = true;
    const { session } = setup();
    const seen: Array<{ engine: string | null; textComing: boolean }> = [];
    session.subscribe(() => {
      const { engine, textComing } = session.get();
      seen.push({ engine, textComing });
    });
    session.play(first, 0);
    await settle();
    const named = seen.filter((state) => state.engine === 'hls.js');
    expect(named.length).toBeGreaterThan(0);
    expect(named.every((state) => state.textComing)).toBe(true);
    expect(session.get()).toMatchObject({ textComing: true, fileText: { state: 'waiting' } });
  });

  it('are not read for the Lab’s test streams, nor for BannerTV Demo’s', async () => {
    const lab = setup({ fileSubtitles: false });
    lab.session.play(first, 0);
    await settle();
    expect(lastEngine().options).toEqual({ file: undefined });
    const demo = setup();
    demo.session.play({ ...first, addonId: BANNERTV_DEMO_ID }, 0);
    await settle();
    expect(lastEngine().options).toEqual({ file: undefined });
  });
});

describe('a stream that keeps buffering', () => {
  it('steps down to a lighter stream at the same place after three long waits', async () => {
    const { video, session, lighter } = setup({ lighter: [bluray, web] });
    await start(session, video, remux);
    playFor(video, 300);
    rebuffer(video, 1500);
    playFor(video, 20);
    rebuffer(video, 1500);
    playFor(video, 20);
    expect(session.get().entry).toBe(remux);

    // The third is judged a second in, without waiting for it to end.
    wait(video, 999);
    expect(session.get().entry).toBe(remux);
    vi.advanceTimersByTime(1);
    // With what plays, so the step down keeps to its language and length.
    expect(lighter).toHaveBeenCalledWith(
      remux,
      expect.anything(),
      expect.objectContaining({ entry: remux }),
    );
    expect(session.get()).toMatchObject({ entry: bluray, position: 340, steppedDown: true });
    expect(kept.bandwidth.struggled).toHaveBeenCalledWith(80e6, undefined);
    await settle();
    expect(lastEngine().startAt).toBe(340);

    video.fire('playing');
    expect(session.get()).toMatchObject({ status: 'playing', entry: bluray, steppedDown: false });
  });

  it('steps down after fifteen seconds of waiting in all, in fewer stops', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    rebuffer(video, 7000);
    playFor(video, 30);
    expect(session.get().entry).toBe(remux);

    wait(video, 7999);
    expect(session.get().entry).toBe(remux);
    vi.advanceTimersByTime(1);
    expect(session.get()).toMatchObject({ entry: bluray, position: 90, steppedDown: true });
  });

  it('steps down during one wait of fifteen seconds, before it counts as a dead link', async () => {
    const { video, session, markFailed } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    wait(video, 14999);
    expect(session.get()).toMatchObject({ entry: remux, status: 'buffering' });
    vi.advanceTimersByTime(1);
    expect(session.get()).toMatchObject({ entry: bluray, position: 60, steppedDown: true });
    expect(kept.bandwidth.struggled).toHaveBeenCalledWith(80e6, undefined);
    // The remux played, so it is not marked as broken.
    expect(markFailed).not.toHaveBeenCalled();
  });

  it('does not count the buffering a jump causes in a wait already going on', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    rebuffer(video, 1500);
    playFor(video, 10);
    wait(video, 500);
    session.seek(1800);
    // The jump's own loading, however long, is the jump's.
    vi.advanceTimersByTime(14000);
    video.fire('playing');
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false });
  });

  it('does not count waits shorter than a second', async () => {
    const { video, session, lighter } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    for (let i = 0; i < 5; i++) {
      playFor(video, 10);
      rebuffer(video, 900);
    }
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false, struggling: false });
    expect(lighter).not.toHaveBeenCalled();
    expect(kept.bandwidth.struggled).not.toHaveBeenCalled();
  });

  it.each([
    ['the viewer jumps', (session: Session) => session.seek(1800)],
    ['the video seeks', (_session: Session, video: FakeVideo) => video.fire('seeking')],
  ])('does not count waits just after %s', async (_name, jump) => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    jump(session, video);
    // All three begin within ten seconds of the jump.
    rebuffer(video, 3000);
    playFor(video, 2);
    rebuffer(video, 2000);
    playFor(video, 1);
    rebuffer(video, 1500);
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false });

    // Once the jump is well behind, waiting counts again.
    struggle(video);
    expect(session.get()).toMatchObject({ entry: bluray, steppedDown: true });
  });

  it('forgets waits more than two minutes old', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    rebuffer(video, 1500);
    playFor(video, 10);
    rebuffer(video, 1500);
    playFor(video, REBUFFER_WINDOW_MS / 1000);
    rebuffer(video, 1500);
    playFor(video, 10);
    rebuffer(video, 1500);
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false });

    // Three within two minutes again.
    playFor(video, 10);
    wait(video, 1500);
    expect(session.get()).toMatchObject({ entry: bluray, steppedDown: true });
  });

  it('keeps a stream the viewer chose, and says it is struggling', async () => {
    const { video, session, lighter } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60, { chosen: true });
    struggle(video);
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false, struggling: true });
    expect(lighter).not.toHaveBeenCalled();
    // The limit is still lowered, so auto-play picks a lighter stream next time.
    expect(kept.bandwidth.struggled).toHaveBeenCalledWith(80e6, undefined);
  });

  it('keeps a stream when it may not move on by itself', async () => {
    const { video, session, lighter } = setup({ lighter: [bluray], autoFailover: false });
    await start(session, video, remux, 60);
    struggle(video);
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false, struggling: true });
    expect(lighter).not.toHaveBeenCalled();
  });

  it('says it is struggling when nothing lighter is left, until another stream plays', async () => {
    const { video, session, lighter } = setup();
    await start(session, video, remux, 60);
    struggle(video);
    expect(lighter).toHaveBeenCalled();
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false, struggling: true });

    session.play(web, 120);
    expect(session.get().struggling).toBe(false);
  });

  it('steps down at most twice', async () => {
    const { video, session, lighter } = setup({ lighter: [web4k, bluray, web] });
    await start(session, video, remux, 60);
    struggle(video);
    expect(session.get().entry).toBe(web4k);
    await settle();
    video.fire('playing');

    struggle(video);
    expect(session.get().entry).toBe(bluray);
    await settle();
    video.fire('playing');

    struggle(video);
    expect(session.get()).toMatchObject({ entry: bluray, steppedDown: false, struggling: true });
    expect(lighter).toHaveBeenCalledTimes(2);
    expect(kept.bandwidth.struggled.mock.calls).toEqual([
      [80e6, undefined],
      [50e6, undefined],
      [30e6, undefined],
    ]);
  });

  it('works the bitrate out from the title running time while the video length is unknown', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    video.duration = NaN;
    await start(session, video, remux, 60);
    struggle(video);
    expect(kept.bandwidth.struggled).toHaveBeenCalledWith(80e6, undefined);
  });

  it('is not judged when the viewer pauses while it waits', async () => {
    const { video, session, lighter } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    rebuffer(video, 1500);
    playFor(video, 10);
    rebuffer(video, 1500);
    playFor(video, 10);
    // Paused before the third wait has gone on long enough to count.
    wait(video, 500);
    session.pause();
    expect(session.get()).toMatchObject({ status: 'paused', entry: remux, steppedDown: false });

    vi.advanceTimersByTime(60000);
    session.resume();
    video.fire('playing');
    expect(session.get()).toMatchObject({ status: 'playing', entry: remux, steppedDown: false });
    expect(lighter).not.toHaveBeenCalled();
  });

  it('does not count the time paused while it waits', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    video.fire('waiting');
    vi.advanceTimersByTime(5000);
    session.pause();
    vi.advanceTimersByTime(60000);
    session.resume();
    video.fire('playing');
    playFor(video, 10);

    // Fourteen seconds of waiting in two stops: not yet too much.
    rebuffer(video, 9000);
    expect(session.get()).toMatchObject({ entry: remux, steppedDown: false });
  });
});

describe('a stream that plays smoothly', () => {
  it('tells the bandwidth memory after ten minutes without waiting', async () => {
    const { video, session } = setup();
    await start(session, video, bluray, 60);
    playFor(video, SMOOTH_AFTER_S - 1);
    expect(kept.bandwidth.smooth).not.toHaveBeenCalled();

    playFor(video, 1);
    expect(kept.bandwidth.smooth).toHaveBeenCalledWith(30e6);
    playFor(video, SMOOTH_AFTER_S);
    expect(kept.bandwidth.smooth).toHaveBeenCalledTimes(1);
  });

  it('counts the ten minutes again after a wait', async () => {
    const { video, session } = setup();
    await start(session, video, bluray, 60);
    playFor(video, 400);
    rebuffer(video, 500);
    playFor(video, 400);
    expect(kept.bandwidth.smooth).not.toHaveBeenCalled();

    playFor(video, 200);
    expect(kept.bandwidth.smooth).toHaveBeenCalledWith(30e6);
  });

  it('says nothing good about a stream that already struggled', async () => {
    const { video, session } = setup();
    await start(session, video, remux, 60, { chosen: true });
    struggle(video);
    video.fire('playing');
    playFor(video, SMOOTH_AFTER_S + 60);
    expect(kept.bandwidth.smooth).not.toHaveBeenCalled();
  });

  it('undoes its raise when it later keeps buffering', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    playFor(video, SMOOTH_AFTER_S);
    expect(kept.bandwidth.smooth).toHaveBeenCalledWith(80e6);
    struggle(video);
    // The limit before the raise, from the memory.
    expect(kept.bandwidth.struggled).toHaveBeenCalledWith(80e6, 40e6);
  });

  it('restores the service limit after a smooth start followed by buffering', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    const torbox = { ...remux, facts: { ...remux.facts, service: 'TB' } };
    await start(session, video, torbox, 60);
    playFor(video, SMOOTH_AFTER_S);
    expect(kept.bandwidth.smooth).toHaveBeenCalledWith(80e6, 'TB');
    struggle(video);
    expect(kept.bandwidth.struggled).toHaveBeenCalledWith(80e6, 25e6, 'TB');
  });

  it('takes the lower bitrate when the video is longer than the title says', async () => {
    const { video, session } = setup();
    // Four hours of video, where the title says two (extras, or a wrong running time).
    video.duration = 14400;
    await start(session, video, remux, 60);
    playFor(video, SMOOTH_AFTER_S);
    expect(kept.bandwidth.smooth).toHaveBeenCalledWith(40e6);
  });
});

describe('a stream far shorter than the title', () => {
  /** Opens `entry` at `at` seconds as a file `seconds` long, which the engine has just read. */
  async function open(
    session: Session,
    video: FakeVideo,
    entry: StreamEntry,
    seconds: number,
    at = 0,
    options?: { chosen?: boolean; handPicked?: boolean },
  ) {
    session.play(entry, at, options);
    await settle();
    video.duration = seconds;
    video.fire('durationchange');
  }

  it('is moved on from at the same place, as a stream that failed, and keeps nothing', async () => {
    const { video, session, markFailed } = setup({ runtime: 2700 });
    await open(session, video, first, 30, 600);
    expect(markFailed).toHaveBeenCalledWith(first);
    expect(session.get().entry).toBe(second);
    expect(session.get().failedOver).toBe(true);
    // The next file shows no length until it gives its own: never the clip's.
    expect(session.get().duration).toBe(0);
    await settle();
    expect(lastEngine().startAt).toBe(600);
    expect(kept.progress).not.toHaveBeenCalled();
    expect(kept.sourceMemory).toHaveBeenCalledWith(first.addonId, false);

    // The next one, the episode's length, plays and keeps its place.
    video.duration = 2640;
    video.fire('durationchange');
    void video.play();
    video.fire('playing');
    video.currentTime = 600;
    video.fire('timeupdate');
    playFor(video, 30);
    session.saveProgress();
    expect(session.get().entry).toBe(second);
    expect(kept.progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: 630, duration: 2640 }),
    );
  });

  it('is found at its first picture when its length came before the engine could tell', async () => {
    const { video, session, markFailed } = setup({ runtime: 2700 });
    session.play(first, 600);
    await settle();
    video.duration = 30;
    void video.play();
    video.fire('playing');
    expect(markFailed).toHaveBeenCalledWith(first);
    expect(session.get().entry).toBe(second);
    await settle();
    expect(lastEngine().startAt).toBe(600);
    expect(session.get().status).toBe('loading');
  });

  it('says so once no other stream is left', async () => {
    const { video, session } = setup({ runtime: 2700 });
    await open(session, video, first, 30);
    await settle();
    expect(session.get().entry).toBe(second);
    video.duration = 45;
    video.fire('durationchange');
    expect(session.get().status).toBe('failed');
    expect(session.get().error?.kind).toBe('clip');
    void video.play();
    video.fire('playing');
    expect(session.get().status).toBe('failed');
    expect(kept.progress).not.toHaveBeenCalled();
  });

  it('plays when the viewer picked it, never keeps its place, and says it was only a clip at its end', async () => {
    for (const options of [{ handPicked: true }, undefined]) {
      kept.progress.mockClear();
      const { video, session, markFailed } = setup({
        runtime: 2700,
        autoFailover: options !== undefined,
      });
      await open(session, video, first, 30, 0, options);
      void video.play();
      video.fire('playing');
      playFor(video, 20);
      session.saveProgress();
      expect(session.get().status).toBe('playing');
      expect(session.get().clip).toBe(true);
      expect(markFailed).not.toHaveBeenCalled();
      // Its end is not the video's: no end, no next stream, nothing kept.
      video.fire('ended');
      expect(session.get().entry).toBe(first);
      expect(session.get().status).toBe('failed');
      expect(session.get().error?.kind).toBe('clip');
      expect(markFailed).toHaveBeenCalledWith(first);
      await settle();
      expect(session.get().entry).toBe(first);
      session.destroy();
      expect(kept.progress).not.toHaveBeenCalled();
    }
  });

  it("leaves the next stream at the place the clip was opened at, not at the clip's clock", async () => {
    const { video, session } = setup({ runtime: 2700 });
    await open(session, video, first, 30, 600, { handPicked: true });
    void video.play();
    video.fire('playing');
    session.seek(0);
    video.fire('seeked');
    playFor(video, 5);
    expect(session.get().clip).toBe(true);
    expect(session.carryOn()).toBe(600);
    // Nor is a move in it one the next stream starts at.
    expect(session.moves()).toBe(0);
    session.destroy();
  });

  it('takes nothing from the clip it let go of, when its engine tells all in one go', async () => {
    // Android's bridge sends the length, the end and the picture in one state message.
    const { video, session } = setup({ runtime: 2700 });
    session.play(first, 600);
    await settle();
    video.duration = 30;
    video.fire('durationchange');
    video.fire('ended');
    video.fire('playing');
    expect(session.get().entry).toBe(second);
    expect(session.get().status).toBe('loading');
    expect(session.get().failedOver).toBe(true);
    expect(session.get().clip).toBe(false);
    expect(kept.progress).not.toHaveBeenCalled();
    // The next stream's start clock still runs: it fails if nothing plays.
    await settle();
    vi.advanceTimersByTime(START_TIMEOUT_MS);
    expect(session.get().status).toBe('failed');
    expect(session.get().error?.kind).toBe('network');
  });

  it("is never judged for a special, which the series' running time says nothing about", async () => {
    const { video, session, markFailed } = setup({
      runtime: 1320,
      type: 'series',
      videoId: 'tt1:0:3',
    });
    await open(session, video, first, 180);
    void video.play();
    video.fire('playing');
    playFor(video, 10);
    session.saveProgress();
    expect(markFailed).not.toHaveBeenCalled();
    expect(session.get().entry).toBe(first);
    expect(kept.progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: 10, duration: 180 }),
    );
    // An episode of season 1 that short is a clip.
    const regular = setup({ runtime: 1320, type: 'series', videoId: 'tt1:1:3' });
    await open(regular.session, regular.video, first, 180);
    expect(regular.markFailed).toHaveBeenCalledWith(first);
  });

  it('is not judged without the running time from the title page, under 20 minutes, nor for five minutes or more', async () => {
    for (const [runtime, seconds] of [
      [undefined, 30],
      [2700, 360],
      [900, 30],
      [240, 30],
    ] as const) {
      kept.progress.mockClear();
      const { video, session, markFailed } = setup({ runtime });
      await open(session, video, first, seconds);
      void video.play();
      video.fire('playing');
      playFor(video, 10);
      session.saveProgress();
      expect(markFailed).not.toHaveBeenCalled();
      expect(session.get().entry).toBe(first);
      expect(kept.progress).toHaveBeenLastCalledWith(
        expect.objectContaining({ position: 10, duration: seconds }),
      );
    }
  });

  it('is judged again for each stream: a clip passed over leaves the next one kept', async () => {
    const { video, session } = setup({ runtime: 2700 });
    await open(session, video, first, 30);
    await settle();
    expect(session.get().entry).toBe(second);
    video.duration = 2640;
    video.fire('durationchange');
    void video.play();
    video.fire('playing');
    playFor(video, 5);
    video.fire('ended');
    expect(kept.progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: 2640, duration: 2640 }),
    );
  });
});

describe('a stream that is not remembered', () => {
  it('keeps no record of how it played, buffering or smooth', async () => {
    const { video, session } = setup({ lighter: [bluray], remember: false });
    await start(session, video, remux, 60);
    struggle(video);
    expect(session.get().entry).toBe(bluray);
    await settle();
    video.fire('playing');
    playFor(video, SMOOTH_AFTER_S + 30);

    expect(kept.bandwidth.struggled).not.toHaveBeenCalled();
    expect(kept.bandwidth.smooth).not.toHaveBeenCalled();
    expect(kept.progress).not.toHaveBeenCalled();
    expect(kept.sourceMemory).not.toHaveBeenCalled();
    expect(kept.releases).not.toHaveBeenCalled();
  });
});

describe('the release kept for the title', () => {
  it('is the stream that played half a minute, kept once', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    playFor(video, 20);
    expect(kept.releases).not.toHaveBeenCalled();
    playFor(video, 40);
    expect(kept.releases).toHaveBeenCalledTimes(1);
    expect(kept.releases).toHaveBeenCalledWith('tt1', first);
  });

  it("is not a sports event's", async () => {
    const { video, session } = setup({ continueRow: false });
    await start(session, video, first, 600);
    playFor(video, 40);
    expect(kept.releases).not.toHaveBeenCalled();
  });

  it('is the step-down once it plays, not the stream that kept buffering', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await start(session, video, remux, 60);
    struggle(video);
    expect(session.get().entry).toBe(bluray);
    await settle();
    video.fire('playing');
    playFor(video, 40);
    expect(kept.releases).toHaveBeenLastCalledWith('tt1', bluray);
  });
});

describe('a sports replay', () => {
  it('keeps its place, marked to stay off Continue Watching, as it plays and when it ends', async () => {
    const { video, session } = setup({ continueRow: false });
    await start(session, video, first, 600);
    playFor(video, 30);
    session.saveProgress();
    expect(kept.progress).toHaveBeenLastCalledWith({
      metaId: 'tt1',
      type: 'movie',
      videoId: 'tt1',
      position: 630,
      duration: 7200,
      continueRow: false,
    });
    video.fire('ended');
    expect(kept.progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: 7200, continueRow: false }),
    );
  });

  it('is the only video kept off the row', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    playFor(video, 30);
    session.destroy();
    expect(kept.progress).toHaveBeenCalled();
    for (const [update] of kept.progress.mock.calls)
      expect(update).not.toHaveProperty('continueRow');
  });
});

describe('a live stream', () => {
  /** A broadcast already two hours in, as the TV's player reports one: no length. */
  async function live(session: Session, video: FakeVideo, entry = first) {
    video.duration = NaN;
    session.play(entry, 0);
    await settle();
    lastEngine().live = true;
    video.currentTime = 7200;
    video.duration = Infinity;
    video.fire('durationchange');
    void video.play();
    video.fire('playing');
    video.fire('timeupdate');
  }
  it('keeps the phone on the original live channel through a failed reconnect', async () => {
    const { video, session } = setup({ preserveLiveSource: true, lighter: [second] });
    await live(session, video);
    lastEngine().listener.fatal(new PlaybackError('network', 'Disconnected'));
    await settle();
    expect(session.get().entry).toBe(first);
    lastEngine().listener.fatal(new PlaybackError('network', 'Still unavailable'));
    expect(session.get()).toMatchObject({ status: 'failed', failedOver: false, entry: first });
    expect(kept.progress).not.toHaveBeenCalled();
    expect(session.playNext()).toBe(true);
    expect(session.get().entry).toBe(second);
  });

  it('keeps the sports delay through a stall and honours Go to live', async () => {
    const { video, session } = setup({ sportsStability: true });
    await live(session, video);
    lastEngine().window = { start: 7000, live: 7200, slack: 6 };
    vi.advanceTimersByTime(2 * LIVE_TICK_MS);
    expect(video.currentTime).toBe(7180);
    expect(session.get().sportsHealth?.condition).toBe('unknown');
    vi.advanceTimersByTime(11000);
    rebuffer(video, 1500);
    expect(video.currentTime).toBe(7180);
    session.goToLive();
    vi.advanceTimersByTime(2 * LIVE_TICK_MS);
    expect(video.currentTime).toBe(7200);
    session.destroy();
  });

  it('tries a compatible backup after two stalls without touching film bandwidth', async () => {
    const { video, session } = setup({ sportsStability: true, backup: second });
    await live(session, video);
    rebuffer(video, 1400);
    expect(session.get().entry).toBe(first);
    wait(video, 1200);
    expect(session.get()).toMatchObject({ entry: second, failedOver: true });
    expect(kept.bandwidth.struggled).not.toHaveBeenCalled();
    session.destroy();
  });

  it('keeps an explicitly chosen sports feed through repeated buffering', async () => {
    const { video, session } = setup({
      sportsStability: true,
      autoFailover: false,
      backup: second,
    });
    await live(session, video);
    rebuffer(video, 1400);
    rebuffer(video, 1400);
    expect(session.get()).toMatchObject({ entry: first, struggling: true });
    session.destroy();
  });

  it('says how far behind live it is, keeps jumps inside what it keeps, and goes back to live', async () => {
    const { video, session } = setup();
    await live(session, video);
    lastEngine().window = { start: 7000, live: 7200, slack: 6 };
    video.fire('timeupdate');
    expect(session.get()).toMatchObject({ behind: 0, liveWindow: { start: 7000, live: 7200 } });
    session.seek(7100);
    expect(session.get().behind).toBe(100);
    // Never past live, nor before what it keeps.
    session.seek(7400);
    expect(video.currentTime).toBe(7200);
    expect(session.get().behind).toBe(0);
    // A segment in from the oldest kept, which drops out next.
    session.seek(6000);
    expect(video.currentTime).toBe(7006);
    expect(session.get().behind).toBe(194);
    session.goToLive();
    expect(video.currentTime).toBe(7200);
    expect(session.get().behind).toBe(0);
    session.destroy();
  });

  it('falls behind live while paused, with no clock moving to say so', async () => {
    const { video, session } = setup();
    await live(session, video);
    lastEngine().window = { start: 7000, live: 7200, slack: 6 };
    video.fire('timeupdate');
    session.pause();
    video.fire('pause');
    // Live moves on; the paused clock does not.
    lastEngine().window = { start: 7030, live: 7230, slack: 6 };
    vi.advanceTimersByTime(LIVE_TICK_MS);
    expect(session.get()).toMatchObject({ status: 'paused', behind: 30 });
    session.goToLive();
    expect(session.get().behind).toBe(0);
    session.destroy();
  });

  it('never jumps back on a skip forward, and takes no judgement from a reading of 0', async () => {
    const { video, session } = setup();
    await live(session, video);
    lastEngine().window = { start: 7000, live: 7200, slack: 6 };
    session.seek(7100);
    expect(session.get().behind).toBe(100);
    // The clock ran on past where live was last read: forward stays put.
    video.currentTime = 7203;
    session.seek(7213);
    expect(video.currentTime).toBe(7203);
    // So does Go to live: live is here, not back where it was read.
    session.goToLive();
    expect(video.currentTime).toBe(7203);
    // An engine recovering the media reads 0 for a moment: not judged, and not a place.
    session.seek(7100);
    video.currentTime = 0;
    video.fire('timeupdate');
    expect(session.get()).toMatchObject({ behind: 100, position: 7100 });
    session.destroy();
  });

  it('goes back from past a live point read a moment late', async () => {
    const { video, session } = setup();
    await live(session, video);
    lastEngine().window = { start: 7000, live: 7200, slack: 6 };
    video.currentTime = 7210;
    video.fire('timeupdate');
    // Back 10 s lands on live, where it was read.
    session.seek(7200);
    expect(video.currentTime).toBe(7200);
    session.seek(7190);
    expect(video.currentTime).toBe(7190);
    session.destroy();
  });

  it('judges the start of a broadcast that keeps everything from 0', async () => {
    const { video, session } = setup();
    await live(session, video);
    lastEngine().window = { start: 0, live: 2400, slack: 6 };
    video.currentTime = 2400;
    video.fire('timeupdate');
    expect(session.get().behind).toBe(0);
    session.seek(0);
    expect(session.get().behind).toBe(2400);
    vi.advanceTimersByTime(LIVE_TICK_MS);
    expect(session.get().behind).toBe(2400);
    session.destroy();
  });

  it('reads as live, and leaves jumps alone, when the engine cannot tell where live is', async () => {
    const { video, session } = setup();
    await live(session, video);
    session.seek(7100);
    expect(session.get()).toMatchObject({ behind: 0, liveWindow: null });
    session.goToLive();
    expect(video.currentTime).toBe(7100);
    session.destroy();
  });

  it('saves nothing to resume, whenever it stops or ends', async () => {
    const { video, session } = setup();
    await live(session, video);
    expect(session.get()).toMatchObject({ live: true, duration: 0 });
    playFor(video, 60);
    video.pause();
    void video.play();
    video.fire('ended');
    session.saveProgress();
    session.destroy();
    expect(kept.progress).not.toHaveBeenCalled();
  });

  it('is told apart by the engine when it gives the broadcast a length that grows', async () => {
    const { video, session } = setup();
    session.play(first, 0);
    await settle();
    lastEngine().live = true;
    video.currentTime = 600;
    video.duration = 630;
    video.fire('durationchange');
    void video.play();
    video.fire('playing');
    playFor(video, 30);
    expect(session.get()).toMatchObject({ live: true, duration: 0 });
    session.destroy();
    expect(kept.progress).not.toHaveBeenCalled();
  });

  it('starts another stream at the live edge, not at its own clock', async () => {
    const { video, session } = setup();
    await live(session, video);
    playFor(video, 60);
    expect(session.carryOn()).toBe(0);
    // Nor at a place the viewer moves it to.
    session.seek(7100);
    expect(session.carryOn()).toBe(0);
    expect(session.moves()).toBe(0);

    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    expect(session.get()).toMatchObject({ entry: first, reconnecting: true, live: false });
    await settle();
    expect(lastEngine().startAt).toBe(0);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream did not start'));
    expect(session.get()).toMatchObject({ entry: second, failedOver: true, live: false });
    await settle();
    expect(lastEngine().startAt).toBe(0);
  });

  it('steps down at the live edge', async () => {
    const { video, session } = setup({ lighter: [bluray] });
    await live(session, video, remux);
    struggle(video);
    expect(session.get().entry).toBe(bluray);
    await settle();
    expect(lastEngine().startAt).toBe(0);
  });

  it('counts its addon as having worked after half a minute of watching, wherever its clock starts', async () => {
    const { video, session } = setup();
    await live(session, video);
    playFor(video, 20);
    expect(kept.sourceMemory).not.toHaveBeenCalled();
    playFor(video, 15);
    expect(kept.sourceMemory).toHaveBeenCalledWith(first.addonId, true);
    // A broadcast's release is not one to start the title with again.
    expect(kept.releases).not.toHaveBeenCalled();
  });
  it('is opened once, at the live edge, when it was opened where an older build saved it', async () => {
    const { video, session } = setup();
    video.duration = NaN;
    session.play(first, 1200);
    await settle();
    lastEngine().live = true;
    video.duration = Infinity;
    video.fire('durationchange');
    expect(kept.cleared).toHaveBeenCalledWith('tt1');
    vi.advanceTimersByTime(0);
    await settle();
    expect(fake.engines).toHaveLength(2);
    expect(lastEngine().startAt).toBe(0);
    expect(session.get().entry).toBe(first);

    // Live again on the new engine: no third start.
    lastEngine().live = true;
    video.fire('durationchange');
    vi.advanceTimersByTime(0);
    await settle();
    expect(fake.engines).toHaveLength(2);
  });

  it('is not opened again when it was opened at the live edge', async () => {
    const { video, session } = setup();
    await live(session, video);
    vi.advanceTimersByTime(0);
    await settle();
    expect(fake.engines).toHaveLength(1);
  });

  it('saves nothing when a jump comes before it is known to be live, and fails over at the live edge', async () => {
    const { video, session } = setup();
    video.duration = NaN;
    session.play(first, 0);
    await settle();
    // Fast forward on the loading screen.
    session.seek(30);
    expect(kept.progress).not.toHaveBeenCalled();
    expect(session.carryOn()).toBe(0);
    vi.advanceTimersByTime(START_TIMEOUT_MS);
    expect(session.get().entry).toBe(second);
    await settle();
    expect(lastEngine().startAt).toBe(0);
  });
});

describe('a stream that stops after it played', () => {
  it('is opened again once, where it was, before any other, and nothing is blamed', async () => {
    const { video, session, markFailed } = setup();
    await start(session, video, first, 600);
    lastEngine().audio = [track('eng'), track('rus', true)];
    session.selectAudio('eng');
    playFor(video, 40);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    expect(session.get()).toMatchObject({ entry: first, reconnecting: true, failedOver: false });
    expect(markFailed).not.toHaveBeenCalled();
    expect(kept.sourceMemory).not.toHaveBeenCalledWith('org.bannertv.lab', false);
    expect(session.get().attempts).toEqual([]);
    await settle();
    expect(lastEngine().startAt).toBe(640);
    // The same file keeps the audio the viewer chose.
    lastEngine().audio = [track('eng'), track('rus', true)];
    lastEngine().listener.tracks();
    expect(lastEngine().audio.find((t) => t.active)?.id).toBe('eng');
    void video.play();
    video.fire('playing');
    expect(session.get().reconnecting).toBe(false);
  });

  it('is opened again after a later stop too, once it has played half a minute since', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    playFor(video, 40);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    await settle();
    void video.play();
    video.fire('playing');
    playFor(video, 31);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    expect(session.get()).toMatchObject({ entry: first, reconnecting: true });
  });

  it('moves on as before when it stops again within half a minute of being opened again', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    playFor(video, 40);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    await settle();
    void video.play();
    video.fire('playing');
    playFor(video, 10);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    expect(session.get()).toMatchObject({ entry: second, failedOver: true, reconnecting: false });
  });

  it('is not opened again when it never played', async () => {
    const { session } = setup();
    session.play(first, 0);
    await settle();
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream did not start'));
    expect(session.get()).toMatchObject({ entry: second, failedOver: true });
  });

  it('is not opened again when the file itself is broken', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    playFor(video, 40);
    lastEngine().listener.fatal(new PlaybackError('decode', 'The decoder gave up'));
    expect(session.get()).toMatchObject({ entry: second, failedOver: true });
  });
});

describe('a screen that loses its connection', () => {
  let online: EventTarget;
  const connection = { onLine: false };

  beforeEach(() => {
    online = new EventTarget();
    connection.onLine = false;
    vi.stubGlobal('navigator', connection);
    vi.stubGlobal('addEventListener', online.addEventListener.bind(online));
    vi.stubGlobal('removeEventListener', online.removeEventListener.bind(online));
  });

  it('waits for it, trying nothing else, then opens the same stream where it was', async () => {
    const { video, session, markFailed } = setup();
    await start(session, video, first, 600);
    playFor(video, 20);
    wait(video, STALL_MS);
    expect(session.get()).toMatchObject({ status: 'loading', entry: first, offline: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(markFailed).not.toHaveBeenCalled();
    expect(session.get().entry).toBe(first);
    connection.onLine = true;
    online.dispatchEvent(new Event('online'));
    expect(session.get()).toMatchObject({ entry: first, offline: false, reconnecting: true });
    await settle();
    expect(lastEngine().startAt).toBe(620);
  });

  it('asks again every few seconds, should no event say the connection is back', async () => {
    const { video, session } = setup();
    session.play(first, 0);
    await settle();
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream did not start'));
    expect(session.get()).toMatchObject({ entry: first, offline: true });
    connection.onLine = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(session.get()).toMatchObject({ entry: first, offline: false, reconnecting: true });
    void video;
  });

  it('stops waiting when the player closes', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    const engines = fake.engines.length;
    session.destroy();
    connection.onLine = true;
    online.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.engines.length).toBe(engines);
  });
});

describe('the playback scorecard', () => {
  it('keeps how long the picture took, the waits, what auto-play did and what played', async () => {
    const { video, session } = setup();
    session.play(first, 0);
    await settle();
    vi.advanceTimersByTime(1800);
    void video.play();
    video.fire('playing');
    playFor(video, 30);
    rebuffer(video, 1500);
    rebuffer(video, 400);
    playFor(video, 30);
    lastEngine().listener.fatal(new PlaybackError('network', 'The stream stopped loading'));
    await settle();
    void video.play();
    video.fire('playing');
    playFor(video, 10);
    session.destroy();
    expect(kept.scorecard).toHaveBeenCalledTimes(1);
    expect(kept.frame).toHaveBeenCalledTimes(1);
    expect(kept.frame).toHaveBeenCalledWith(kept.scorecard.mock.calls[0]![0].at, 'hls.js');
    expect(kept.scorecard.mock.calls[0]![0]).toMatchObject({
      kind: 'film',
      outcome: 'played',
      startMs: 1800,
      // Each stream's first second goes to its clock settling: 70 played, 68 counted.
      playedS: 68,
      waits: 1,
      waitMs: 1900,
      failovers: 0,
      stepDowns: 0,
      retries: 1,
      audioChanged: false,
      subtitlesChanged: false,
    });
  });

  it("counts the viewer's changes of audio or subtitles in the first two minutes only", async () => {
    const { video, session } = setup({ type: 'series', videoId: 'tt1:1:2' });
    await start(session, video, first, 0);
    playFor(video, 30);
    session.noteChoice('subtitles');
    playFor(video, 100);
    session.noteChoice('audio');
    session.destroy();
    expect(kept.scorecard.mock.calls[0]![0]).toMatchObject({
      kind: 'episode',
      audioChanged: false,
      subtitlesChanged: true,
    });
  });

  it('says a play failed, or was left before its picture', async () => {
    const failed = setup({ autoFailover: false });
    failed.session.play(first, 0);
    await settle();
    lastEngine().listener.fatal(new PlaybackError('format', 'The TV cannot play this'));
    failed.session.destroy();
    expect(kept.scorecard.mock.calls[0]![0]).toMatchObject({ outcome: 'failed' });
    expect(kept.scorecard.mock.calls[0]![0].startMs).toBeUndefined();

    const left = setup();
    left.session.play(first, 0);
    await settle();
    left.session.destroy();
    expect(kept.scorecard.mock.calls[1]![0]).toMatchObject({ outcome: 'left', playedS: 0 });
  });

  it('keeps nothing for the Lab’s test streams', async () => {
    const video = new FakeVideo();
    const session = createPlaybackSession({
      video: video as unknown as HTMLVideoElement,
      type: 'movie',
      metaId: 'lab',
      videoId: 'lab',
      finder: {
        next: () => undefined,
        runtimeSeconds: () => 7200,
        knownRuntimeSeconds: () => undefined,
      } as unknown as StreamFinder,
      autoFailover: false,
      remember: false,
      scorecard: false,
    });
    await start(session, video, first, 0);
    session.destroy();
    expect(kept.scorecard).not.toHaveBeenCalled();
    expect(kept.frame).not.toHaveBeenCalled();
  });
});

describe('a stream picked from the list', () => {
  it('stops at the problem box when it fails, rather than move to another', async () => {
    const { video, session, markFailed } = setup();
    await start(session, video, second, 600, { chosen: true, handPicked: true });
    await stopTwice();
    expect(session.get()).toMatchObject({ status: 'failed', entry: second, failedOver: false });
    expect(markFailed).toHaveBeenCalledWith(second);
  });

  it('lets a stream opened afterwards by the session fail over again', async () => {
    const { video, session } = setup();
    await start(session, video, second, 600, { chosen: true, handPicked: true });
    session.play(second, 600);
    await settle();
    lastEngine().listener.fatal(new PlaybackError('network', 'The link has expired'));
    await settle();
    expect(session.get()).toMatchObject({ entry: first, failedOver: true });
  });
});

describe('a stream with an end', () => {
  it('is paused, not ended, once the viewer goes back from the end, and plays on from there', async () => {
    const { video, session } = setup();
    await start(session, video, first, 7190);
    video.currentTime = 7200;
    video.fire('ended');
    expect(session.get().status).toBe('ended');
    session.seek(7100);
    expect(session.get()).toMatchObject({ status: 'paused', position: 7100 });
    session.resume();
    expect(video.currentTime).toBe(7100);
  });

  it('stays ended when a seek lands on the end itself', async () => {
    const { video, session } = setup();
    await start(session, video, first, 7190);
    video.fire('ended');
    session.seek(7300);
    expect(session.get().status).toBe('ended');
  });

  it('starts at normal speed', async () => {
    const { video, session } = setup();
    expect(session.get().rate).toBe(1);
    await start(session, video, first, 600);
    expect(session.get().rate).toBe(1);
  });

  it('plays at the speed chosen, says so when the TV puts it back, and opens another stream at normal speed', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.setRate(1.25);
    expect(video.playbackRate).toBe(1.25);
    expect(session.get().rate).toBe(1.25);
    // Not a speed: Shaka's 0 while it buffers.
    video.playbackRate = 0;
    video.fire('ratechange');
    expect(session.get().rate).toBe(1.25);
    video.playbackRate = 1;
    video.fire('ratechange');
    expect(session.get().rate).toBe(1);
    session.setRate(1.5);
    session.play(second, 0);
    expect(video.playbackRate).toBe(1);
    expect(session.get().rate).toBe(1);
    session.destroy();
  });

  it('carries on from where it is', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    playFor(video, 30);
    expect(session.get().live).toBe(false);
    expect(session.carryOn()).toBe(630);
  });

  it('keeps the place it was resumed at when the viewer jumps before the first picture and leaves', async () => {
    const { video, session } = setup();
    video.duration = NaN;
    session.play(first, 1800);
    await settle();
    session.seek(1830);
    session.destroy();
    expect(kept.progress).not.toHaveBeenCalled();
  });

  it('counts the moves the next stream would start at, afresh for each stream', async () => {
    const { video, session } = setup();
    video.duration = NaN;
    session.play(first, 1800);
    await settle();
    // Before the first picture, with no length known, a move is no place yet.
    session.seek(1830);
    expect(session.moves()).toBe(0);
    expect(session.carryOn()).toBe(1800);
    // Once it plays, carryOn() follows the clock, and so each move.
    void video.play();
    video.fire('playing');
    session.seek(1900);
    expect(session.moves()).toBe(1);
    expect(session.carryOn()).toBe(1900);
    video.duration = Infinity;
    await start(session, video, second, 600);
    playFor(video, 5);
    session.seek(1200);
    expect(session.moves()).toBe(1);
    expect(session.carryOn()).toBe(1200);
    session.play(first, session.carryOn());
    expect(session.moves()).toBe(0);
    // Before its first picture, once its length is known, a move is a place.
    await settle();
    video.duration = 5000;
    video.fire('durationchange');
    session.seek(2000);
    expect(session.moves()).toBe(1);
    expect(session.carryOn()).toBe(2000);
    session.destroy();
  });

  it('is a film, not a broadcast, when its file leaves the length out', async () => {
    const { video, session } = setup();
    video.duration = Infinity;
    await start(session, video, first, 600);
    playFor(video, 30);
    expect(session.get().live).toBe(false);
    expect(session.carryOn()).toBe(630);
    session.destroy();
    // Saved against the title's running time, so it can resume.
    expect(kept.progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: 630, duration: 7200 }),
    );
  });

  it('keeps its place when it fails with nothing left to try, for Try again and for Back', async () => {
    const { video, session } = setup({ autoFailover: false });
    await start(session, video, first, 600);
    playFor(video, 30);
    await stopTwice();
    expect(session.get().status).toBe('failed');
    expect(kept.progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: 630, duration: 7200 }),
    );
    kept.progress.mockClear();
    // Letting the stream go resets the element, as Chromium does.
    video.currentTime = 0;
    video.duration = NaN;
    video.fire('timeupdate');
    expect(session.carryOn()).toBe(630);
    session.destroy();
    expect(kept.progress).not.toHaveBeenCalled();
  });
});

describe('the BannerTV account', () => {
  it('is asked to send the place soon when the viewer pauses, when it ends and on leaving', async () => {
    const { video, session } = setup();
    await start(session, video, first, 600);
    // The saves every 10 seconds keep their own schedule.
    playFor(video, 30);
    expect(kept.progress).toHaveBeenCalled();
    expect(account.pushSoon).not.toHaveBeenCalled();
    session.pause();
    expect(kept.progress).toHaveBeenLastCalledWith(expect.objectContaining({ position: 630 }));
    expect(account.pushSoon).toHaveBeenCalledTimes(1);
    session.resume();
    video.currentTime = 7200;
    video.fire('ended');
    expect(kept.progress).toHaveBeenLastCalledWith(expect.objectContaining({ position: 7200 }));
    expect(account.pushSoon).toHaveBeenCalledTimes(2);
    session.destroy();
    expect(account.pushSoon).toHaveBeenCalledTimes(3);
  });
});

describe('the streams tried', () => {
  it('lists each stream that stopped, with why, until one plays', async () => {
    const { video, session } = setup();
    session.play(first, 0);
    await settle();
    lastEngine().listener.fatal(
      new PlaybackError('network', 'The helper is off', 'stream-helper-unreachable'),
    );
    await settle();
    expect(session.get().entry).toBe(second);
    lastEngine().listener.fatal(new PlaybackError('format', 'No decoder'));
    await settle();
    expect(session.get().status).toBe('failed');
    expect(session.get().attempts.map(({ key, kind, detail }) => ({ key, kind, detail }))).toEqual([
      { key: entryKey(first), kind: 'network', detail: 'stream-helper-unreachable' },
      { key: entryKey(second), kind: 'format', detail: undefined },
    ]);

    // Try again on the last one, which plays: the list starts afresh.
    session.play(second, 0);
    await settle();
    void video.play();
    video.fire('playing');
    expect(session.get().attempts).toEqual([]);
  });

  it('lists the one stream picked from the list that would not play', async () => {
    const { video, session } = setup();
    await start(session, video, second, 600, { chosen: true, handPicked: true });
    await stopTwice();
    expect(session.get().attempts.map((attempt) => attempt.entry)).toEqual([second]);
  });
});

describe('where a jump lands', () => {
  /** The tester's switch, as `localStorage.setItem('bannertv.landing', mode)` sets it before the player opens. */
  function landingMode(mode: LandingMode | null) {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === LANDING_KEY ? mode : null),
    });
  }

  /** The element finishes a jump at `at`, as the TV's player does: it says so, then its clock moves on. */
  function land(video: FakeVideo, at: number) {
    video.currentTime = at;
    video.fire('seeked');
    vi.advanceTimersByTime(250);
    video.currentTime = at + 0.25;
    video.fire('timeupdate');
  }

  it('logs where the picture really landed, with nothing of the address, and the bar follows it', async () => {
    landingMode('measure');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    expect(video.currentTime).toBe(1800);
    // webOS reads 0 for a moment: not where it landed.
    video.fire('seeked');
    video.currentTime = 0;
    video.fire('timeupdate');
    expect(recentLandings()).toHaveLength(0);
    vi.advanceTimersByTime(250);
    video.currentTime = 1796.25;
    video.fire('timeupdate');

    expect(recentLandings()).toEqual([
      expect.objectContaining({
        engine: 'hls.js',
        container: 'mkv',
        mode: 'measure',
        paused: false,
        wanted: 1800,
        aimed: 1800,
        landed: 1796.25,
        miss: -3.75,
        corrected: false,
      }),
    ]);
    expect(session.get().position).toBe(1796.25);
    expect(session.trustedPosition()).toBe(1796.25);
    expect(console.info).toHaveBeenCalledTimes(1);
    const [line] = vi.mocked(console.info).mock.calls[0]!;
    expect(line).toMatch(/^\[BannerTV landing\] hls\.js mkv, measure, playing: /);
    for (const said of [String(line), JSON.stringify(recentLandings())]) {
      expect(said).not.toMatch(/media\.example\.com|first|https?:/);
    }
  });

  it.each([
    ["in 'measure'", 'measure' as const],
    ['with no switch set, as it ships', null],
  ])('changes nothing %s: every jump goes where it was asked, once', async (_name, mode) => {
    landingMode(mode);
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    land(video, 1796);
    expect(video.currentTime).toBe(1796.25);
    session.seek(2400);
    expect(video.currentTime).toBe(2400);
    land(video, 2396);
    expect(video.currentTime).toBe(2396.25);
    expect(recentLandings().map((landing) => landing.aimed)).toEqual([1800, 2400]);
    expect(recentLandings().map((landing) => landing.mode)).toEqual(['measure', 'measure']);
    expect(lastEngine().seeks).toBe(2);
  });

  it("jumps once more after a miss in 'again', only once, and not as the viewer's jump", async () => {
    landingMode('again');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    land(video, 1796);
    // Further by the miss, at once.
    expect(video.currentTime).toBe(1803.75);
    expect(lastEngine().seeks).toBe(1);
    expect(session.get()).toMatchObject({ status: 'playing', position: 1796.25 });
    expect(recentLandings()).toHaveLength(0);
    // The second jump's end reads its aim back: the bar shows the place asked for, not the aim.
    video.fire('timeupdate');
    expect(session.get().position).toBe(1800);
    expect(session.trustedPosition()).toBe(1800);

    // Short again, and left there: a second jump is never corrected.
    land(video, 1801);
    expect(video.currentTime).toBe(1801.25);
    vi.advanceTimersByTime(LANDING_SETTLE_MS);
    expect(video.currentTime).toBe(1801.25);
    expect(lastEngine().seeks).toBe(1);
    expect(recentLandings()).toEqual([
      expect.objectContaining({
        mode: 'again',
        wanted: 1800,
        landed: 1796.25,
        corrected: true,
        secondAimed: 1803.75,
        secondLanded: 1801.25,
        secondMiss: 1.25,
      }),
    ]);
    // The bar and the next skip go from where the picture is.
    expect(session.get().position).toBe(1801.25);
    expect(session.trustedPosition()).toBe(1801.25);
  });

  it("sends later jumps further by the stream's usual miss in 'learn', as the bar shows the place asked for", async () => {
    landingMode('learn');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    expect(video.currentTime).toBe(1800);
    land(video, 1796);

    session.seek(2400);
    expect(video.currentTime).toBe(2403.75);
    expect(session.get().position).toBe(2400);
    expect(session.trustedPosition()).toBe(2400);
    // It lands well, and no second jump follows.
    land(video, 2400);
    expect(video.currentTime).toBe(2400.25);
    expect(recentLandings()[1]).toMatchObject({
      mode: 'learn',
      wanted: 2400,
      aimed: 2403.75,
      miss: 0.25,
      corrected: false,
    });

    // Back as well: short is short whichever way.
    session.seek(2300);
    expect(video.currentTime).toBe(2303.625);
    expect(lastEngine().seeks).toBe(3);
    // Start over goes to the start: nothing lies before it to fall short of.
    session.seek(0);
    expect(video.currentTime).toBe(0);
  });

  it("keeps the viewer's place where they asked while the element reads back the aim in 'learn'", async () => {
    landingMode('learn');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    land(video, 1796);
    session.pause();
    kept.progress.mockClear();

    // Paused, the element is sent past the target, and the jump's end reads that aim back.
    session.seek(2400);
    expect(video.currentTime).toBe(2403.75);
    video.fire('timeupdate');
    video.fire('seeked');
    expect(session.trustedPosition()).toBe(2400);
    expect(session.get().position).toBe(2400);
    vi.advanceTimersByTime(LANDING_SETTLE_MS);
    expect(recentLandings()[1]).toMatchObject({ paused: true, aimed: 2403.75, sure: false });
    expect(session.trustedPosition()).toBe(2400);
    expect(session.get().position).toBe(2400);
    session.saveProgress();
    expect(kept.progress).toHaveBeenCalled();
    for (const [update] of kept.progress.mock.calls) expect(update.position).toBe(2400);

    // Playing, the aim read back is still the place asked for, and a landing off it is where the picture is.
    session.resume();
    session.seek(3000);
    expect(video.currentTime).toBe(3003.75);
    video.fire('timeupdate');
    expect(session.get().position).toBe(3000);
    land(video, 2999);
    expect(session.get().position).toBe(2999.25);
    expect(session.trustedPosition()).toBe(2999.25);
    session.saveProgress();
    expect(kept.progress).toHaveBeenLastCalledWith(expect.objectContaining({ position: 2999.25 }));
  });

  it('starts each new stream with nothing learnt', async () => {
    landingMode('learn');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    land(video, 1796);
    session.seek(2400);
    expect(video.currentTime).toBe(2403.75);

    await start(session, video, second, 600);
    session.seek(1800);
    expect(video.currentTime).toBe(1800);
  });

  it('checks only the latest jump when the viewer jumps again before the last one landed', async () => {
    landingMode('again');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.seek(1800);
    session.seek(2400);
    land(video, 2396);
    expect(video.currentTime).toBe(2403.75);
    land(video, 2400);
    expect(recentLandings()).toEqual([
      expect.objectContaining({ wanted: 2400, corrected: true, secondLanded: 2400.25 }),
    ]);
  });

  it('reads a paused jump once the TV has had a moment, with no clock moving on to say', async () => {
    landingMode('measure');
    const { video, session } = setup();
    await start(session, video, first, 600);
    session.pause();
    session.seek(1800);
    video.currentTime = 1797;
    video.fire('seeked');
    vi.advanceTimersByTime(LANDING_SETTLE_MS - 1);
    expect(recentLandings()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(recentLandings()).toEqual([
      expect.objectContaining({ paused: true, landed: 1797, miss: -3, sure: true }),
    ]);
  });

  it("leaves a jump before the first picture to the engine's own start", async () => {
    landingMode('again');
    const { video, session } = setup();
    session.play(first, 2400, { chosen: true, paused: true });
    await settle();
    session.seek(1800);
    land(video, 1796);
    vi.advanceTimersByTime(LANDING_SETTLE_MS);
    expect(video.currentTime).toBe(1796.25);
    expect(recentLandings()).toHaveLength(0);
  });

  it('never aims past live on a broadcast, and keeps every aim to what it keeps', async () => {
    landingMode('learn');
    const { video, session } = setup();
    video.duration = NaN;
    session.play(first, 0);
    await settle();
    lastEngine().live = true;
    lastEngine().window = { start: 7000, live: 7200, slack: 6 };
    video.currentTime = 7200;
    video.duration = Infinity;
    video.fire('durationchange');
    void video.play();
    video.fire('playing');
    video.fire('timeupdate');
    session.seek(7100);
    land(video, 7096);

    session.seek(7198);
    expect(video.currentTime).toBe(7200);
    // A segment in from the oldest kept, and no allowance: nothing lies before it to fall short of.
    session.seek(6000);
    expect(video.currentTime).toBe(7006);
    expect(session.get().behind).toBe(194);
    session.destroy();
  });
});

describe('play stage marks', () => {
  it("marks each stream's load and metadata, and the first picture once", async () => {
    const { video, session } = setup();
    session.play(first, 0);
    await settle();
    video.fire('loadedmetadata');
    void video.play();
    video.fire('playing');
    video.fire('pause');
    void video.play();
    video.fire('playing');
    expect(marks.playMark.mock.calls.map(([, stage, label]) => [stage, label])).toEqual([
      ['load', 'hls.js'],
      ['metadata', undefined],
      ['first-frame', undefined],
    ]);
    // All of them the finder's, which names the video.
    expect(new Set(marks.playMark.mock.calls.map(([finder]) => finder)).size).toBe(1);
    session.destroy();
  });
});

describe('the media clock', () => {
  const at = (position: number, duration = 7200) => ({
    position,
    duration,
    liveWindow: null,
    behind: 0,
  });

  it('renders again only for a reading that changes what shows', () => {
    // A film: the times show whole seconds, and the bar moves under a pixel a second.
    expect(clockShows(at(10.05), at(10.3))).toBe(false);
    expect(clockShows(at(10.8), at(11.05))).toBe(true);
    expect(clockShows(at(11.05), at(10.9))).toBe(true);
    expect(clockShows(at(10.05), at(10.3, 7300))).toBe(true);
    // A short clip: a thousandth of its bar is less than a second.
    expect(clockShows(at(10.05, 30), at(10.3, 30))).toBe(true);
    expect(clockShows(at(10.05, 30), at(10.06, 30))).toBe(false);
  });

  it("counts a broadcast's window and how far behind live it is", () => {
    const window = { start: 7000, live: 7200, slack: 6 };
    const live = (position: number, behind: number, kept = window) => ({
      position,
      duration: 0,
      liveWindow: kept,
      behind,
    });
    expect(clockShows(live(7100.05, 99.9), live(7100.1, 99.9))).toBe(false);
    expect(clockShows(live(7100.05, 99.9), live(7100.3, 99.7))).toBe(true);
    expect(clockShows(live(7100.05, 99.9), live(7100.1, 99.9, { ...window }))).toBe(false);
    expect(clockShows(live(7100.05, 99.9), live(7100.1, 99.9, { ...window, live: 7206 }))).toBe(
      true,
    );
    expect(clockShows(live(7100.05, 0), { ...live(7100.1, 0), liveWindow: null })).toBe(true);
  });

  it('tells the player about whole seconds of playback, not every reading', async () => {
    const { video, session } = setup();
    await start(session, video, first);
    const heard = vi.fn();
    session.subscribe(heard);
    for (const time of [1, 1.25, 1.5, 1.75, 2, 2.25]) {
      video.currentTime = time;
      video.fire('timeupdate');
    }
    expect(heard).toHaveBeenCalledTimes(2);
    expect(session.get().position).toBe(2);
    // A pause tells it at once, and the next reading brings the clock up to date.
    video.pause();
    video.currentTime = 2.4;
    video.fire('timeupdate');
    expect(session.get()).toMatchObject({ status: 'paused', position: 2.4 });
    session.destroy();
  });
});

describe('a stream that says nothing of itself', () => {
  const METADATA_MS = TUNING_DEFAULTS.metadataTimeoutMs;

  it('gives way to the next after eight seconds of silence by default', async () => {
    const { session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    vi.advanceTimersByTime(METADATA_MS - 1);
    expect(session.get().entry).toBe(first);
    vi.advanceTimersByTime(1);
    expect(markFailed).toHaveBeenCalledWith(first);
    expect(session.get()).toMatchObject({ entry: second, status: 'loading', failedOver: true });
    session.destroy();
  });

  it('starts the short wait when the engine asks for the stream', async () => {
    const { session, markFailed } = setup();
    session.play(first, 0);
    vi.advanceTimersByTime(METADATA_MS);
    expect(markFailed).not.toHaveBeenCalled();
    await settle();
    vi.advanceTimersByTime(METADATA_MS - 1);
    expect(session.get().entry).toBe(first);
    vi.advanceTimersByTime(1);
    expect(session.get().entry).toBe(second);
    session.destroy();
  });

  it('gives a fallback engine the same chance to open the selected stream', async () => {
    fake.fallback = 'native';
    const { session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    vi.advanceTimersByTime(METADATA_MS - 100);
    lastEngine().listener.fatal(new PlaybackError('network', 'First engine refused the stream'));
    await settle();
    expect(lastEngine().name).toBe('native');
    vi.advanceTimersByTime(METADATA_MS - 1);
    expect(markFailed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(session.get().entry).toBe(second);
    session.destroy();
  });

  it('waits the start time as before with the switch off', async () => {
    tuned.metadataTimeoutMs = 0;
    const { session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    vi.advanceTimersByTime(START_TIMEOUT_MS - 1);
    expect(markFailed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(session.get().entry).toBe(second);
    session.destroy();
  });

  it('keeps a stream that told its length, by the event or on the element', async () => {
    for (const told of ['event', 'element']) {
      const { video, session, markFailed } = setup();
      session.play(first, 0);
      await settle();
      video.readyState = 1;
      if (told === 'event') video.fire('loadedmetadata');
      vi.advanceTimersByTime(METADATA_MS);
      expect(markFailed).not.toHaveBeenCalled();
      expect(session.get().entry).toBe(first);
      // The first picture still has the start time.
      vi.advanceTimersByTime(START_TIMEOUT_MS - METADATA_MS);
      expect(markFailed).toHaveBeenCalledWith(first);
      session.destroy();
    }
  });

  it('never gives up early on a stream the viewer picked', async () => {
    for (const picked of [{ chosen: true }, { handPicked: true }]) {
      const { session, markFailed } = setup();
      session.play(first, 0, picked);
      await settle();
      vi.advanceTimersByTime(METADATA_MS);
      expect(markFailed).not.toHaveBeenCalled();
      session.destroy();
    }
    const { session, markFailed } = setup({ autoFailover: false });
    session.play(first, 0);
    await settle();
    vi.advanceTimersByTime(METADATA_MS);
    expect(markFailed).not.toHaveBeenCalled();
    session.destroy();
  });

  it('leaves the last stream the start time, with nowhere else to go', async () => {
    const { session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    vi.advanceTimersByTime(METADATA_MS);
    expect(session.get().entry).toBe(second);
    await settle();
    vi.advanceTimersByTime(METADATA_MS);
    expect(markFailed).toHaveBeenCalledTimes(1);
    expect(session.get().status).toBe('loading');
    vi.advanceTimersByTime(START_TIMEOUT_MS - METADATA_MS);
    expect(session.get().status).toBe('failed');
    session.destroy();
  });

  it('does not run out while the viewer has it paused before its first picture', async () => {
    const { video, session, markFailed } = setup();
    session.play(first, 0);
    await settle();
    session.pause();
    vi.advanceTimersByTime(START_TIMEOUT_MS * 2);
    expect(markFailed).not.toHaveBeenCalled();
    session.resume();
    expect(video.paused).toBe(false);
    vi.advanceTimersByTime(METADATA_MS);
    expect(markFailed).toHaveBeenCalledWith(first);
    session.destroy();
  });
});
