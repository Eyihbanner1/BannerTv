import {
  CINEMETA_URL,
  createAddonClient,
  createAddonCollection,
  createIntroDbClient,
  createLimiter,
  createQueryCache,
  createSearchService,
  createTmdbClient,
  DEFAULT_ADDONS,
  HttpError,
  memoryKeyValueStore,
  type FetchJson,
  type Query,
} from '@bannertv/core';
import { describe, it, expect, vi } from 'vitest';
import { API_SERVICE } from './api-service';
import { browseObserver, dependencies, measuredQueries, observeSearch } from './dependencies';
import { fetchJson } from '../platform/http';
import { traktSend } from './api';
import { createTrials } from './trials';
import { createProgressStore } from '@bannertv/core';

vi.mock('./storage', async () => {
  const { memoryKeyValueStore } = await import('@bannertv/core');
  return { storage: { kv: memoryKeyValueStore() } };
});

async function setup(read: FetchJson, observer = browseObserver) {
  const queries = createQueryCache();
  const collection = createAddonCollection({
    storage: memoryKeyValueStore(),
    fetchJson: read,
    defaults: DEFAULT_ADDONS,
  });
  await collection.load();
  const client = createAddonClient({
    queries,
    collection,
    fetchJson: read,
    observer,
    limiter: createLimiter(6),
  });
  const addon = collection.get().addons.find((a) => a.transportUrl === CINEMETA_URL)!;
  return { client, addon, queries, collection };
}
function load<T>(q: Query<T>, refresh = false) {
  return new Promise<void>((resolve) => {
    const off = q.subscribe(() => {
      if (
        q.get().status === 'error' ||
        (q.get().status === 'success' && (!q.get().stale || q.get().error))
      ) {
        off();
        resolve();
      }
    });
    if (refresh) q.retry();
    else q.load();
  });
}
const publicSample = import.meta.env.BANNERTV_PUBLIC_SAMPLE === '1';
describe.skipIf(publicSample)('service boundaries', () => {
  it('detects duplicate raw episodes and type conflicts without changing parsed results', async () => {
    const kv = memoryKeyValueStore();
    const trial = createTrials();
    await trial.start(kv, createProgressStore({ storage: kv }), () => false);
    trial.toggle('identity');
    const read = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce({
        meta: {
          id: 'tt1',
          type: 'series',
          name: 'Series',
          videos: [
            { id: 'tt1:1:1', title: 'First' },
            { id: ' tt1:1:1 ', title: 'Other edit' },
            { id: 'tt1:1:2', title: 'Second' },
          ],
        },
      })
      .mockResolvedValueOnce({ meta: { id: 'tt2', type: 'movie', name: 'Wrong kind' } });
    const { client } = await setup(read, {
      ...browseObserver,
      title: (id, type) => (result) => {
        if ('item' in result && result.item) trial.title(id, result.item, type, result.videoIds);
      },
    });
    const first = client.meta('series', 'tt1');
    await load(first);
    expect(first.get().data?.videos.map((v) => v.title)).toEqual(['First', 'Second']);
    expect(trial.get().counts.identity).toMatchObject({ match: 1, different: 2 });
    const other = client.meta('series', 'tt2');
    await load(other);
    expect(other.get().data?.type).toBe('movie');
    expect(trial.get().counts.identity).toMatchObject({ match: 1, different: 3 });
  });
  it('counts a shared catalogue fetch once and keeps synthetic artwork out of the comparison', async () => {
    const read = vi
      .fn<FetchJson>()
      .mockResolvedValue({ metas: [{ id: 'tt001', name: 'Film', type: 'movie' }] });
    const seen = vi.fn();
    const { client, addon } = await setup(read, { ...browseObserver, catalog: () => seen });
    const q = client.catalog(addon, 'movie', 'top');
    const done = load(q);
    client.catalog(addon, 'movie', 'top').load();
    await done;
    expect(read).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0]![0].items[0].logo).toBeUndefined();
    expect(seen.mock.calls[0]![0].items[0].background).toBeUndefined();
    expect(q.get().data?.[0]?.logo).toContain('metahub');
    expect(q.get().data?.[0]?.background).toContain('metahub');
  });
  it('keeps the original results and errors if measuring a lookup fails', async () => {
    const failed = new HttpError('network', 'offline');
    const read = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce({ metas: [] })
      .mockRejectedValueOnce(failed);
    const { client, addon } = await setup(read, {
      ...browseObserver,
      catalog: () => {
        throw new Error('unavailable');
      },
      subtitles: () => () => {
        throw new Error('unavailable');
      },
    });
    const q = client.catalog(addon, 'movie', 'top');
    await load(q);
    expect(q.get().data).toEqual([]);
    const subtitles = client.subtitles('movie', 'tt42')[0]!.query;
    await load(subtitles);
    expect(subtitles.get().error).toBe(failed);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('counts one fetch on a cache hit, records an outage even if stale data survives, and ignores stream traffic', async () => {
    const read = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce({ metas: [{ id: 'tt001', name: 'Film', type: 'movie' }] })
      .mockRejectedValueOnce(new HttpError('timeout', 'unavailable'))
      .mockResolvedValueOnce({
        id: 'org.example',
        name: 'Example',
        version: '1.0.0',
        types: ['movie'],
        resources: ['stream'],
      })
      .mockResolvedValueOnce({ streams: [] });
    const { client, addon, collection } = await setup(read);
    const q = client.catalog(addon, 'movie', 'top');
    await load(q);
    q.load();
    expect(read).toHaveBeenCalledTimes(1);
    await load(q, true);
    expect(q.get()).toMatchObject({ status: 'success', stale: true });
    await collection.install('https://example.org/manifest.json');
    const streams = client.streams('movie', 'tt001');
    await load(streams[0]!.query);
    expect(read).toHaveBeenLastCalledWith(
      'https://example.org/stream/movie/tt001.json',
      expect.anything(),
    );
    const { rows } = await dependencies.snapshot();
    expect(rows.find((r) => r.service === 'catalog')).toMatchObject({
      attempts: 2,
      answered: 1,
      timeout: 1,
    });
    expect(rows.filter((r) => r.attempts)).toHaveLength(1);
  });
  it('separates empty files, quota and refusal and records the relayed status without replaying a write', async () => {
    observeSearch()(0);
    observeSearch()('limit');
    observeSearch()('refused');
    const post = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 429 })));
    vi.stubGlobal('fetch', post);
    try {
      expect(
        (await traktSend({ method: 'POST', path: '/sync/history', token: 'secret' })).status,
      ).toBe(429);
      expect(post).toHaveBeenCalledTimes(1);
      const { rows } = await dependencies.snapshot();
      expect(rows.find((r) => r.service === 'trakt')).toMatchObject({ attempts: 1, limited: 1 });
      expect(rows.find((r) => r.service === 'subdl')).toMatchObject({
        attempts: 3,
        empty: 1,
        limited: 1,
        denied: 1,
      });
      expect(JSON.stringify(rows)).not.toContain('secret');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('counts an IntroDB fallback once and ignores IDs that require no lookup', async () => {
    const read = vi
      .fn<FetchJson>()
      .mockRejectedValueOnce(new HttpError('network', 'offline'))
      .mockResolvedValueOnce({ no_intro: true });
    const client = createIntroDbClient({
      fetchJson: read,
      queries: measuredQueries(createQueryCache(), 'intro'),
      proxyUrl: 'https://example.org',
    });
    client.marks('movie', 'tt1').load();
    await load(client.marks('series', 'tt1:1:1'));
    expect(read).toHaveBeenCalledTimes(2);
    expect((await dependencies.snapshot()).rows.find((r) => r.service === 'intro')).toMatchObject({
      attempts: 1,
      answered: 1,
    });
  });
});

// Explicit local smoke run only. Never sends user data, touches a stream endpoint,
// signs in, downloads subtitles, or writes a sample into a TV's baseline.
it.runIf(publicSample)(
  'public provider sample',
  async () => {
    const { client, addon, queries } = await setup(fetchJson);
    const tmdb = createTmdbClient({
      baseUrl: API_SERVICE + '/tmdb',
      fetchJson,
      queries: measuredQueries(queries, 'tmdb'),
    });
    const search = createSearchService({
      baseUrl: API_SERVICE + '/search',
      fetchJson,
      queries: measuredQueries(queries, 'search'),
    });
    const intro = createIntroDbClient({
      proxyUrl: API_SERVICE + '/introdb',
      fetchJson,
      queries: measuredQueries(queries, 'intro'),
    });
    const id = 'tt0903747',
      video = id + ':2:1';
    const requests: Query<unknown>[] = [
      client.catalog(addon, 'movie', 'top'),
      client.meta('series', id),
      tmdb.details('series', id),
      search.multi('Breaking Bad'),
      intro.marks('series', video),
      ...client.subtitles('series', video).map((a) => a.query),
    ];
    await Promise.all(requests.map((q) => load(q)));
    const { rows } = await dependencies.snapshot();
    const used = rows.filter((r) => r.attempts);
    console.info('Public read-only sample', JSON.stringify(used));
    expect(used).toHaveLength(6);
    expect(used.every((r) => r.answered === 1)).toBe(true);
  },
  45000,
);
