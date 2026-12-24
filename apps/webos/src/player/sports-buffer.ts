import type { LiveWindow } from '@bannertv/core';
import type { LiveRates } from './engines/types';
import { rewindWindow } from './live';

export interface SportsHealth {
  buffer: number | null;
  bitrate: number | null;
  bandwidth: number | null;
  condition: 'healthy' | 'low' | 'waiting' | 'unknown';
}

// The engine's live point already includes a safety margin. Aim for 25 s
// from the last seekable frame, adding at most 20 s. Never jump forward.
export function sportsStart(window: LiveWindow | null, position: number, edge?: number) {
  if (!window || !Number.isFinite(position)) return undefined;
  const target =
    edge !== undefined && Number.isFinite(edge)
      ? Math.max(window.live - 20, edge - 25)
      : window.live - 20;
  if (target < rewindWindow(window).start || position < target + 3) return undefined;
  return target;
}

export function secondsAhead(video: HTMLVideoElement): number | null {
  const ranges = video.buffered;
  if (!ranges?.length) return null;
  const at = video.currentTime;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= at && ranges.end(i) >= at) return ranges.end(i) - at;
  }
  return 0;
}

const rate = (value: number | undefined) =>
  value !== undefined && value > 0 && Number.isFinite(value) ? value : null;

// Sample once a second. Never infer a throughput from a playlist's duration.
// The native player sometimes exposes decoded byte counters but no track bitrate.
export function createSportsBuffer(savedCeiling?: number) {
  let cap: number | undefined;
  let initial = savedCeiling;
  let healthy = 0;
  let falling = 0;
  let previous: number | null = null;
  let cooldown = 0;
  let stalled = 0;
  let baseline: { bytes: number; at: number } | undefined;
  let decoded: number | undefined;
  let played = 0;
  let lastPosition: number | undefined;
  function reset() {
    healthy = 0;
    falling = 0;
    previous = null;
    baseline = undefined;
    lastPosition = undefined;
    stalled = 0;
  }
  return {
    reset,
    sample(
      video: HTMLVideoElement,
      rates: LiveRates | undefined,
      waiting: boolean,
      eligible: boolean,
    ) {
      const at = video.currentTime;
      const ahead = secondsAhead(video);
      const v = video as HTMLVideoElement & {
        webkitVideoDecodedByteCount?: number;
        webkitAudioDecodedByteCount?: number;
      };
      const bytes = (v.webkitVideoDecodedByteCount ?? 0) + (v.webkitAudioDecodedByteCount ?? 0);
      const step = lastPosition === undefined ? 0 : at - lastPosition;
      if (!eligible || step < 0 || step > 3) reset();
      else if (waiting) {
        const count = stalled + 1;
        reset();
        stalled = count;
      } else {
        stalled = 0;
        lastPosition = at;
        played += step;
        if (bytes > 0) {
          if (!baseline || baseline.bytes > bytes) baseline = { bytes, at };
          if (at - baseline.at >= 5) {
            decoded = ((bytes - baseline.bytes) * 8) / (at - baseline.at);
            baseline = { bytes, at };
          }
        }
      }
      const bitrate = rate(rates?.current) ?? rate(decoded);
      const bandwidth = rate(rates?.estimate);
      const health: SportsHealth = {
        buffer: ahead === null ? null : Math.floor(ahead),
        bitrate: bitrate && Math.round(bitrate / 100000) / 10,
        bandwidth: bandwidth && Math.round(bandwidth / 100000) / 10,
        condition: waiting ? 'waiting' : ahead === null ? 'unknown' : ahead < 4 ? 'low' : 'healthy',
      };
      const levels = Array.from(new Set(rates?.levels.filter((n) => rate(n) !== null) ?? [])).sort(
        (a, b) => a - b,
      );
      let change = false;
      let risk = false;
      if (initial && levels.length > 1 && eligible) {
        const target = levels.filter((x) => x <= initial!).pop() ?? levels[0]!;
        if (target < levels[levels.length - 1]!) {
          cap = target;
          change = true;
        }
        initial = undefined;
      }
      // A sudden network drop may skip every low-buffer reading. Give the
      // current feed a smaller next segment before considering a backup.
      function lowerRate() {
        if (levels.length < 2 || bitrate === null) return false;
        const lower = levels.filter((b) => b < Math.min(cap ?? Infinity, bitrate)).pop();
        if (lower === undefined) return false;
        cap = lower;
        change = true;
        return true;
      }
      if (stalled === 2 && cooldown === 0 && lowerRate()) cooldown = 15;
      // Ignore a single low sample, pauses, jumps, startup and the normal
      // sawtooth of short live playlists. Only react while playback advances.
      if (eligible && !waiting && step > 0 && step <= 3 && ahead !== null) {
        cooldown = Math.max(0, cooldown - step);
        falling = previous !== null && ahead < previous - 0.45 ? falling + 1 : 0;
        healthy = ahead >= 6 ? healthy + step : 0;
        if (played >= 12 && cooldown === 0 && falling >= 3 && ahead < 3) {
          healthy = 0;
          if (!lowerRate() && levels.length < 2 && ahead < 1.8) risk = true;
          if (change || risk) cooldown = 15;
        } else if (cap !== undefined && healthy >= 60) {
          const next = levels.find((b) => b > cap!);
          if (!next || !bandwidth || next <= bandwidth * 0.7) {
            cap = next === levels[levels.length - 1] ? undefined : next;
            change = true;
            healthy = 0;
          }
        }
        previous = ahead;
      }
      return { health, bitrate, change, cap, risk };
    },
  };
}
