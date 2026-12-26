import {
  type BingeHint,
  createBandwidthMemory,
  createPlayedVideos,
  createPlayScorecard,
  createProgressStore,
  createReleaseMemory,
  createReleaseTimingMemory,
  createSourceMemory,
  createSpeedMemory,
  createSubtitlePickMemory,
  releaseHint,
} from '@bannertv/core';
import { profileKv, storage } from './storage';
import { storeNow } from './sync-clock';

/** Where each video was left, for Resume and Continue Watching on Home. Per profile. */
export const progress = createProgressStore({ storage: profileKv, now: storeNow });

/** Which addons' streams have played on this TV, for auto-play's ranking. Shared by profiles. */
export const sourceMemory = createSourceMemory({ storage: storage.kv });

/** The name, artwork and episode of each video that played, for Continue Watching on Home. Per profile. */
export const playedVideos = createPlayedVideos({ storage: profileKv, now: storeNow });

/** How much data this TV's connection keeps up with, so auto-play avoids streams that buffer. */
export const bandwidth = createBandwidthMemory({ storage: storage.kv });

/**
 * The release last played for each title (its addon, binge group and release
 * group; never a link), tried first when the title starts again. Per profile,
 * kept on this TV only.
 */
export const releaseMemory = createReleaseMemory({ storage: profileKv });

/**
 * The release to try first when a title starts with no stream or release
 * given (Details, Continue Watching, resume): the one last played for it.
 */
export function rememberedRelease(metaId: string): BingeHint | undefined {
  return releaseHint(releaseMemory.get(metaId));
}

/**
 * The subtitle version picked by hand for each release of a title (who the
 * file is, never its link), tried first when that release plays again. Per
 * profile, kept on this screen only.
 */
export const subtitlePicks = createSubtitlePickMemory({ storage: profileKv });

/**
 * The subtitle timing the viewer set for each release of a title (the file's source and
 * language with it; never a link), offered on the next episode of that release. Per profile,
 * kept on this screen only.
 */
export const releaseTimings = createReleaseTimingMemory({ storage: profileKv });

/** Which playback speeds Settings > Lab measured this TV keeping, for each kind of stream. Shared by profiles. */
export const speedMemory = createSpeedMemory({ storage: storage.kv });

/**
 * How each play on this screen went (time to the picture, waits for data, what
 * auto-play had to do, the viewer's early changes), for Diagnostics' scorecard.
 * Numbers only, never a link or a title. Shared by profiles, kept on this screen only.
 */
export const scorecard = createPlayScorecard({ storage: storage.kv });
// Only the current app session can identify the first-frame engine.
// Never infer it for an older play, or store stream or profile details.
let firstFrame: { at: number; name: string } | undefined;
export function rememberFirstFrame(at: number, name: string) {
  firstFrame = { at, name };
}
export function firstFrameEngine(at: number) {
  return firstFrame?.at === at ? firstFrame.name : undefined;
}

export function startPlaybackData(): void {
  void progress.load();
  void sourceMemory.load();
  void bandwidth.load();
  void speedMemory.load();
  void playedVideos.load();
  void releaseMemory.load();
  void subtitlePicks.load();
  void releaseTimings.load();
  void scorecard.load();
}
