import {
  isUnmarked,
  titleKey,
  traitsForStorage,
  type ProgressEntry,
  type Query,
  type TitleTraits,
  type TmdbDetails,
} from '@bannertv/core';
import type { MetaDetail, MetaPreview } from '@bannertv/protocol';

export type Target = Pick<MetaPreview, 'type' | 'id'>;
export interface CachedTitle {
  traits: TitleTraits;
  at: number;
  // A record that used TMDB is never restored while the profile has it off.
  tmdb: boolean;
}

/** One lookup per film/series. Recent watches and saved titles go before the long tail.
 * A hidden episode must not make the worker ask other addons for a sports replay. */
export function personalTitles(history: readonly ProgressEntry[], library: readonly Target[]) {
  const watched = new Map<string, Target>();
  const excluded = new Set<string>();
  for (const entry of history) {
    if (isUnmarked(entry)) continue;
    const item = { type: entry.type, id: entry.metaId };
    const key = titleKey(item);
    if (entry.continueRow === false) excluded.add(key);
    if (!watched.has(key) && (entry.watched || entry.position > 0)) watched.set(key, item);
  }
  const result = new Map<string, Target>();
  function add(item: Target) {
    const key = titleKey(item);
    if (
      (item.type === 'series' || item.type === 'movie') &&
      item.id &&
      !excluded.has(key) &&
      !result.has(key)
    )
      result.set(key, item);
  }
  const recent = Array.from(watched.values());
  recent.slice(0, 6).forEach(add);
  library.forEach(add);
  recent.slice(6).forEach(add);
  return result;
}

export function missingCredits(traits: TitleTraits) {
  return !traits.cast?.length || !traits.directors?.length;
}

/** Fill gaps only. Nothing about playback, artwork or provider URLs goes into this cache. */
export function titleTraits(meta: MetaDetail | undefined, extra?: TmdbDetails | null): TitleTraits {
  return traitsForStorage({
    ...meta,
    cast: meta?.cast?.length ? meta.cast : extra?.cast.map((person) => person.name),
    directors: meta?.directors?.length ? meta.directors : extra?.directors,
  });
}

/** Read the existing Details query, sharing in-flight work and waiting for revalidation. */
export function answer<T>(query: Query<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    function done() {
      const state = query.get();
      if (state.status === 'idle' || state.status === 'loading' || (state.stale && !state.error))
        return;
      off();
      resolve(state.data);
    }
    const off = query.subscribe(done);
    query.load();
    done();
  });
}
