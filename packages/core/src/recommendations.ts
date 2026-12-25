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
    if (settled.has(key) || entry.continueRow === false) continue;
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
  genre?: string;
  item: MetaPreview;
  score: number;
  order: number;
}

function byMatch(a: ScoredTitle, b: ScoredTitle): number {
  return b.score - a.score || a.order - b.order;
}

/**
 * Keep the two strongest matches, then make room for other interests. Repeated
 * genres and plot themes in the last five picks cost more each time they recur.
 * Only rerank a bounded prefix. The unselected tail stays in score/source order.
 */
function mixMatches(ranked: ScoredTitle[], taste: WatchTaste, limit: number, mixFormats: boolean) {
  const tags = new Map<ScoredTitle, string[]>();
  function labels(entry: ScoredTitle) {
    const cached = tags.get(entry);
    if (cached) return cached;
    const item = enrichedTitle(entry.item, titleKey(entry.item), taste.metadata);
    const keys = new Set(item.genres.map(recommendationGenreKey).filter(Boolean));
    if (!keys.size && entry.genre) keys.add(recommendationGenreKey(entry.genre));
    features(item).forEach((_, key) => {
      if (key.startsWith('theme:')) keys.add(key);
    });
    const values = Array.from(keys);
    tags.set(entry, values);
    return values;
  }

  for (let i = 2; i < Math.min(limit, ranked.length) && ranked[i]!.score > 0; i++) {
    const last = ranked[i - 1]!.item.type;
    const switchFormat =
      mixFormats &&
      last === ranked[i - 2]!.item.type &&
      ranked.some((entry, index) => index >= i && entry.item.type !== last);
    const recent = new Map<string, number>();
    for (let j = Math.max(0, i - 5); j < i; j++) {
      for (const key of labels(ranked[j]!)) recent.set(key, (recent.get(key) ?? 0) + 1);
    }

    // If almost the whole row repeats a genre, a smaller interest can be
    // meaningful even when its history is much shorter than the favourite's.
    const concentrated = Array.from(recent).some(
      ([key, count]) => !key.startsWith('theme:') && count >= 4,
    );
    let best = -1;
    let bestScore = 0;
    let floor = 0;
    for (let j = i; j < ranked.length; j++) {
      const entry = ranked[j]!;
      if (entry.score <= bestScore || (entry.score < floor && !concentrated)) break;
      if (switchFormat && entry.item.type === last) continue;
      // Don't let weak or unlabelled results jump the queue just for being different.
      if (best < 0) floor = entry.score * 0.4;
      const keys = labels(entry);
      if (
        best >= 0 &&
        (!keys.length || (taste.feedback?.get(titleKey(entry.item))?.ignored ?? 0) >= 3)
      )
        continue;
      // A smaller match must represent a fresh, positively weighted genre.
      if (
        entry.score < floor &&
        !keys.some((key) => !recent.has(key) && (taste.weights.get(key) ?? 0) > 0)
      )
        continue;
      let penalty = 0;
      for (const key of keys) {
        const repeats = Math.max(0, (recent.get(key) ?? 0) - 1);
        if (key.startsWith('theme:')) penalty += repeats * 0.5;
        else penalty += repeats >= 3 ? repeats + 2 : repeats;
      }
      const score = entry.score / 2 ** Math.min(6, penalty);
      if (score > bestScore) {
        best = j;
        bestScore = score;
      }
    }
    if (best > i) ranked.splice(i, 0, ranked.splice(best, 1)[0]!);
  }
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
      !item.sport &&
      !taste.seen.has(`${item.type}:${item.id}`);
    return { item, order, score: eligible ? recommendationScore(item, taste, filteredGenre) : 0 };
  });
  scored.sort(byMatch);
  if (!filteredGenre) mixMatches(scored, taste, 24, false);
  if (scored.every((entry, i) => entry.order === i)) return items;
  return scored.map((entry) => entry.item);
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
          genre: pool.genre,
          item: enrichedTitle(item, title, taste.metadata),
          score,
          order: previous?.order ?? matches.size,
        });
      }
    }
  }
  const ranked = Array.from(matches.values()).sort(byMatch);
  mixMatches(ranked, taste, Math.min(60, Math.floor(limit)), true);
  return ranked.slice(0, limit).map((entry) => entry.item);
}
