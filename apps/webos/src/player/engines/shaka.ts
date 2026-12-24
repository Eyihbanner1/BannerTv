import { type Cue, type CueLine, type CueSpan, hearingName, isForcedName } from '@bannertv/core';
import type shakaNs from 'shaka-player/dist/shaka-player.dash';
import { channelName, codecFamily, formatName } from '../audio';
import { resetVideo } from './native';
import {
  type Engine,
  type EngineFactory,
  type EngineListener,
  type EngineTrack,
  PlaybackError,
  type PlaybackErrorKind,
} from './types';
import { loadVendorScript } from './vendor';

declare global {
  interface Window {
    shaka?: typeof shakaNs;
  }
}

type ShakaPlayer = shakaNs.Player;
type ShakaCue = shakaNs.text.Cue;
type ShakaError = { severity: number; category: number; code: number };

const CRITICAL = 2;
const NETWORK = 1;
const MEDIA = 3;
/** Codes for content the TV's decoders cannot take (Shaka's own list: 4012, 4032, 4036). */
const FORMAT_CODES = [4012, 4032, 4036];
/** LOAD_INTERRUPTED and OBJECT_DESTROYED: BannerTV stopped it, nothing went wrong. */
const IGNORED_CODES = [7000, 7003];
/** How far behind live still counts as live on a broadcast: about a segment. */
const SHAKA_LIVE_SLACK_S = 6;

let polyfilled = false;

type ShakaAudio = shakaNs.extern.AudioTrack;

/**
 * Shaka leaves an audio track's id empty, and its list changes with the
 * picture quality, so a track is known by what it is.
 */
export function shakaAudioId(track: ShakaAudio): string {
  return [
    track.language,
    track.label ?? '',
    track.roles.join('+'),
    track.channelsCount ?? '',
    // By family, as Shaka groups them: HE-AAC and AAC-LC are one track, under the codec playing.
    codecFamily(track.codecs ?? ''),
    track.spatialAudio ? 'spatial' : '',
  ].join('|');
}

/**
 * A subtitle track as the player lists it: forced lines only by Shaka's flag or its name, and for
 * the hard of hearing by its name ("English SDH").
 */
export function shakaTextTrack(track: shakaNs.extern.TextTrack): EngineTrack {
  const label = track.label ?? '';
  const listed: EngineTrack = {
    id: String(track.id),
    lang: track.language,
    label,
    active: track.active,
  };
  if (track.forced || isForcedName(label)) listed.forced = true;
  if (hearingName(label)) listed.hearing = true;
  return listed;
}

/** An audio track as the player lists it, with its channels, format and role. */
export function shakaAudioTrack(track: ShakaAudio): EngineTrack {
  const listed: EngineTrack = {
    id: shakaAudioId(track),
    lang: track.language,
    label: track.label ?? '',
    active: track.active,
  };
  const channels = channelName(track.channelsCount);
  const format = formatName(track.codecs, track.spatialAudio);
  if (channels) listed.channels = channels;
  if (format) listed.format = format;
  if (track.roles.indexOf('commentary') >= 0) listed.commentary = true;
  return listed;
}

function loadShaka(): Promise<typeof shakaNs> {
  return loadVendorScript('shaka').then(
    () => {
      const shaka = window.shaka;
      if (!shaka) throw new PlaybackError('other', 'The DASH player could not be loaded');
      if (!polyfilled) {
        shaka.polyfill.installAll();
        polyfilled = true;
      }
      if (!shaka.Player.isBrowserSupported()) {
        throw new PlaybackError('format', 'This TV cannot run the DASH player');
      }
      return shaka;
    },
    () => {
      throw new PlaybackError('other', 'The DASH player could not be loaded');
    },
  );
}

/** Flattens Shaka's nested cues into lines of styled spans. */
function toCue(cue: ShakaCue): Cue | undefined {
  const lines: CueLine[] = [[]];
  const walk = (node: ShakaCue, style: Omit<CueSpan, 'text'>) => {
    const own: Omit<CueSpan, 'text'> = {
      italic: style.italic || node.fontStyle === 'italic' || undefined,
      bold: style.bold || Number(node.fontWeight) >= 700 || undefined,
      underline:
        style.underline ||
        (Array.isArray(node.textDecoration) &&
          (node.textDecoration as string[]).indexOf('underline') !== -1) ||
        undefined,
    };
    if (node.lineBreak) {
      lines.push([]);
      return;
    }
    if (node.payload) {
      node.payload.split('\n').forEach((part, i) => {
        if (i > 0) lines.push([]);
        if (part) lines[lines.length - 1]!.push({ text: part, ...own });
      });
    }
    node.nestedCues.forEach((child) => walk(child, own));
  };
  walk(cue, {});
  const kept = lines.filter((line) => line.some((span) => span.text.trim() !== ''));
  if (kept.length === 0 || !(cue.endTime > cue.startTime)) return undefined;
  return { start: cue.startTime, end: cue.endTime, lines: kept };
}

/** Hands Shaka's subtitle cues to BannerTV's own layer instead of drawing them. */
class CueHandoff implements shakaNs.extern.TextDisplayer {
  private visible = true;

  constructor(private readonly deliver: (cues: Cue[]) => void) {}

  append(cues: ShakaCue[]) {
    const converted = cues.map(toCue).filter((cue): cue is Cue => !!cue);
    if (converted.length > 0) this.deliver(converted);
  }

  configure() {}

  remove() {
    return true;
  }

  isTextVisible() {
    return this.visible;
  }

  setTextVisibility(on: boolean) {
    this.visible = on;
  }

  setTextLanguage() {}

  destroy() {
    return Promise.resolve();
  }
}

function describe(error: ShakaError): PlaybackError {
  let kind: PlaybackErrorKind = 'other';
  if (FORMAT_CODES.indexOf(error.code) !== -1) kind = 'format';
  else if (error.category === NETWORK) kind = 'network';
  else if (error.category === MEDIA) kind = 'decode';
  return new PlaybackError(kind, 'The DASH stream failed', `shaka ${error.code}`);
}

function report(listener: EngineListener, error: unknown) {
  const shakaError = error as Partial<ShakaError> | null;
  if (!shakaError || typeof shakaError.code !== 'number') {
    listener.fatal(new PlaybackError('other', String(error)));
    return;
  }
  if (IGNORED_CODES.indexOf(shakaError.code) !== -1) return;
  if (shakaError.severity !== CRITICAL) return;
  listener.fatal(describe(shakaError as ShakaError));
}

/**
 * Shaka Player 5 over Media Source Extensions, for DASH. Shaka 4 differs in
 * text track selection and preferences, so it is not a drop-in swap.
 */
export const createShakaEngine: EngineFactory = (video, listener, _sourceMime, sportsStability) => {
  let player: ShakaPlayer | null = null;
  // Set by destroy(), so a load still waiting for Shaka never starts a player afterwards.
  let stopped = false;

  async function teardown() {
    const instance = player;
    player = null;
    if (instance) await instance.destroy().catch(() => undefined);
    resetVideo(video);
  }

  const engine: Engine = {
    name: 'shaka',

    async load(url, startAt) {
      const shaka = await loadShaka();
      if (stopped) return;
      await teardown();
      if (stopped) return;
      const instance = new shaka.Player();
      player = instance;
      await instance.attach(video);
      if (player !== instance) return;
      const activeText = () => instance.getTextTracks().find((track) => track.active);
      instance.configure({
        // Shaka's forward buffer is already small; keep less behind, for TVs
        // with 1.5 GB shared by everything.
        streaming: sportsStability ? { bufferBehind: 10, bufferingGoal: 25 } : { bufferBehind: 10 },
        // Reconsider the next segment sooner on a changing connection. A comfortable
        // margin before going higher avoids bouncing between pictures. Keep buffered video.
        abr: {
          switchInterval: 4,
          bandwidthDowngradeTarget: 0.85,
          bandwidthUpgradeTarget: 0.7,
          clearBufferSwitch: false,
        },
        textDisplayFactory: () =>
          new CueHandoff((cues) => {
            const track = activeText();
            if (track) listener.cues(String(track.id), cues);
          }),
      });
      instance.addEventListener('error', (event) =>
        report(listener, (event as unknown as { detail: unknown }).detail),
      );
      const tracksChanged = () => listener.tracks();
      ['trackschanged', 'variantchanged', 'textchanged', 'audiotrackschanged'].forEach((type) =>
        instance.addEventListener(type, tracksChanged),
      );
      try {
        // This engine is DASH-only. An opaque URL cannot identify the manifest and
        // some addons reject HEAD or return a generic HTTP Content-Type.
        await instance.load(url, startAt > 0 ? startAt : undefined, 'application/dash+xml');
      } catch (error) {
        if (player === instance) report(listener, error);
        return;
      }
      if (player !== instance) return;
      video.play().catch(() => undefined);
    },

    // A dynamic manifest is a broadcast, endless or of a set length; Shaka can
    // give either a length where the TV takes no endless one.
    isLive: () => player?.isDynamic() === true,
    liveRates() {
      if (!player) return undefined;
      const tracks = player.getVariantTracks();
      const active = tracks.find((t) => t.active);
      return {
        current: active?.bandwidth,
        estimate: player.getStats().estimatedBandwidth,
        levels: tracks.filter((t) => t.language === active?.language).map((t) => t.bandwidth),
      };
    },
    limitRate(bits) {
      player?.configure({ abr: { restrictions: { maxBandwidth: bits ?? Infinity } } });
    },

    // Shaka's seek range ends where it plays live, its delay already taken off.
    liveWindow() {
      if (!player?.isDynamic()) return null;
      const { start, end } = player.seekRange();
      if (!isFinite(start) || !isFinite(end) || end <= start) return null;
      return { start, live: end, slack: SHAKA_LIVE_SLACK_S };
    },

    audioTracks() {
      if (!player) return [];
      const seen: Record<string, true> = {};
      const tracks: EngineTrack[] = [];
      for (const track of player.getAudioTracks()) {
        const listed = shakaAudioTrack(track);
        if (seen[listed.id]) continue;
        seen[listed.id] = true;
        tracks.push(listed);
      }
      return tracks;
    },

    selectAudio(id) {
      const track = player?.getAudioTracks().find((t) => shakaAudioId(t) === id);
      if (player && track) player.selectAudioTrack(track);
    },

    textTracks() {
      if (!player) return [];
      return player.getTextTracks().map(shakaTextTrack);
    },

    selectText(id) {
      if (!player) return;
      const track = id === null ? null : player.getTextTracks().find((t) => String(t.id) === id);
      player.selectTextTrack(track ?? null);
    },

    async destroy() {
      stopped = true;
      await teardown();
    },
  };
  return engine;
};
