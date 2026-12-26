import type { MetaPreview } from '@bannertv/protocol';
import {
  enrichedTitle,
  recommendationGenreKey,
  recommendationScore,
  titleKey,
  type WatchTaste,
} from '../recommendations';
import { features } from '../title-features';
import { kidsTitleAllowed } from '../profiles/kids';
import type { DiscoverSource } from '../addons/sources';
import type { MultiAnswer } from './service';
import { vocabulary, type VocabularyEntry } from './vocabulary';
import { distance, keyOf, typosAllowed, wordsOf } from './words';

/** Genres offered when nothing is found and nothing is close, most asked for first. */
const FALLBACK_GENRES = ['comedy', 'action', 'drama', 'horror', 'scifi', 'documentary'];
/** For a kids profile, genres that hold titles for children. */
const KIDS_GENRES = ['family', 'animation', 'comedy', 'adventure', 'fantasy'];

/** The most a "Did you mean" may change: a long title can carry a typo per word. */
function typosFor(length: number): number {
  return length >= 14 ? 3 : typosAllowed(length);
}

/**
 * What the words were probably meant to be, when one of `candidates` (titles
 * already known on this screen: My List, Continue Watching, recent searches,
 * results so far) or a phrase Search understands is a typo or two away.
 * Ties go to the earlier candidate; phrases come after every candidate.
 */
export function didYouMean(text: string, candidates: readonly string[]): string | undefined {
  const key = keyOf(wordsOf(text));
  if (key === '') return undefined;
  let best: string | undefined;
  let bestDistance = Infinity;
  const consider = (candidate: string) => {
    const other = keyOf(wordsOf(candidate));
    if (other === '' || other === key) return;
    const max = typosFor(Math.min(key.length, other.length));
    if (max === 0) return;
    const d = distance(key, other, max);
    if (d <= max && d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  };
  for (const candidate of candidates) consider(candidate);
  for (const entry of vocabulary()) {
    for (const phrase of entry.phrases) consider(phrase);
  }
  return best;
}

export interface GenreChip {
  /** As shown: "Comedy". */
  label: string;
  /** What searching the chip types. */
  query: string;
}

/**
 * Genres to offer when a search finds nothing: those whose phrases are
 * closest to the words, else the most asked-for, and only genres some
 * installed catalog of a type the profile sees filters by.
 */
export function genreChips(
  text: string,
  sources: readonly DiscoverSource[],
  options: { kids?: boolean; max?: number } = {},
): GenreChip[] {
  const max = options.max ?? 5;
  const filtered = new Set<string>();
  for (const source of sources) {
    if (options.kids && source.catalog.type !== 'movie' && source.catalog.type !== 'series')
      continue;
    for (const genre of source.genres) filtered.add(keyOf(wordsOf(genre)));
  }
  const genres = vocabulary().filter(
    (entry) =>
      (entry.kind === 'genre' || entry.kind === 'family') &&
      entry.genres.length > 0 &&
      entry.genres.every((genre) => filtered.has(keyOf(wordsOf(genre)))) &&
      // A kids profile sees no title of a genre not for children: offering it leads nowhere.
      (!options.kids || kidsTitleAllowed({ type: 'movie', genres: [...entry.genres] }, true)),
  );
  // Close means one typo more than Search forgives, so "horrrorr" still offers Horror.
  const key = keyOf(wordsOf(text));
  const scored: { entry: VocabularyEntry; score: number }[] = [];
  for (const entry of key.length < 4 ? [] : genres) {
    let score = Infinity;
    for (const phrase of entry.phrases) {
      const other = keyOf(wordsOf(phrase));
      const limit = typosFor(Math.min(key.length, other.length)) + 1;
      const d = distance(key, other, limit);
      if (d <= limit) score = Math.min(score, d);
    }
    if (score !== Infinity) scored.push({ entry, score });
  }
  scored.sort((a, b) => a.score - b.score || genres.indexOf(a.entry) - genres.indexOf(b.entry));
  const chosen = scored.map((item) => item.entry);
  for (const id of options.kids ? KIDS_GENRES : FALLBACK_GENRES) {
    const entry = genres.find((item) => item.id === id);
    if (entry && chosen.indexOf(entry) === -1) chosen.push(entry);
  }
  return chosen.slice(0, max).map((entry) => ({ label: entry.label, query: entry.label }));
}

/** Something Search offers to search for while the words are typed. */
export interface Suggestion {
  /** As shown: "Stand-up comedy", "Tom Hanks", "Dune (2021)". */
  label: string;
  /** What choosing it searches for. */
  query: string;
  kind: 'recent' | 'person' | 'title' | 'phrase' | 'known';
  /** The query as Search compares words, [a-z0-9] only and unique in the list: safe for focus keys. */
  key: string;
}

export interface SuggestionSources {
  taste?: WatchTaste | null;
  /** Non-adult results for personalising the visible title suggestions. */
  candidates?: readonly MetaPreview[];
  /** Relevant local title matches for this term, strongest first. */
  matches?: readonly string[];
  /** Recent searches, newest first. */
  recent?: readonly string[];
  /** Titles already known here: My List and Continue Watching. */
  known?: readonly string[];
  /** What TMDB knows by these words, when it was asked. */
  remote?: MultiAnswer;
  /** A kids profile: no people or TMDB titles, and only genres for children. */
  kids?: boolean;
  /** At most this many; 6 when not given. */
  max?: number;
}

function folded(text: string): string {
  return wordsOf(text).join(' ');
}

interface TitleChoice {
  name: string;
  key: string;
  family: string;
  type: 'movie' | 'series';
  year?: string;
  score: number;
  tags: string[];
}

// Group sequels and spin-offs by their first two significant words. This
// only defers repeats: a narrow query can still find several instalments.
function titleFamily(name: string): string {
  return keyOf(
    wordsOf(name)
      .filter((w) => !/^(the|a|an|and|\d+)$/.test(w))
      .slice(0, 2),
  );
}

function titleChoices(
  items: readonly MetaPreview[],
  taste: WatchTaste,
  eligible: (name: string) => boolean,
  remote: MultiAnswer['titles'],
  max: number,
) {
  const candidates: TitleChoice[] = [];
  const blocked = new Set<string>();
  for (const item of items) {
    if (item.sport || (item.type !== 'movie' && item.type !== 'series')) continue;
    const id = titleKey(item);
    const key = keyOf(wordsOf(item.name));
    const feedback = taste.feedback?.get(id);
    if (
      taste.seen.has(id) ||
      feedback?.reaction === 'dislike' ||
      ((feedback?.ignored ?? 0) >= 3 && feedback?.reaction !== 'like')
    ) {
      // Remote suggestions only have names, so don't reintroduce the same query.
      blocked.add(key);
      continue;
    }
    if (!eligible(item.name)) continue;
    const detail = enrichedTitle(item, id, taste.metadata);
    const tags = new Set(detail.genres.map(recommendationGenreKey).filter(Boolean));
    features(detail).forEach((_, tag) => {
      if (tag.startsWith('theme:')) tags.add(tag);
    });
    candidates.push({
      name: item.name,
      key,
      type: item.type,
      family: titleFamily(item.name),
      score: recommendationScore(item, taste),
      tags: Array.from(tags),
    });
  }

  const chosen = new Set<string>();
  const covered = new Set<string>();
  const types = new Set<string>();
  const families = new Set<string>();
  const select = (choice: TitleChoice) => {
    chosen.add(choice.key);
    types.add(choice.type);
    families.add(choice.family);
    for (const tag of choice.tags) covered.add(tag);
  };
  const strong: string[] = [];
  while (chosen.size < max) {
    let best;
    let high = 0;
    for (const candidate of candidates) {
      if (
        candidate.score <= 0 ||
        blocked.has(candidate.key) ||
        chosen.has(candidate.key) ||
        families.has(candidate.family)
      )
        continue;
      const { tags } = candidate;
      const shared = tags.filter((tag) => covered.has(tag)).length;
      if (chosen.size >= 2 && shared === tags.length) continue;
      const overlap = !tags.length && covered.size ? 3 : shared;
      const score = candidate.score / (1 + Math.min(3, overlap) * 1.5);
      if (score > high) {
        high = score;
        best = candidate;
      }
    }
    if (!best) break;
    select(best);
    strong.push(best.name);
  }

  // Metadata may be sparse or still loading. Use matching titles we already
  // have, preferring a new family, then a different format and fresh tags.
  const pool: TitleChoice[] = [];
  for (const title of remote) {
    const key = keyOf(wordsOf(title.name));
    if (!blocked.has(key) && eligible(title.name)) {
      pool.push({ ...title, key, family: titleFamily(title.name), tags: [], score: 0 });
    }
  }
  pool.push(...candidates);
  const extra: TitleChoice[] = [];
  while (chosen.size < max) {
    let best;
    let high = -1;
    for (const candidate of pool) {
      if (blocked.has(candidate.key) || chosen.has(candidate.key)) continue;
      const rank =
        (families.has(candidate.family) ? 0 : 4) +
        (types.has(candidate.type) ? 0 : 2) +
        (candidate.tags.some((tag) => !covered.has(tag)) ? 1 : 0);
      if (rank > high) {
        high = rank;
        best = candidate;
      }
    }
    if (!best) break;
    select(best);
    extra.push(best);
  }
  return { strong, extra, blocked };
}

/**
 * What to offer while the words are typed, best first: recent searches that
 * begin with them, then people and titles TMDB knows by them, genres and
 * moods Search understands, and titles in My List. Nothing for one letter,
 * and nothing that is the words themselves.
 */
export function suggestions(text: string, sources: SuggestionSources = {}): Suggestion[] {
  const typed = folded(text);
  if (typed.length < 2) return [];
  const max = sources.max ?? 6;
  const found: Suggestion[] = [];
  const seen = new Set<string>([keyOf(wordsOf(text))]);
  const add = (label: string, query: string, kind: Suggestion['kind']) => {
    const key = keyOf(wordsOf(query));
    if (key === '' || seen.has(key) || found.length >= max) return;
    seen.add(key);
    found.push({ label, query, kind, key });
  };
  const begins = (candidate: string) => {
    const other = folded(candidate);
    return other.indexOf(typed) === 0 || other.indexOf(` ${typed}`) !== -1;
  };

  const recent = (sources.recent ?? []).filter(begins);
  const taste = sources.kids ? undefined : sources.taste;
  let titles: string[] = [];
  let choices: ReturnType<typeof titleChoices> | undefined;
  if (taste) {
    if (recent[0]) add(recent[0], recent[0], 'recent');
    choices = titleChoices(
      sources.candidates ?? [],
      taste,
      (name) => begins(name) && !seen.has(keyOf(wordsOf(name))),
      sources.remote?.titles ?? [],
      max - found.length,
    );
    titles = choices.strong;
    const limit = Math.min(max, found.length + 2);
    // Leave room for a title when several actors or genre names also match.
    const hintLimit =
      titles.length || choices.extra.length ? Math.min(limit, found.length + 1) : limit;
    const offer = (name: string, kind: Suggestion['kind']) => {
      if (found.length < hintLimit && begins(name)) add(name, name, kind);
    };
    for (const person of taste.people ?? []) offer(person, 'person');
    const phrases: readonly [string, string][] = [
      ['espionage', 'Espionage'],
      ['espionage', 'Spy thrillers'],
      ['investigation', 'Detective'],
      ['military', 'Military'],
      ['politics', 'Political thriller'],
      ['conspiracy', 'Conspiracy'],
      ['heist', 'Heist'],
      ['underworld', 'Organised crime'],
      ['survival', 'Survival'],
      ['space', 'Space'],
      ['supernatural', 'Supernatural'],
      ['coming of age', 'Coming of age'],
    ];
    for (const [key, label] of phrases)
      if ((taste.vector?.get('theme:' + key) ?? 0) > 0) offer(label, 'phrase');
    for (const genre of taste.genres.slice(0, 8)) offer(genre, 'phrase');
    for (const title of titles.slice(0, 2)) add(title, title, 'title');
    for (const title of sources.matches ?? []) {
      if (found.length < limit && begins(title)) add(title, title, 'title');
    }
  }
  const mix = choices && (titles.length || choices.extra.length) ? choices : undefined;
  if (!mix) for (const term of recent) add(term, term, 'recent');
  const addTitle = (title: MultiAnswer['titles'][number]) => {
    if (!choices?.blocked.has(keyOf(wordsOf(title.name)))) {
      add(title.year ? `${title.name} (${title.year})` : title.name, title.name, 'title');
    }
  };
  if (!sources.kids && sources.remote) {
    const { people, titles } = sources.remote;
    for (const person of people.slice(0, 2)) {
      if (mix && found.filter((x) => x.kind === 'person').length >= 2) break;
      add(person.name, person.name, 'person');
    }
    if (!mix) for (const title of titles.slice(0, 3)) addTitle(title);
  }
  for (const entry of vocabulary()) {
    if (entry.kind === 'new') continue;
    if (sources.kids && (entry.kind === 'genre' || entry.kind === 'mood')) {
      if (!kidsTitleAllowed({ type: 'movie', genres: [...entry.genres, 'Family'] })) continue;
    }
    if (
      begins(entry.label) ||
      entry.phrases.some((phrase) => folded(phrase).indexOf(typed) === 0)
    ) {
      add(entry.label, entry.label, 'phrase');
    }
  }
  for (const name of sources.known ?? []) if (begins(name)) add(name, name, 'known');
  for (const title of titles.slice(2)) add(title, title, 'title');
  if (mix) {
    for (const title of mix.extra) addTitle(title);
    for (const term of recent) add(term, term, 'recent');
  }
  // People can be the only matches, even before the first catalogue answers.
  if (taste && found.length < max) {
    for (const person of taste.people ?? []) if (begins(person)) add(person, person, 'person');
    for (const person of sources.remote?.people ?? []) {
      if (begins(person.name)) add(person.name, person.name, 'person');
    }
  }
  if (mix) for (const title of sources.remote?.titles.slice(0, 3) ?? []) addTitle(title);
  return found;
}
