import { countries, regionalServices } from './releases';
import type { Get } from './search';

// Search can check only public title IDs. Never accept free text, URLs or an arbitrary provider.
export function availabilityQuery(params: URLSearchParams) {
  const country = params.get('country') ?? '';
  const titles = (params.get('titles') ?? '').split(',');
  let invalid = false;
  params.forEach((_, key) => {
    if ((key !== 'titles' && key !== 'country') || params.getAll(key).length !== 1) invalid = true;
  });
  if (
    invalid ||
    !countries.includes(country) ||
    titles.length > 12 ||
    titles.length !== new Set(titles).size ||
    titles.some((k) => !/^(movie|series)\.tt\d{1,10}$/.test(k))
  )
    return;
  return { country, titles };
}

function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export async function availability(
  { country, titles }: NonNullable<ReturnType<typeof availabilityQuery>>,
  get: Get,
) {
  const offers: Record<string, ReturnType<typeof regionalServices>> = {};
  // Four requests in flight at most. An absent entry means retry, [] means no eligible plan.
  async function lookup(key: string) {
    const [type, id] = key.split('.');
    const kind = type === 'movie' ? 'movie' : 'tv';
    const match = await get({ path: 'find/' + id, query: 'external_source=imdb_id' });
    if (match?.status !== 200 || !record(match.data)) return;
    const candidates = match.data[kind + '_results'];
    if (!Array.isArray(candidates)) return;
    if (!candidates.length) return [];
    const entry: unknown = candidates[0];
    if (
      !record(entry) ||
      typeof entry.id !== 'number' ||
      !Number.isSafeInteger(entry.id) ||
      entry.id <= 0
    )
      return;
    if (entry.adult === true) return [];
    const response = await get({ path: kind + '/' + entry.id + '/watch/providers', query: '' });
    if (response?.status !== 200 || !record(response.data) || !record(response.data.results))
      return;
    const region = response.data.results[country];
    if (region === undefined) return [];
    if (!record(region)) return;
    for (const field of ['flatrate', 'ads']) {
      const plans = region[field];
      if (
        plans !== undefined &&
        (!Array.isArray(plans) ||
          !plans.every((p) => record(p) && typeof p.provider_id === 'number'))
      )
        return;
    }
    return regionalServices(region);
  }
  let cursor = 0;
  async function work() {
    while (cursor < titles.length) {
      const key = titles[cursor++]!;
      const plans = await lookup(key).catch(() => undefined);
      if (plans) offers[key] = plans;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, titles.length) }, work));
  return { offers, partial: Object.keys(offers).length !== titles.length };
}
