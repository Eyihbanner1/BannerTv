import { describe, it, expect, vi } from 'vitest';
import { catalogue, listing, releaseQuery, streamDates } from './releases';
import type { Get } from './search';
const now = Date.parse('2026-12-28T02:00:00Z');
const parse = (query: string) =>
  releaseQuery(new URL('https://example.com/releases?country=GB&type=movie&' + query), now);
const movie = {
  id: 42,
  title: 'The Trip',
  poster_path: '/j1.jpg',
  release_date: '2027-01-02',
  vote_average: 8.23,
  genres: [{ name: 'Mystery', id: 9648 }],
  external_ids: { imdb_id: 'tt3456789' },
  'watch/providers': {
    results: {
      US: { flatrate: [{ provider_id: 337 }] },
      GB: { flatrate: [{ provider_id: 8 }], rent: [{ provider_id: 9 }] },
    },
  },
  videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'A1234567890' }] },
};

describe('release calendar', () => {
  it('does not pass through arbitrary input or allow unbounded date queries', () => {
    for (const value of [
      'mode=unknown',
      'country=US',
      'apiKey=xyz',
      'date=2024-01-01',
      'services=amazon',
      'genre=constructor',
      'services=__proto__',
      'services=max,max',
      'page=21',
      'year=0000',
      'min=-1',
      'mode=returning',
    ])
      expect(parse(value)).toBeUndefined();
  });
  it('uses local civil days and joins selected services with OR, excluding rental-only titles', () => {
    const q = parse('mode=soon&period=next&services=netflix,prime&genre=mystery')!;
    expect(q).toMatchObject({ from: '2027-01-04', to: '2027-01-10' });
    const params = new URLSearchParams(listing(q).query);
    expect(params.get('with_watch_providers')).toBe('8|1796|9|119');
    expect(params.get('watch_region')).toBe('GB');
    expect(params.get('with_watch_monetization_types')).toBe('flatrate|ads');
    expect(params.get('with_genres')).toBe('9648');
    expect(parse('mode=soon&period=month')?.to).toBe('2026-12-31');
    expect(parse('mode=soon&period=week&date=2026-12-27')?.from).toBe('2026-12-21');
  });
  it('applies rating, year, sorting and genre together', () => {
    const q = parse('mode=popular&sort=rating&min=7.5&year=2025-2026&genre=crime')!;
    const p = new URLSearchParams(listing(q).query);
    expect(p.get('primary_release_date.gte')).toBe('2025-01-01');
    expect(p.get('primary_release_date.lte')).toBe('2026-12-28');
    expect(p.get('vote_average.gte')).toBe('7.5');
    expect(p.get('sort_by')).toBe('vote_average.desc');
    expect(p.get('with_genres')).toBe('80');
  });
  it('keeps real IMDb identities and regional streaming options, skips adult and duplicate entries', async () => {
    const get: Get = vi.fn(async ({ path }) => ({
      status: 200,
      data:
        path === 'discover/movie'
          ? {
              results: [{ id: 42 }, { id: 42 }, { id: 43 }, { id: 44, adult: true }, { id: 45 }],
              total_pages: 4,
            }
          : path === 'movie/42'
            ? movie
            : path === 'movie/45'
              ? { ...movie, adult: true }
              : { title: 'Missing id' },
    }));
    const data = await catalogue(parse('mode=soon')!, get);
    expect(data?.items).toHaveLength(1);
    expect(data?.items[0]).toMatchObject({
      id: 'tt3456789',
      platforms: ['netflix'],
      released: '2027-01-02',
      rating: 8.2,
      genres: ['Mystery'],
      trailers: ['A1234567890'],
    });
    expect(data?.more).toBe(true);
    expect(get).not.toHaveBeenCalledWith(expect.objectContaining({ path: 'movie/44' }));
  });
  it.each(['movie', 'series'] as const)(
    'uses the regional direct plans for %s listings and badges',
    async (type) => {
      const q = { ...parse('services=netflix,paramount')!, type, country: 'US' };
      const kind = type === 'movie' ? 'movie' : 'tv';
      const plan = type === 'movie' ? 9001 : 9002;
      const get: Get = async ({ path, query }) => {
        if (path === 'watch/providers/' + kind) {
          expect(new URLSearchParams(query).get('watch_region')).toBe('US');
          return {
            status: 200,
            data: {
              results: [
                { provider_name: 'Paramount+ Essential', provider_id: plan },
                { provider_name: 'Paramount Plus Premium', provider_id: 9003 },
                { provider_name: 'Paramount Plus Amazon Channel', provider_id: 9004 },
                { provider_name: 'Paramount+ Apple TV Channel', provider_id: 9005 },
                { provider_name: 'Paramount Network', provider_id: 9006 },
                { provider_name: 'Paramount+', provider_id: '9007' },
              ],
            },
          };
        }
        if (path === 'discover/' + kind) {
          const p = new URLSearchParams(query);
          expect(p.get('watch_region')).toBe('US');
          expect(p.get('with_watch_providers')).toBe('8|1796|531|' + plan + '|9003');
          return { status: 200, data: { results: [{ id: 42 }, { id: 43 }] } };
        }
        return {
          status: 200,
          data: {
            ...movie,
            external_ids: { imdb_id: path.endsWith('42') ? 'tt101' : 'tt102' },
            'watch/providers': {
              results: {
                GB: { flatrate: [{ provider_id: 8 }] },
                US: {
                  ads: [{ provider_id: path.endsWith('42') ? plan : 9004 }],
                  rent: [{ provider_id: 9003 }],
                },
              },
            },
          },
        };
      };
      const result = await catalogue(q, get);
      expect(result?.items.map((x) => x.platforms)).toEqual([['paramount']]);
    },
  );
  it('retains the direct defaults and other services after a directory failure', async () => {
    const q = parse('services=netflix,paramount&genre=crime&page=2')!;
    const ids = new URLSearchParams(listing(q).query);
    expect(ids.get('with_watch_providers')).toBe('8|1796|531');
    for (const failure of [
      undefined,
      { status: 503, data: {} },
      { status: 200, data: { results: null } },
      new Error('timeout'),
    ]) {
      const result = await catalogue(q, async (call) => {
        if (call.path === 'watch/providers/movie') {
          if (failure instanceof Error) throw failure;
          return failure;
        }
        if (call.path === 'discover/movie') {
          expect(call).toEqual(listing(q));
          return { status: 200, data: { results: [{ id: 42 }] } };
        }
        return { status: 200, data: movie };
      });
      expect(result?.partial).toBe(true);
      expect(result?.items[0]?.platforms).toEqual(['netflix']);
    }
  });
  it('excludes foreign offers and channel-only titles for a single service', async () => {
    const result = await catalogue(parse('services=paramount')!, async ({ path }) => {
      if (path === 'watch/providers/movie') return undefined;
      if (path === 'discover/movie') return { status: 200, data: { results: [{ id: 42 }] } };
      return {
        status: 200,
        data: {
          ...movie,
          'watch/providers': {
            results: {
              US: { flatrate: [{ provider_id: 531 }] },
              GB: {
                flatrate: [{ provider_id: 9999, provider_name: 'Paramount Plus Amazon Channel' }],
              },
            },
          },
        },
      };
    });
    expect(result?.items).toEqual([]);
  });
  it('uses the next episode for returning series and does not label the first air date as a return', async () => {
    const q = { ...parse('mode=soon')!, type: 'series' as const, mode: 'returning' };
    const get: Get = async ({ path }) => ({
      status: 200,
      data:
        path === 'discover/tv'
          ? { results: [{ id: 12 }, { id: 13 }] }
          : {
              ...movie,
              first_air_date: '2022-01-01',
              next_episode_to_air:
                path === 'tv/12'
                  ? { season_number: 3, episode_number: 1, air_date: '2027-01-04' }
                  : null,
            },
    });
    const data = await catalogue(q, get);
    expect(data?.items).toHaveLength(1);
    expect(data?.items[0]).toMatchObject({
      season: 3,
      episode: 1,
      released: '2027-01-04',
      releaseInfo: '2022',
    });
  });
  it('never invents a departure date from the premiere or disappearance of a title', async () => {
    const get = vi.fn<Get>();
    expect(await catalogue(parse('mode=leaving')!, get)).toMatchObject({
      unconfigured: true,
      items: [],
    });
    expect(get).not.toHaveBeenCalled();
  });
  it.each(['leaving', 'arrivals'])(
    'links configured %s by source, region and title id',
    async (mode) => {
      const q = parse('mode=' + mode + '&services=netflix')!;
      const e = {
        id: 123,
        title_type: 'movie',
        provider_id: 203,
        region: 'GB',
        release_date: '2027-01-03',
        leaving_date: '2027-01-05',
      };
      const events = [e, { ...e, provider_id: 999 }, { ...e, region: 'US' }];
      const date = mode === 'leaving' ? e.leaving_date : e.release_date;
      const schedule = await streamDates(q, async (path) =>
        path.startsWith('sources/')
          ? [{ id: 203, name: 'Netflix' }]
          : path.startsWith('title/')
            ? { tmdb_type: 'movie', tmdb_id: 42, title: 'The Trip' }
            : mode === 'leaving'
              ? { leaving_dates: events }
              : events,
      );
      expect(schedule?.events).toEqual([
        expect.objectContaining({ id: 42, platform: 'netflix', date }),
      ]);
      const answer = await catalogue(
        q,
        async () => ({ status: 200, data: movie }),
        async () => schedule,
      );
      expect(answer?.items[0]).toMatchObject({ released: date, eventPlatform: 'netflix' });
    },
  );
});
