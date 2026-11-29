import type { MetaDetail } from './types';

/** A title for a TV to resolve using its own addons. No source URLs or account data travel. */
export interface WatchHandoff {
  type: 'movie' | 'series';
  metaId: string;
  videoId: string;
  startAt: number;
}

// Catalog IDs belong to the provider. The TV encodes them as individual path segments.
function isCatalogId(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 300 || value.trim() !== value)
    return false;
  // A link embedded in or used as an ID could contain a stream token or an addon configuration.
  if (/[/\\]{2}|(?:^|[^a-z])(?:https?|file|ftp|magnet|javascript|data|blob|stremio):/i.test(value))
    return false;
  for (const char of value) {
    const point = char.codePointAt(0)!;
    if (point < 32 || (point >= 127 && point < 160) || (point >= 0xd800 && point <= 0xdfff))
      return false;
  }
  return true;
}

export function readWatchHandoff(value: unknown): WatchHandoff | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { type, metaId, videoId, startAt } = value as Partial<WatchHandoff>;
  if (type !== 'movie' && type !== 'series') return undefined;
  if (!isCatalogId(metaId) || !isCatalogId(videoId)) return undefined;
  if (
    typeof startAt !== 'number' ||
    !Number.isSafeInteger(startAt) ||
    startAt < 0 ||
    startAt > 604800
  )
    return undefined;
  return { type, metaId, videoId, startAt };
}

/** Confirm an episode exists and has aired, or that this is the title's own default video. */
export function handoffMatches(handoff: WatchHandoff, meta: MetaDetail, now: number): boolean {
  if (handoff.metaId !== meta.id || handoff.type !== meta.type) return false;
  if (meta.type === 'series' && meta.videos.length > 0) {
    return meta.videos.some(
      (video) =>
        video.id === handoff.videoId && !(video.released && Date.parse(video.released) > now),
    );
  }
  return handoff.videoId === (meta.behaviorHints.defaultVideoId ?? meta.id);
}
