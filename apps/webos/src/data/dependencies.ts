import type { createAddonClient, EpisodeMarks, QueryCache, SubdlFailure } from '@bannertv/core';
import { createHealthReport, errorOutcome, type Outcome } from './health-report';
import { storage } from './storage';
import { trials } from './trials';

export const dependencies = createHealthReport(storage.kv);
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void dependencies.flush();
  });
  window.addEventListener('pagehide', () => void dependencies.flush());
}

export const browseObserver: NonNullable<Parameters<typeof createAddonClient>[0]['observer']> = {
  catalog() {
    const finish = dependencies.begin('catalog');
    return (result) => {
      if ('error' in result) return finish(errorOutcome(result.error));
      finish(result.items.length ? 'ok' : 'empty');
      trials.catalog(result.items);
    };
  },
  title(id, type) {
    const finish = dependencies.begin('title');
    return (result) => {
      if ('error' in result) return finish(errorOutcome(result.error));
      finish(
        !result.item
          ? 'empty'
          : result.item.id === id && result.item.type === type
            ? 'ok'
            : 'failed',
      );
      if (result.item) trials.title(id, result.item, type, result.videoIds);
    };
  },
  subtitles() {
    const finish = dependencies.begin('open');
    return (result) =>
      finish('error' in result ? errorOutcome(result.error) : result.count ? 'ok' : 'empty');
  },
};

export function observeSearch() {
  const finish = dependencies.begin('subdl');
  return (result: number | SubdlFailure) => {
    if (typeof result === 'number') finish(result ? 'ok' : 'empty');
    else if (result === 'refused') finish('denied');
    else if (result === 'limit' || result === 'busy') finish('limited');
    else finish(result === 'timeout' ? 'timeout' : 'failed');
  };
}

type Lookup = 'intro' | 'tmdb' | 'search';
function classify(service: Lookup, value: unknown): Outcome {
  if (!value || typeof value !== 'object') return 'empty';
  if (service === 'intro') {
    const answer = value as EpisodeMarks;
    if (!Array.isArray(answer.segments)) return 'failed';
    return answer.segments.length || answer.credits || answer.noIntro ? 'ok' : 'empty';
  }
  if (service === 'search') {
    const answer = value as { titles: unknown[]; people?: unknown[] };
    if (!Array.isArray(answer.titles)) return 'failed';
    return answer.titles.length || answer.people?.length ? 'ok' : 'empty';
  }
  return Object.keys(value).length ? 'ok' : 'empty';
}

// Time one complete lookup, including any provider fallback, inside the cache.
// Leave shared keys, concurrent de-duplication, TTLs and stale-on-error intact.
export function measuredQueries(cache: QueryCache, service: Lookup): QueryCache {
  return {
    query(key, options) {
      return cache.query(key, {
        ...options,
        async fetch() {
          const finish = dependencies.begin(service);
          const result = await options.fetch().catch((error: unknown) => {
            finish(errorOutcome(error));
            throw error;
          });
          finish(classify(service, result.value));
          return result;
        },
      });
    },
  };
}
