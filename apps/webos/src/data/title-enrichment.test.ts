import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProgressEntry, TitleTraits } from '@bannertv/core';
import { personalTitles, type Target } from './title-backfill';
import { startTitleEnrichment } from './title-enrichment';

const tv = vi.hoisted(() => ({
  id: 'viewer',
  kids: false,
  adult: false,
  tmdb: true,
  screen: 'home',
  hidden: false,
  history: [] as ProgressEntry[],
  saved: [] as Target[],
  metadata: new Map<string, TitleTraits>(),
  disk: undefined as unknown,
  calls: [] as string[],
  credits: [] as string[],
  miss: new Set<string>(),
  move: () => {},
  change: () => {},
  delayed: false,
  reply: () => {},
}));
const sources = vi.hoisted(() => ({ subscribe: () => () => {}, load: () => Promise.resolve() }));
vi.mock('./profiles', () => ({
  profilePrefix: Promise.resolve(''),
  activeProfile: () => ({ id: tv.id }),
  isKidsProfile: () => tv.kids,
  profileSwitcher: { get: () => false },
}));
vi.mock('./library', () => ({
  library: {
    ...sources,
    items: () => tv.saved,
    subscribe: (fn: () => void) => {
      tv.change = fn;
    },
  },
}));
vi.mock('./playback', () => ({ progress: { ...sources, recent: () => tv.history } }));
vi.mock('./storage', () => ({
  profileKv: {
    get: async () => tv.disk,
    set: async (_key: string, snapshot: unknown) => {
      tv.disk = snapshot;
    },
  },
}));
vi.mock('./recommendation-signals', () => ({
  validTraits: (v: unknown) => !!v,
  titleMetadata: {
    set: (map: Map<string, TitleTraits>) => {
      tv.metadata = map;
    },
  },
}));
vi.mock('./api', () => ({ serviceStatus: { ...sources, get: () => ({ tmdb: true }) } }));
vi.mock('./preferences', () => ({ preferences: { ...sources, get: () => ({ tmdb: tv.tmdb }) } }));
vi.mock('./sync-reload', () => ({
  appWhereabouts: {
    screen: () => tv.screen,
    hidden: () => tv.hidden,
    subscribe: (fn: () => void) => {
      tv.move = fn;
    },
  },
}));
vi.mock('./addons', () => ({
  addonCollection: {
    ...sources,
    get: () => ({
      ready: true,
      addons: [
        {
          manifest: {
            types: ['movie', 'series'],
            resources: [{ name: 'meta' }],
            behaviorHints: { adult: tv.adult },
          },
        },
      ],
    }),
  },
  addonClient: {
    meta: (type: string, id: string) => {
      tv.calls.push(id);
      let waiting = tv.delayed;
      return {
        get: () =>
          waiting
            ? { status: 'loading' }
            : tv.miss.has(id)
              ? { status: 'error' }
              : {
                  status: 'success',
                  data: {
                    type,
                    id,
                    name: id,
                    genres: ['Drama'],
                    cast: ['Original'],
                    directors: [],
                  },
                },
        load: () => {},
        subscribe: (fn: () => void) => {
          tv.reply = () => {
            waiting = false;
            fn();
          };
          return () => {};
        },
      };
    },
  },
}));
vi.mock('./tmdb', () => ({
  tmdbClient: {
    details: (_type: string, id: string) => {
      tv.credits.push(id);
      return {
        get: () => ({
          status: 'success',
          data: { cast: [{ name: 'Fallback' }], directors: ['Director'] },
        }),
        subscribe: () => () => {},
        load: () => {},
      };
    },
  },
}));
function watched(i: number): ProgressEntry {
  return {
    metaId: 'tt' + i,
    videoId: 'tt' + i,
    type: 'movie',
    watched: true,
    position: 900,
    duration: 900,
    updatedAt: 1,
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  tv.id = 'viewer';
  tv.kids = tv.adult = tv.hidden = tv.delayed = false;
  tv.tmdb = true;
  tv.screen = 'home';
  tv.calls = [];
  tv.credits = [];
  tv.history = [watched(1)];
  tv.saved = [];
  tv.metadata = new Map();
  tv.disk = undefined;
  tv.miss.clear();
});
afterEach(() => {
  vi.useRealTimers();
});
it('works through the whole history and saved list on Home, including overlaps and repeat episodes', async () => {
  tv.history = Array.from({ length: 148 }, (_, i) => watched(i));
  tv.history.push(
    { ...watched(150), type: 'series', videoId: 'ep1' },
    { ...watched(150), type: 'series', videoId: 'ep2' },
  );
  tv.saved = Array.from({ length: 25 }, (_, i) => ({ id: 'tt' + (140 + i), type: 'movie' }));
  await startTitleEnrichment();
  await vi.advanceTimersByTimeAsync(160000);
  expect(tv.calls).toHaveLength(166);
  expect(tv.credits).toHaveLength(166);
  expect(tv.metadata.size).toBe(166);
  expect(tv.metadata.get('movie:tt164')).toMatchObject({
    cast: ['Original'],
    directors: ['Director'],
  });
  expect(tv.metadata.has('series:tt150')).toBe(true);
  expect(tv.calls.indexOf('tt164')).toBeLessThan(tv.calls.indexOf('tt100'));
});
it('restores completed titles, adds a new save and prunes a removal without another lookup', async () => {
  tv.saved = [{ type: 'movie', id: 'tt2' }];
  await startTitleEnrichment();
  await vi.advanceTimersByTimeAsync(3000);
  expect(tv.disk).toHaveLength(2);
  const nextLaunch = Date.now() + 1000;
  vi.clearAllTimers();
  vi.setSystemTime(nextLaunch);
  tv.metadata.clear();
  await startTitleEnrichment();
  expect(tv.metadata.size).toBe(2);
  tv.saved = [{ type: 'movie', id: 'tt3' }];
  tv.change();
  await vi.advanceTimersByTimeAsync(5000);
  expect(tv.calls).toEqual(['tt1', 'tt2', 'tt3']);
  expect([...tv.metadata.keys()]).toEqual(['movie:tt1', 'movie:tt3']);
});
it('waits off screen and in the player, then continues and retries a failed title', async () => {
  tv.history.push(watched(2));
  tv.miss.add('tt1');
  tv.hidden = true;
  await startTitleEnrichment();
  await vi.advanceTimersByTimeAsync(1000);
  tv.hidden = false;
  tv.screen = 'player';
  tv.move();
  await vi.advanceTimersByTimeAsync(1000);
  expect(tv.calls).toEqual([]);
  tv.screen = 'discover';
  tv.move();
  await vi.advanceTimersByTimeAsync(3000);
  expect(tv.calls).toEqual(['tt1', 'tt2']);
  tv.miss.clear();
  await vi.advanceTimersByTimeAsync(180000);
  expect(tv.calls).toEqual(['tt1', 'tt2', 'tt1']);
});
it('does not make the second request or write after a profile change', async () => {
  tv.delayed = true;
  await startTitleEnrichment();
  await vi.advanceTimersByTimeAsync(1000);
  tv.id = 'guest';
  tv.reply();
  await vi.advanceTimersByTimeAsync(5000);
  expect(tv.calls).toEqual(['tt1']);
  expect(tv.credits).toEqual([]);
  expect(tv.disk).toBeUndefined();
  expect(tv.metadata.size).toBe(0);
});
it('skips kids profiles, adult providers and disabled TMDB', async () => {
  tv.kids = true;
  await startTitleEnrichment();
  await vi.advanceTimersByTimeAsync(2000);
  tv.kids = false;
  tv.adult = true;
  await startTitleEnrichment();
  await vi.advanceTimersByTimeAsync(2000);
  expect(tv.calls).toEqual([]);
  tv.adult = false;
  tv.tmdb = false;
  tv.change();
  await vi.advanceTimersByTimeAsync(2000);
  expect(tv.calls).toEqual(['tt1']);
  expect(tv.credits).toEqual([]);
});
it('skips sports, hidden and unmarked entries, keeping brief watches eligible for metadata', () => {
  const targets = personalTitles(
    [
      { ...watched(1), continueRow: false },
      watched(1),
      { ...watched(2), type: 'sport' },
      { ...watched(3), watched: false, position: 0, unmarkedAt: 1 },
      { ...watched(4), watched: false, position: 12 },
    ],
    [],
  );
  expect([...targets.keys()]).toEqual(['movie:tt4']);
});
