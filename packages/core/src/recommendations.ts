import type { ManifestCatalog, MetaPreview } from '@bannertv/protocol';
import {
  addFeatures,
  features,
  recommendationGenreKey,
  similarity,
  type TitleTraits,
} from './title-features';
export { recommendationGenreKey, traitsForStorage, type TitleTraits } from './title-features';
import { isUnmarked, MIN_RESUME_SECONDS, type ProgressEntry } from './playback/progress';

type TitleType = 'movie' | 'series';

export interface Preference {
  key: string;
  traits: TitleTraits;
  reaction?: 'like' | 'dislike';
  ignored?: number;
  lastIgnored?: number;
}
export interface Viewing {
  key: string;
  videoId: string;
  at: number;
  seconds: number;
  duration: number;
}
export type TitleMetadata = ReadonlyMap<string, TitleTraits>;
export interface RecommendationSignals {
  metadata?: TitleMetadata;
  preferences?: readonly Preference[];
  views?: readonly Viewing[];
  neighbours?: readonly string[][];
  now?: number;
}
export interface WatchTaste {
  metadata?: TitleMetadata;
  people?: readonly string[];
  vector?: ReadonlyMap<string, number>;
  feedback?: ReadonlyMap<string, Preference>;
  seeds?: readonly { traits: TitleTraits; watched: boolean }[];
  seriesAffinity?: number;
  asOf?: number;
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

export const titleKey = (item: Pick<MetaPreview, 'type' | 'id'>) => item.type + ':' + item.id;
/** Add only missing descriptive fields. A provider cannot change the item's identity or artwork. */
export function enrichedTitle<T extends TitleTraits>(
  item: T,
  key: string,
  metadata?: TitleMetadata,
): T {
  const detail = metadata?.get(key);
  if (!detail) return item;
  const combined = { ...item };
  for (const field of ['genres', 'cast', 'directors', 'keywords'] as const) {
    if (!item[field]?.length && detail[field]?.length) combined[field] = detail[field];
  }
  if (!item.description && detail.description) combined.description = detail.description;
  if (!item.country && detail.country) combined.country = detail.country;
  return combined;
}
const day = 86400000;
export const dayPart = (now: number) => Math.floor(new Date(now).getHours() / 6);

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
  cardFor: (videoId: string) => TitleTraits | undefined,
  signals: RecommendationSignals = {},
): WatchTaste {
  const now = signals.now ?? Date.now();
  const timeSlot = dayPart(now);
  const seen = new Set<string>();
  const settled = new Set<string>();
  const weights = new Map<string, number>();
  const labels = new Map<string, string>();
  const vector = new Map<string, number>();
  const feedback = new Map((signals.preferences ?? []).map((item) => [item.key, item] as const));
  const views = new Map<string, Viewing[]>();
  const seeds: { traits: TitleTraits; watched: boolean }[] = [];
  let seriesAffinity = 0;
  const people = new Map<string, number>();
  for (const play of signals.views ?? []) {
    if (now - play.at > 90 * day) continue;
    const list = views.get(play.key) ?? [];
    list.push(play);
    views.set(play.key, list);
  }
  function vote(item: TitleTraits, weight: number) {
    const unique = new Set<string>();
    for (const label of item.genres ?? []) {
      const key = recommendationGenreKey(label);
      if (!key || unique.has(key)) continue;
      unique.add(key);
      if (!labels.has(key)) labels.set(key, label.trim());
      weights.set(key, (weights.get(key) ?? 0) + weight);
    }
    addFeatures(vector, item, weight);
    for (const name of new Set([
      ...(item.directors ?? []).slice(0, 3),
      ...(item.cast ?? []).slice(0, 6),
    ])) {
      if (name.trim()) people.set(name, (people.get(name) ?? 0) + weight);
    }
  }
  // A short preview is neutral. Only treat an early exit as weak negative
  // evidence after a grace period, and drop it as soon as viewing resumes.
  let votes = 0;
  for (const entry of recent) {
    if (
      (entry.type !== 'movie' && entry.type !== 'series') ||
      isUnmarked(entry) ||
      (!entry.watched && entry.position <= 0)
    )
      continue;
    const key = entry.type + ':' + entry.metaId;
    if (!seen.has(key) && entry.continueRow === false) settled.add(key);
    seen.add(key);
    if (settled.has(key) || votes >= MAX_WATCHED_TITLES || entry.continueRow === false) continue;
    const saved = feedback.get(key);
    if (saved?.reaction) continue;
    const card = cardFor(entry.videoId) ?? signals.metadata?.get(key);
    if (!card && !saved) continue;
    const traits = enrichedTitle(
      saved ? { ...card, ...saved.traits } : card!,
      key,
      signals.metadata,
    );
    if (!traits.genres?.length && !features(traits).size) continue;
    const history = views.get(key) ?? [];
    const exits = history.filter(
      (p) =>
        p.videoId === entry.videoId &&
        p.seconds >= 60 &&
        p.duration > 0 &&
        p.seconds < p.duration * 0.18,
    );
    if (
      !entry.watched &&
      entry.duration > 0 &&
      entry.position / entry.duration < 0.18 &&
      exits.length &&
      !history.some((play) => play.videoId !== entry.videoId && play.seconds >= 300) &&
      now - entry.updatedAt > 2 * day
    ) {
      vote(traits, -0.35);
      settled.add(key);
      continue;
    }
    if (!meaningful(entry)) continue;
    const substantial = history.filter(
      (p) => p.seconds >= 300 || (p.seconds >= 30 && p.duration > 0 && p.seconds >= p.duration / 4),
    );
    const episodes = new Set(substantial.map((p) => p.videoId));
    const marathons =
      entry.type === 'series' &&
      substantial.some((a, i) =>
        substantial
          .slice(i + 1)
          .some((b) => a.videoId !== b.videoId && Math.abs(a.at - b.at) < 4 * 3600000),
      );
    const finishes = substantial.filter((p) => p.duration > 0 && p.seconds >= 0.75 * p.duration);
    const replay = finishes.length > new Set(finishes.map((p) => p.videoId)).size;
    const sameTime = substantial.some((p) => dayPart(p.at) === timeSlot);
    const fraction = entry.duration > 0 ? Math.min(1, entry.position / entry.duration) : 0;
    const weight = (entry.watched ? 2 : 1 + fraction * 0.55) / (1 + votes / 12);
    const boost =
      1 +
      (marathons ? 0.35 : 0) +
      (replay ? 0.4 : 0) +
      (sameTime ? 0.25 : 0) +
      Math.min(0.16, Math.max(0, episodes.size - 1) * 0.04);
    vote(traits, weight * boost);
    if (marathons) seriesAffinity = Math.min(0.45, seriesAffinity + 0.15);
    if (traits.name && seeds.length < 6) seeds.push({ traits, watched: true });
    votes++;
    settled.add(key);
  }
  for (const pref of feedback.values()) {
    if (!pref.reaction) continue;
    const traits = enrichedTitle(pref.traits, pref.key, signals.metadata);
    vote(traits, pref.reaction === 'like' ? 3 : -1.4);
    if (pref.reaction === 'like' && traits.name && seeds.length < 8)
      seeds.push({ traits, watched: false });
  }
  // Compare only opted-in genre summaries. A shared favourite is a prerequisite.
  const personal = Array.from(weights)
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k]) => k);
  for (const neighbour of signals.neighbours ?? []) {
    const match = neighbour.map(recommendationGenreKey).filter((k) => personal.includes(k)).length;
    if (!match) continue;
    for (const label of neighbour.slice(0, 6)) {
      const key = recommendationGenreKey(label);
      if (!key) continue;
      if (!labels.has(key)) labels.set(key, label);
      weights.set(key, (weights.get(key) ?? 0) + (0.25 * match) / Math.max(1, personal.length));
    }
  }
  const genres = Array.from(weights.keys())
    .filter((key) => weights.get(key)! > 0)
    .sort((a, b) => weights.get(b)! - weights.get(a)! || a.localeCompare(b))
    .map((k) => labels.get(k)!);
  const favourites = Array.from(people)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 72)
    .map(([name]) => name);
  return {
    genres,
    weights,
    seen,
    vector,
    feedback,
    seeds,
    seriesAffinity,
    asOf: now,
    metadata: signals.metadata,
    people: favourites,
  };
}

/** Strength of plot, tone and credit matches independent of the viewer. */
export function titleSimilarity(a: TitleTraits, b: TitleTraits) {
  return similarity(b, features(a));
}

interface ScoredTitle {
  item: MetaPreview;
  score: number;
  order: number;
}

function byMatch(a: ScoredTitle, b: ScoredTitle): number {
  return b.score - a.score || a.order - b.order;
}

/** A catalog such as New Releases promises a particular order to viewers. */
export function canPersonalizeCatalog(
  catalog: Pick<ManifestCatalog, 'type' | 'name' | 'id'>,
): boolean {
  if (catalog.type !== 'movie' && catalog.type !== 'series') return false;
  const ordered = (label: string) => {
    const words = label
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    return (
      /^(new|year)$/.test(words) ||
      /\b(newest|oldest|latest|recent|recently|upcoming|chronological|calendar|schedule|airing|premieres|alphabetical)\b/.test(
        words,
      ) ||
      /\b(new (releases?|movies?|films?|series|episodes?)|last (added|aired|released|videos?)|release date|top rated|imdb rating|a z)\b/.test(
        words,
      )
    );
  };
  return !ordered(catalog.name) && !ordered(catalog.id);
}

export function recommendationScore(
  item: MetaPreview,
  taste: WatchTaste,
  fallbackGenre?: string,
): number {
  item = enrichedTitle(item, titleKey(item), taste.metadata);
  const keys = new Set(item.genres.map(recommendationGenreKey).filter(Boolean));
  if (keys.size === 0 && fallbackGenre) keys.add(recommendationGenreKey(fallbackGenre));
  const preference = taste.feedback?.get(titleKey(item));
  if (preference?.reaction === 'dislike') return -1;
  let score = 0;
  for (const key of keys) score += taste.weights.get(key) ?? 0;
  // Dampen keyword stuffing and over-tagged catalogue entries.
  score /= Math.sqrt(Math.max(1, keys.size / 3));
  if (taste.vector?.size) score += similarity(item, taste.vector);
  if (preference?.reaction === 'like') score += 3;
  else if ((preference?.ignored ?? 0) >= 3) score *= 0.25;
  if (item.type === 'series' && score > 0) score *= 1 + (taste.seriesAffinity ?? 0);
  return Math.max(0, score);
}

/**
 * Bring unseen titles matching the profile to the front of a browse page.
 * The rest, including titles without genres and those already watched, retain
 * their source order. Screens may still need them for browsing and pagination.
 */
export function rankBrowseTitles(
  items: readonly MetaPreview[],
  taste: WatchTaste | null,
  filteredGenre?: string,
): readonly MetaPreview[] {
  if (!taste || items.length < 2) return items;
  const scored = items.map((item, order) => {
    const eligible =
      (item.type === 'movie' || item.type === 'series') &&
      !taste.seen.has(`${item.type}:${item.id}`);
    return { item, order, score: eligible ? recommendationScore(item, taste, filteredGenre) : 0 };
  });
  if (scored.every((entry, i) => i === 0 || scored[i - 1]!.score >= entry.score)) return items;
  return scored.sort(byMatch).map((entry) => entry.item);
}

/** A separate Library view. Unscored saved titles stay available in the original order. */
export function watchNext(
  items: readonly MetaPreview[],
  taste: WatchTaste | null,
  watched: (id: string) => boolean,
): readonly MetaPreview[] {
  const remaining = items.filter(
    (item) =>
      (item.type === 'movie' || item.type === 'series') &&
      !item.sport &&
      !watched(item.id) &&
      !taste?.seen.has(titleKey(item)) &&
      taste?.feedback?.get(titleKey(item))?.reaction !== 'dislike',
  );
  return rankBrowseTitles(remaining, taste);
}

export function rankRecommendations(
  taste: WatchTaste,
  pools: readonly RecommendationPool[],
  limit: number,
): MetaPreview[] {
  if ((!taste.genres.length && !taste.vector?.size) || !Number.isFinite(limit) || limit < 1)
    return [];
  const matches = new Map<string, ScoredTitle>();
  for (const pool of pools) {
    for (const item of pool.items.slice(0, MAX_CANDIDATES_PER_POOL)) {
      const title = `${item.type}:${item.id}`;
      if (item.type !== pool.type || item.sport || taste.seen.has(title)) continue;
      const score = recommendationScore(item, taste, pool.genre);
      if (score <= 0) continue;
      const previous = matches.get(title);
      if (!previous || score > previous.score) {
        matches.set(title, {
          item: enrichedTitle(item, title, taste.metadata),
          score,
          order: previous?.order ?? matches.size,
        });
      }
    }
  }
  const ranked = Array.from(matches.values()).sort(byMatch);
  // Break runs of similar titles when there is a comparably strong alternative.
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
    const movie = best.item.type === 'movie';
    const group = movie ? films : series;
    const index = movie ? filmIndex : seriesIndex;
    const last = result.slice(-2);
    const repetitive = (m: MetaPreview) =>
      last.length === 2 && last.every((prev) => prev.genres[0] && prev.genres[0] === m.genres[0]);
    if (repetitive(best.item)) {
      const other = group.findIndex(
        (m, i) => i > index && m.score >= best.score * 0.65 && !repetitive(m.item),
      );
      if (other > index) {
        // Lift the alternative without changing the order of the remaining matches.
        best = group.splice(other, 1)[0]!;
        group.splice(index, 0, best);
      }
    }
    result.push(best.item);
    if (movie) filmIndex++;
    else seriesIndex++;
  }
  return result;
}
