import type { MetaPreview } from '@bannertv/protocol';
import type { PlayedVideo } from './playback/continue';
import { isUnmarked, MIN_RESUME_SECONDS, type ProgressEntry } from './playback/progress';

type TitleType = 'movie' | 'series';

export interface WatchTaste {
  /** Labels from the viewer's cards, strongest first, for choosing catalogue genres. */
  genres: readonly string[];
  weights: ReadonlyMap<string, number>;
  seen: ReadonlySet<string>;
}

export interface RecommendationPool {
  type: TitleType;
  /** The filter actually used in the request. Unfiltered catalogues omit it. */
  genre?: string;
  items: readonly MetaPreview[];
}

const MAX_WATCHED_TITLES = 40;
const MAX_CANDIDATES_PER_POOL = 100;

/** Match a card's genre to an addon's label without changing the spelling sent to that addon. */
export function recommendationGenreKey(genre: string): string {
  const key = genre
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
  return key === 'sci fi' || key === 'scifi' ? 'science fiction' : key;
}

/** A completed title, five minutes of viewing, or a quarter of a shorter title. */
function meaningful(entry: ProgressEntry): boolean {
  return (
    entry.watched ||
    entry.position >= 300 ||
    (entry.position >= MIN_RESUME_SECONDS &&
      entry.duration > 0 &&
      entry.position >= entry.duration / 4)
  );
}

/** Reads one profile's progress, newest first as supplied by ProgressStore.recent(). */
export function buildWatchTaste(
  recent: readonly ProgressEntry[],
  cardFor: (videoId: string) => Pick<PlayedVideo, 'genres'> | undefined,
): WatchTaste {
  const seen = new Set<string>();
  const settled = new Set<string>();
  let votes = 0;
  const weights = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const entry of recent) {
    if ((entry.type !== 'movie' && entry.type !== 'series') || isUnmarked(entry)) continue;
    if (!entry.watched && entry.position <= 0) continue;
    const title = `${entry.type}:${entry.metaId}`;
    // Removing a series from Continue Watching marks only its newest episode.
    if (!seen.has(title) && entry.continueRow === false) settled.add(title);
    seen.add(title);
    if (votes >= MAX_WATCHED_TITLES || settled.has(title) || entry.continueRow === false) continue;
    if (!meaningful(entry)) continue;
    const genres = cardFor(entry.videoId)?.genres ?? [];
    const keys = new Set<string>();
    for (const genre of genres) {
      const key = recommendationGenreKey(genre);
      if (!key) continue;
      keys.add(key);
      if (!labels.has(key)) labels.set(key, genre.trim());
    }
    if (!keys.size) continue;
    // Recency is measured in distinct titles: a run of episodes ages no other title.
    const weight = (entry.watched ? 2 : 1) / (1 + votes / 12);
    settled.add(title);
    votes++;
    for (const key of keys) weights.set(key, (weights.get(key) ?? 0) + weight);
  }
  const genres = Array.from(weights.keys())
    .sort((a, b) => weights.get(b)! - weights.get(a)! || a.localeCompare(b))
    .map((key) => labels.get(key)!);
  return { genres, weights, seen };
}

interface ScoredTitle {
  item: MetaPreview;
  score: number;
  order: number;
}

function byMatch(a: ScoredTitle, b: ScoredTitle): number {
  return b.score - a.score || a.order - b.order;
}

export function rankRecommendations(
  taste: WatchTaste,
  pools: readonly RecommendationPool[],
  limit: number,
): MetaPreview[] {
  if (taste.genres.length === 0 || !Number.isFinite(limit) || limit < 1) return [];
  const matches = new Map<string, ScoredTitle>();
  for (const pool of pools) {
    for (const item of pool.items.slice(0, MAX_CANDIDATES_PER_POOL)) {
      const title = `${item.type}:${item.id}`;
      if (item.type !== pool.type || taste.seen.has(title)) continue;
      const keys = new Set(item.genres.map(recommendationGenreKey).filter(Boolean));
      if (keys.size === 0 && pool.genre) keys.add(recommendationGenreKey(pool.genre));
      let score = 0;
      for (const key of keys) score += taste.weights.get(key) ?? 0;
      if (score === 0) continue;
      const previous = matches.get(title);
      if (!previous || score > previous.score) {
        matches.set(title, { item, score, order: previous?.order ?? matches.size });
      }
    }
  }
  const ranked = Array.from(matches.values()).sort(byMatch);
  const films = ranked.filter((match) => match.item.type === 'movie');
  const series = ranked.filter((match) => match.item.type === 'series');
  const result: MetaPreview[] = [];
  let filmIndex = 0;
  let seriesIndex = 0;
  while (result.length < Math.floor(limit) && result.length < ranked.length) {
    const film = films[filmIndex];
    const show = series[seriesIndex];
    let best: ScoredTitle;
    if (!film) best = show!;
    else if (!show) best = film;
    else {
      // Keep both formats in sight when both have relevant titles.
      const last = result[result.length - 1]?.type;
      if (last && last === result[result.length - 2]?.type) best = last === 'movie' ? show : film;
      else best = byMatch(film, show) <= 0 ? film : show;
    }
    result.push(best.item);
    if (best.item.type === 'movie') filmIndex++;
    else seriesIndex++;
  }
  return result;
}
