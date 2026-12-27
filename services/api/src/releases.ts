import type { Get } from './search';

// Only these combinations can reach the catalogue. The client never supplies
// a provider URL, free-text query, date range or API credential.
export const services = {
  netflix: [8, 1796],
  prime: [9, 119],
  max: [1899, 384],
  disney: [337],
  apple: [350],
  paramount: [531],
} as const;
type Platform = keyof typeof services;
type ProviderIds = Record<Platform, readonly number[]>;

// Direct plans have separate IDs in some catalogues. Exclude integrations
// sold through a third party such as an Amazon or Apple TV channel.
const paramountPlan =
  /^paramount(?:\+| plus)(?: (?:premium|essential|standard|basic|with ads|with showtime))?$/i;
async function providersFor(q: ReleaseQuery, get: Get): Promise<ProviderIds | undefined> {
  if (!q.selected.includes('paramount') || q.mode === 'network') return services;
  const directory = await get({
    path: q.type === 'movie' ? 'watch/providers/movie' : 'watch/providers/tv',
    query: 'language=en-US&watch_region=' + q.country,
  }).catch(() => undefined);
  if (directory?.status !== 200 || !Array.isArray(object(directory.data).results)) return;
  const ids = new Set<number>(services.paramount);
  for (const p of rows(object(directory.data).results)) {
    const id = p.provider_id;
    if (
      typeof id === 'number' &&
      Number.isSafeInteger(id) &&
      id > 0 &&
      paramountPlan.test(str(p.provider_name))
    )
      ids.add(id);
    if (ids.size >= 8) break;
  }
  return { ...services, paramount: [...ids] };
}
const networks: Record<Platform, number> = {
  netflix: 213,
  prime: 1024,
  max: 49,
  disney: 2739,
  apple: 2552,
  paramount: 4330,
};
const genres: Record<string, [number, number]> = {
  action: [28, 10759],
  comedy: [35, 35],
  crime: [80, 80],
  documentary: [99, 99],
  drama: [18, 18],
  family: [10751, 10751],
  mystery: [9648, 9648],
  fantasy: [14, 10765],
  animation: [16, 16],
};
const modes = ['popular', 'new', 'soon', 'returning', 'network', 'leaving', 'arrivals', 'trending'];
const periods = ['today', 'week', 'next', 'month', '30', 'year'];
export const countries =
  'US GB CA AU NZ IE FR DE ES IT NL BE SE NO DK FI PL PT IN JP KR BR MX ZA NG GH KE AE PH SG MY ID TR AT CH AR CO CL TH HK TW'.split(
    ' ',
  );
const keys = [
  'mode',
  'type',
  'country',
  'date',
  'period',
  'services',
  'genre',
  'year',
  'min',
  'sort',
  'page',
];
const day = 86400000;
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
export function releaseQuery(url: URL, now: number) {
  const p = url.searchParams;
  let invalid = false;
  p.forEach((_, k) => {
    if (!keys.includes(k) || p.getAll(k).length !== 1) invalid = true;
  });
  const mode = p.get('mode') ?? 'popular',
    type = p.get('type'),
    country = p.get('country') ?? '',
    date = p.get('date') ?? iso(now),
    period = p.get('period') ?? '30',
    genre = p.get('genre') ?? '',
    year = p.get('year') ?? '',
    sort = p.get('sort') ?? 'popular',
    min = p.get('min') ?? '0',
    page = p.get('page') ?? '1';
  const selected = (p.get('services') || '').split(',').filter(Boolean).sort() as Platform[];
  if (
    invalid ||
    !countries.includes(country) ||
    !modes.includes(mode) ||
    !periods.includes(period) ||
    !['popular', 'newest', 'rating', 'soonest'].includes(sort) ||
    !['0', '6', '7', '7.5', '8'].includes(min) ||
    !/^([1-9]|1[0-9]|20)$/.test(page) ||
    (type !== 'movie' && type !== 'series') ||
    ![iso(now - day), iso(now), iso(now + day)].includes(date) ||
    (genre && !Object.hasOwn(genres, genre)) ||
    (year && !/^(19[5-9]\d|20[0-3]\d)(-20[0-3]\d)?$/.test(year)) ||
    selected.length > 6 ||
    new Set(selected).size !== selected.length ||
    selected.some((k) => !Object.hasOwn(services, k)) ||
    (mode === 'network' && !selected.length) ||
    ((mode === 'network' || mode === 'returning') && type !== 'series')
  )
    return;
  const start = Date.parse(date);
  const finish = new Date(start);
  const monday = start - ((finish.getUTCDay() + 6) % 7) * day;
  let from = date,
    to = iso(start + 29 * day);
  if (period === 'today') to = date;
  if (period === 'week') {
    from = iso(monday);
    to = iso(monday + 6 * day);
  }
  if (period === 'next') {
    from = iso(monday + 7 * day);
    to = iso(monday + 13 * day);
  }
  if (period === 'month') {
    from = date.slice(0, 8) + '01';
    to = iso(Date.UTC(finish.getUTCFullYear(), finish.getUTCMonth() + 1, 0));
  }
  if (period === 'year') to = date.slice(0, 4) + '-12-31';
  if (mode === 'new') {
    from = iso(start - 29 * day);
    to = date;
  }
  return {
    mode,
    type: type as 'movie' | 'series',
    country,
    date,
    period,
    genre,
    year,
    sort,
    min,
    page: Number(page),
    selected,
    from,
    to,
  };
}
export type ReleaseQuery = NonNullable<ReturnType<typeof releaseQuery>>;
export function listing(q: ReleaseQuery, ids: ProviderIds = services) {
  const movie = q.type === 'movie';
  const kind = movie ? 'movie' : 'tv';
  const params = new URLSearchParams({
    include_adult: 'false',
    language: 'en-GB',
    page: String(q.page),
  });
  if (
    q.mode === 'trending' &&
    q.selected.length === 0 &&
    !q.year &&
    !q.genre &&
    q.min === '0' &&
    q.sort === 'popular'
  )
    return { path: 'trending/' + kind + '/week', query: 'language=en-GB&page=' + q.page };
  const date = movie ? 'primary_release_date' : 'first_air_date';
  const future = q.mode === 'soon' || q.mode === 'returning';
  const field = q.mode === 'returning' ? 'air_date' : date;
  params.set(
    'sort_by',
    q.sort === 'rating'
      ? 'vote_average.desc'
      : q.sort === 'newest'
        ? date + '.desc'
        : q.sort === 'soonest'
          ? date + '.asc'
          : 'popularity.desc',
  );
  if (q.mode === 'returning') params.set('first_air_date.lte', iso(Date.parse(q.from) - day));
  if (future || q.mode === 'new') params.set(field + '.gte', q.from);
  params.set(field + '.lte', future ? q.to : q.date);
  if (q.year) {
    const [first, last] = q.year.split('-');
    const begin = first + '-01-01',
      end = (last || first) + '-12-31';
    params.set(date + '.gte', [params.get(date + '.gte') || '', begin].sort().pop()!);
    params.set(date + '.lte', [params.get(date + '.lte') || end, end].sort()[0]!);
  }
  if (q.genre) params.set('with_genres', String(genres[q.genre]![movie ? 0 : 1]));
  if (q.min !== '0') params.set('vote_average.gte', q.min);
  if (q.min !== '0' || q.sort === 'rating') params.set('vote_count.gte', '30');
  if (q.mode === 'network')
    params.set(
      'with_networks',
      q.selected.flatMap((k) => (k === 'max' ? [49, 3186] : [networks[k]])).join('|'),
    );
  else if (q.selected.length) {
    params.set('watch_region', q.country);
    params.set('with_watch_monetization_types', 'flatrate|ads');
    params.set('with_watch_providers', q.selected.flatMap((k) => [...ids[k]]).join('|'));
  }
  return { path: 'discover/' + kind, query: params.toString() };
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function rows(value: unknown) {
  return Array.isArray(value) ? value.map(object) : [];
}
function str(value: unknown, n = 120) {
  return typeof value === 'string' ? value.trim().slice(0, n) : '';
}
function image(path: unknown, width: string) {
  return typeof path === 'string' && /^\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(path)
    ? 'https://image.tmdb.org/t/p/' + width + path
    : undefined;
}
function dayOf(value: unknown) {
  const s = str(value, 10);
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) ? s : '';
}
export interface ScheduleRow {
  id: number;
  name: string;
  platform: Platform;
  date: string;
  season?: number;
}
export type Schedule = (
  q: ReleaseQuery,
) => Promise<{ events: ScheduleRow[]; more: boolean } | undefined>;

const platformKeys = Object.keys(services) as Platform[];
export function regionalServices(region: Record<string, unknown>, ids: ProviderIds = services) {
  const providers = [...rows(region.flatrate), ...rows(region.ads)];
  return platformKeys.filter((key) =>
    providers.some(
      (p) =>
        ids[key].some((id) => id === p.provider_id) ||
        (key === 'paramount' && paramountPlan.test(str(p.provider_name))),
    ),
  );
}
function card(
  data: Record<string, unknown>,
  q: ReleaseQuery,
  ids: ProviderIds,
  event?: ScheduleRow,
) {
  const movie = q.type === 'movie';
  const id = str(object(data.external_ids).imdb_id || data.imdb_id);
  const name = str(data.title || data.name);
  if (data.adult === true || !/^tt\d{1,10}$/.test(id) || !name) return;
  const first = dayOf(movie ? data.release_date : data.first_air_date);
  const next = object(data.next_episode_to_air);
  const released = event?.date ?? (q.mode === 'returning' ? dayOf(next.air_date) : first);
  if (
    ['new', 'soon', 'returning'].includes(q.mode) &&
    (!released || released < q.from || released > q.to)
  )
    return;
  if (
    q.mode === 'returning' &&
    (!Number.isInteger(next.season_number) || !Number.isInteger(next.episode_number))
  )
    return;
  const region = object(object(object(data['watch/providers']).results)[q.country]);
  const platforms = regionalServices(region, ids);
  // Prefer explicit regional evidence. If the provider field was omitted,
  // a single-service discovery request still identifies its own matches.
  if (
    q.selected.length &&
    !event &&
    q.mode !== 'network' &&
    !platforms.some((k) => q.selected.includes(k))
  ) {
    if ('watch/providers' in data) return;
    if (q.selected.length === 1) platforms.push(q.selected[0]!);
  }
  if (q.selected.length)
    platforms.sort((a, b) => Number(q.selected.includes(b)) - Number(q.selected.includes(a)));
  const rating =
    typeof data.vote_average === 'number' && data.vote_average > 0
      ? Math.round(data.vote_average * 10) / 10
      : undefined;
  const genres = rows(data.genres);
  if (
    event &&
    (Number(q.min) > (rating ?? 0) ||
      (q.genre && !genres.some((g) => g.id === genreId(q))) ||
      (q.year && !withinYear(first, q.year)))
  )
    return;
  const episode = q.mode === 'returning' ? next.episode_number : undefined;
  const season = event?.season ?? (q.mode === 'returning' ? next.season_number : undefined);
  return {
    id,
    type: q.type,
    name,
    posterShape: 'poster',
    description: str(data.overview, 560),
    releaseInfo: first.slice(0, 4),
    released,
    rating,
    platforms,
    poster: image(data.poster_path, 'w342'),
    background: image(data.backdrop_path, 'w1280'),
    season,
    episode,
    eventPlatform: event?.platform,
    cast: rows(object(data.credits).cast)
      .slice(0, 6)
      .map((p) => str(p.name))
      .filter(Boolean),
    trailers: rows(object(data.videos).results)
      .filter((t) => t.site === 'YouTube' && t.type === 'Trailer')
      .map((t) => str(t.key))
      .filter((v) => /^[\w-]{11}$/.test(v))
      .slice(0, 2),
    genres: genres
      .map((g) => str(g.name))
      .filter(Boolean)
      .slice(0, 6),
  };
}
function genreId(q: ReleaseQuery) {
  return genres[q.genre]?.[q.type === 'movie' ? 0 : 1];
}
function withinYear(date: string, year: string) {
  const [a, b] = year.split('-');
  const y = date.slice(0, 4);
  return y >= a! && y <= (b || a!);
}
export async function catalogue(q: ReleaseQuery, get: Get, schedule?: Schedule) {
  const timed = q.mode === 'leaving' || q.mode === 'arrivals';
  const regional = timed ? services : await providersFor(q, get);
  const ids = regional ?? services;
  let candidates: { id: number; event?: ScheduleRow }[] = [];
  let more: boolean,
    partial = false;
  if (timed) {
    if (!schedule) return { items: [], more: false, unconfigured: true };
    const dates = await schedule(q);
    if (!dates) return;
    candidates = dates.events.map((event) => ({ id: event.id, event }));
    more = dates.more;
  } else {
    const response = await get(listing(q, ids));
    if (response?.status !== 200 || !Array.isArray(object(response.data).results)) return;
    const data = object(response.data);
    candidates = rows(data.results)
      .filter((x) => x.adult !== true && Number.isSafeInteger(x.id) && Number(x.id) > 0)
      .slice(0, 20)
      .map((x) => ({ id: Number(x.id) }));
    more = q.page < 20 && Number(data.total_pages) > q.page;
  }
  const results: Array<ReturnType<typeof card>> = [];
  let cursor = 0;
  async function work() {
    while (cursor < candidates.length) {
      const i = cursor++,
        { id, event } = candidates[i]!;
      const ans = await get({
        path: (q.type === 'movie' ? 'movie/' : 'tv/') + id,
        query: 'language=en-GB&append_to_response=external_ids,watch%2Fproviders,credits,videos',
      });
      if (ans?.status !== 200) {
        if (ans?.status !== 404) partial = true;
        continue;
      }
      results[i] = card(object(ans.data), q, ids, event);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, work));
  const found = new Set<string>();
  const items = results.filter((x): x is NonNullable<typeof x> => {
    if (!x) return false;
    const k = [x.id, x.season, x.eventPlatform, x.released].join('-');
    if (found.has(k)) return false;
    found.add(k);
    return true;
  });
  if (partial && !items.length) return;
  if (q.mode === 'returning' || timed) items.sort((a, b) => a.released.localeCompare(b.released));
  // The default IDs may still return valid offers during a directory
  // outage. Even an empty fallback must stay retryable on the TV and edge.
  return { items, more, partial: partial || !regional };
}

export type ScheduleGet = (path: string) => Promise<unknown>;
const names: Record<Platform, RegExp> = {
  netflix: /^netflix$/i,
  prime: /^(amazon )?prime video$/i,
  max: /^(hbo )?max$/i,
  disney: /^disney\+$/i,
  apple: /^apple tv\+?$/i,
  paramount: /^paramount\+$/i,
};
// Resolve Watchmode IDs explicitly. Matching by name risks confusing remakes.
// Only a fixed 30-day window is requested, shared across all filters.
export async function streamDates(q: ReleaseQuery, read: ScheduleGet) {
  const leaving = q.mode === 'leaving';
  const until = iso(Date.parse(q.date) + 29 * day);
  const range = 'regions=' + q.country + '&start_date=' + q.date + '&end_date=' + until;
  const [sources, listing] = await Promise.all([
    read('sources/?regions=' + q.country),
    read(
      leaving
        ? 'title-leaving-dates/?' + range + '&limit=12&page=' + q.page
        : 'title-release-dates/?' + range,
    ),
  ]);
  const events = leaving ? object(listing).leaving_dates : listing;
  if (!Array.isArray(events) || !Array.isArray(sources)) return;
  const providers = new Map(
    rows(sources).map((s) => [s.id, platformKeys.find((k) => names[k].test(str(s.name)))]),
  );
  const matching = rows(events)
    .flatMap((e) => {
      const platform = providers.get(e.provider_id);
      const date = dayOf(leaving ? e.leaving_date : e.release_date);
      const series = ['tv_series', 'tv_miniseries'].includes(str(e.title_type));
      if (
        !platform ||
        !Number.isSafeInteger(e.id) ||
        e.region !== q.country ||
        date < q.date ||
        date > until ||
        (q.selected.length && !q.selected.includes(platform)) ||
        (q.type === 'series') !== series
      )
        return [];
      return [
        {
          id: Number(e.id),
          platform,
          date,
          season: typeof e.season === 'number' ? e.season : undefined,
        },
      ];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const start = leaving ? 0 : (q.page - 1) * 12;
  const out: ScheduleRow[] = [];
  for (const e of matching.slice(start, start + 12)) {
    const d = object(await read('title/' + e.id + '/details/'));
    if (
      Number.isSafeInteger(d.tmdb_id) &&
      Number(d.tmdb_id) > 0 &&
      d.tmdb_type === (q.type === 'movie' ? 'movie' : 'tv')
    )
      out.push({ ...e, id: Number(d.tmdb_id), name: str(d.title) });
  }
  return {
    events: out,
    more:
      q.page < 20 &&
      (leaving ? Number(object(listing).total_pages) > q.page : matching.length > start + 12),
  };
}
