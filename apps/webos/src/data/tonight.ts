import type { MetaPreview } from '@bannertv/protocol';

export const directions = [
  'For you',
  'Under 2h',
  'Feel-good',
  'Thrillers',
  'Different genres',
  'Quick series',
] as const;
export type Direction = (typeof directions)[number];

function minutes(label: string | undefined) {
  const parts = /^(?:(\d+)\s*h(?:ours?)?\s*)?(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/i.exec(
    label?.trim() ?? '',
  );
  return parts ? Number(parts[1] ?? 0) * 60 + Number(parts[2] ?? 0) : 0;
}

// Keep the active profile's existing recommendations first. Fill sparse results
// from the same Home rows, without requesting another catalogue or changing history.
export function tonight(pool: readonly MetaPreview[], direction: Direction) {
  const seen = new Set<string>(),
    genres = new Set<string>();
  return pool
    .filter((item) => {
      const key = item.type + '/' + item.id;
      if (seen.has(key) || item.sport || !['movie', 'series'].includes(item.type)) return false;
      seen.add(key);
      const duration = minutes(item.runtime),
        tags = item.genres.map((g) => g.toLowerCase());
      if (direction === 'Under 2h') return item.type === 'movie' && duration > 0 && duration < 120;
      if (direction === 'Quick series')
        return item.type === 'series' && duration > 0 && duration <= 35;
      if (direction === 'Feel-good')
        return tags.some((g) => g === 'family' || g === 'comedy' || g === 'romance');
      if (direction === 'Thrillers') return tags.includes('thriller');
      if (direction === 'Different genres') {
        const fresh = tags.find((g) => !genres.has(g));
        if (!fresh) return false;
        genres.add(fresh);
      }
      return true;
    })
    .slice(0, 24);
}
