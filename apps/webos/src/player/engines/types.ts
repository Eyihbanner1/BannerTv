import type { Cue, LineTiming, LiveWindow } from '@bannertv/core';
import type { FileTextReport } from '../file-subtitles';

/** An audio or subtitle track the stream itself carries. */
export interface EngineTrack {
  id: string;
  /** As the stream names it: ISO 639 code, a name, or '' when unknown. */
  lang: string;
  label: string;
  active: boolean;
  /** Audio only, when the engine knows: '2.0', '5.1', '7.1'. */
  channels?: string;
  /** Audio only, when the engine knows, as boxes print it: 'AAC', 'DD+', 'Atmos'. */
  format?: string;
  /**
   * The stream marks it as commentary (an audio track's kind or DASH role, a
   * file's own subtitle track's flag), or a subtitle track's name says so.
   */
  commentary?: boolean;
  /**
   * Subtitles only: it holds forced lines only (signs, foreign-language
   * scenes), as the stream marks it or its name says.
   */
  forced?: boolean;
  /**
   * Subtitles only: drawn as pictures (PGS, VobSub, DVB), which only the
   * player can show; false for lines of text. Undefined where the engine
   * cannot tell.
   */
  picture?: boolean;
  /** Subtitles only: for the hard of hearing, as the stream marks it or its name says ("SDH"). */
  hearing?: boolean;
  /**
   * Subtitles only: every line's timing is known already, from the file's
   * index (`EngineListener.timings`), and is whole: nothing more of it is to come.
   */
  timed?: boolean;
}

/**
 * format: the TV cannot play this container or codec. network: the link
 * failed or expired. decode: the file is broken or the decoder gave up.
 * clip: it plays, but is a short clip far shorter than the video.
 */
export type PlaybackErrorKind = 'format' | 'network' | 'decode' | 'clip' | 'other';

export class PlaybackError extends Error {
  readonly kind: PlaybackErrorKind;
  /** The engine's own code (an hls.js detail, a Shaka error code), for Diagnostics. Never a link. */
  readonly detail?: string;

  constructor(kind: PlaybackErrorKind, message: string, detail?: string) {
    super(message);
    this.name = 'PlaybackError';
    this.kind = kind;
    this.detail = detail;
  }
}

export interface EngineListener {
  /** The audio or subtitle track list, or the active track, changed. */
  tracks(): void;
  /**
   * Cues of the stream's own subtitle track `trackId`, as they arrive. replace: `cues` is all
   * the track has now, not more of it (Android's, whose last line stays open until the next).
   */
  cues(trackId: string, cues: Cue[], replace?: boolean): void;
  /** A failure the engine could not recover from. The player fails over or explains. */
  fatal(error: PlaybackError): void;
  /**
   * Every line's timing of these tracks, by track id, at once, before their
   * text is read: nothing handed over later adds to them.
   */
  timings?(byTrack: Record<string, LineTiming[]>): void;
}

/**
 * One way of getting a stream into the video element: the TV's own player,
 * hls.js or Shaka, or on Android the device's player under the page. The
 * player keeps one video element and swaps engines.
 */
export interface LiveRates {
  current: number | undefined;
  estimate: number;
  levels: number[];
}

export interface Engine {
  /** Effective track rates and a temporary ceiling, in bits per second. */
  liveRates?(): LiveRates | undefined;
  limitRate?(bits: number | undefined): void;
  readonly name: 'native' | 'hls.js' | 'shaka' | 'android';
  /** Starts loading at `startAt` seconds (0 for the beginning). Rejects when it cannot start at all. */
  load(url: string, startAt: number): Promise<void>;
  /** A live broadcast, which has no end: nothing to resume, and another stream starts at the live edge. */
  isLive(): boolean;
  /**
   * What a broadcast still keeps and where this engine plays it live, on
   * the video's clock. Null when it is not live or the engine can't tell.
   */
  liveWindow(): LiveWindow | null;
  audioTracks(): EngineTrack[];
  selectAudio(id: string): void;
  /**
   * Subtitles carried by the stream (HLS or DASH renditions, a file's own
   * tracks). Cues arrive through the listener.
   */
  textTracks(): EngineTrack[];
  selectText(id: string | null): void;
  /** The viewer moved the clock: any correction the engine makes to its start must leave it. */
  seeked?(): void;
  /** Subtitle tracks may still be listed soon (the file's own, being read): the automatic choice waits. */
  textComing?(): boolean;
  /**
   * The video file's own text tracks whose every line's timing its index
   * gives (`timed`), but whose lines this TV can't show: their text
   * compressed in a way it can't undo, or the index not saying where each
   * line is. Never listed with textTracks: references to line files up
   * against, and nothing else.
   */
  timedTracks?(): EngineTrack[];
  /** How reading the video file's own subtitles went, for Diagnostics; null where it is not tried. */
  fileText?(): FileTextReport | null;
  /**
   * Stops loading, detaches from the video element and frees the decoder.
   * Shaka finishes later, so the player waits before attaching another engine.
   */
  destroy(): void | Promise<void>;
}

export type EngineFactory = (
  video: HTMLVideoElement,
  listener: EngineListener,
  sourceMime?: string,
  sportsStability?: boolean,
) => Engine;
