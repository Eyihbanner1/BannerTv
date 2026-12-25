import type { MetaPreview } from '@bannertv/protocol';
import { features, recommendationGenreKey } from './title-features';
import { titleSimilarity, type WatchTaste } from './recommendations';

export interface DiscoveryRow {
  kind: string;
  name?: string;
  items: readonly MetaPreview[];
}
const themes = [
  ['politics', 'theme:politics'],
  ['espionage', 'theme:espionage'],
  ['investigation', 'theme:investigation'],
  ['light', 'mood:light'],
  ['fast', 'pace:fast'],
  ['slow', 'pace:slow'],
] as const;

/** Split a deduplicated ranking into Home rows, retaining the best matches in the first one. */
export function discoveryRows(
  ranked: readonly MetaPreview[],
  taste: WatchTaste | null,
  now: number,
): DiscoveryRow[] {
  const first: DiscoveryRow = { kind: 'main', items: ranked.slice(0, 24) };
  const rows = [first];
  if (!taste || ranked.length < 12) return rows;
  const available = new Set(ranked.slice(Math.min(14, Math.max(8, Math.floor(ranked.length / 3)))));
  function take(kind: string, match: (m: MetaPreview) => boolean, name?: string) {
    if (rows.length >= 4 || available.size < 3) return false;
    const items = Array.from(available).filter(match).slice(0, 10);
    if (items.length < 3) return false;
    rows.push({ kind, name, items });
    for (const item of items) available.delete(item);
    return true;
  }
  // A shared broad genre alone doesn't explain "Because you watched".
  for (const seed of taste.seeds ?? []) {
    if (
      take(
        seed.watched ? 'because' : 'more',
        (item) => titleSimilarity(seed.traits, item) >= 1.1,
        seed.traits.name,
      )
    )
      break;
  }
  const affinity = (feature: string) => taste.vector?.get(feature) ?? 0;
  for (const [kind, feature] of [...themes].sort((a, b) => affinity(b[1]) - affinity(a[1]))) {
    if (affinity(feature) <= 0) continue;
    if (
      take(
        kind,
        (item) =>
          features(item).has(feature) &&
          (kind !== 'politics' ||
            item.genres.some((g) => recommendationGenreKey(g) === 'thriller') ||
            features(item).has('mood:tense')),
      )
    )
      break;
  }
  const year = new Date(now).getFullYear();
  const primary = taste.genres.slice(0, 2).map(recommendationGenreKey);
  const extras: [string, (item: MetaPreview) => boolean][] = [
    [
      'new',
      (item) => {
        const start = Number((item.releaseInfo || item.released || '').slice(0, 4));
        return (
          start >= year - 1 &&
          start <= year &&
          (!item.released || !(Date.parse(item.released) > now))
        );
      },
    ],
    [
      'hidden',
      (item) => Number(item.imdbRating) >= 7.5 && Number(item.releaseInfo?.slice(0, 4)) < year - 1,
    ],
    [
      'different',
      (item) =>
        !!item.genres.length &&
        !item.genres.some((genre) => primary.includes(recommendationGenreKey(genre))),
    ],
    ['binge', (item) => item.type === 'series'],
  ];
  // Rotate secondary themes daily. Prefer long-form series when the viewer watches in batches.
  const offset = taste.seriesAffinity ? 3 : Math.floor(now / 86400000) % extras.length;
  for (let i = 0; i < extras.length; i++) {
    const [kind, match] = extras[(offset + i) % extras.length]!;
    take(kind, match);
  }
  const grouped = new Set<MetaPreview>();
  for (const row of rows.slice(1)) for (const item of row.items) grouped.add(item);
  first.items = ranked.filter((item) => !grouped.has(item)).slice(0, 24);
  return rows;
}
