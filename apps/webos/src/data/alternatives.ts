import {
  isUnmarked,
  languageKey,
  type EpisodeMarks,
  type KeyValueStore,
  type ProgressEntry,
} from '@bannertv/core';

// These models know nothing about add-on manifests, transport addresses or stream IDs.
// Keep the original identifiers at the compatibility boundary, including season zero.
type Kind = 'movie' | 'series';
interface SourceTitle {
  type: string;
  id: string;
  name: string;
  description?: string;
  cast?: readonly string[];
  poster?: string;
  logo?: string;
  background?: string;
}
interface Title {
  key: string;
  name: string;
  synopsis?: string;
  cast: readonly string[];
  poster?: string;
  logo?: string;
  backdrop?: string;
}
export function titleKey(type: string, id: string): string | undefined {
  if ((type !== 'movie' && type !== 'series') || !/^tt[0-9]{1,12}$/.test(id)) return;
  return type + '/' + id;
}
export function episodeKey(id: string, video: { id: string; season?: number; episode?: number }) {
  const key = titleKey('series', id);
  const match = /^(tt[0-9]+):(0|[1-9][0-9]{0,3}):([1-9][0-9]{0,4})$/.exec(video.id);
  if (!key || !match || match[1] !== id) return;
  const season = Number(match[2]),
    episode = Number(match[3]);
  if (
    (video.season !== undefined && season !== video.season) ||
    (video.episode !== undefined && episode !== video.episode)
  )
    return;
  return key + '/' + season + '/' + episode;
}
const folded = (name: string) => name.toLowerCase().trim().replace(/\s+/g, ' ');

// A session-only, per-profile index. Search only the public cards already returned.
// No safe rating data is inferred here, so this is never a source for kids profiles.
export function createLocalCatalogue(limit = 600) {
  const titles = new Map<string, Title>();
  function index(item: SourceTitle) {
    const key = titleKey(item.type, item.id);
    if (!key || !item.name.trim()) return;
    const prior = titles.get(key);
    const entry: Title = {
      key,
      name: item.name,
      synopsis: item.description || prior?.synopsis,
      cast: item.cast?.length ? item.cast.slice(0, 12) : (prior?.cast ?? []),
      poster: item.poster ?? prior?.poster,
      logo: item.logo ?? prior?.logo,
      backdrop: item.background ?? prior?.backdrop,
    };
    titles.delete(key);
    titles.set(key, entry);
    if (titles.size > limit) titles.delete(titles.keys().next().value!);
  }
  return {
    index,
    clear: () => titles.clear(),
    get: (type: string, id: string) => titles.get(titleKey(type, id) ?? ''),
    search(text: string, kind?: Kind) {
      const needle = folded(text);
      if (!needle) return [];
      return Array.from(titles.values())
        .filter(
          (item) =>
            (!kind || item.key.startsWith(kind + '/')) && folded(item.name).includes(needle),
        )
        .sort(
          (a, b) =>
            folded(a.name).indexOf(needle) - folded(b.name).indexOf(needle) ||
            a.key.localeCompare(b.key),
        );
    },
  };
}

// The journal is a separate opt-in trial, never part of Diagnostics or account sync.
// Record transitions, not each playback heartbeat. Reject opaque IDs, sports, account
// tokens and Trakt's imported resume points. Replaying a migration is idempotent.
export type WatchEvent = { key: string; at: number; watched: boolean };
const EVENT_LIMIT = 5000;
function readEvents(value: unknown): WatchEvent[] {
  if (!Array.isArray(value)) return [];
  const valid: WatchEvent[] = [];
  for (const item of value.slice(-EVENT_LIMIT)) {
    if (!item || typeof item !== 'object') continue;
    const { key, at, watched } = item as WatchEvent;
    if (
      typeof key === 'string' &&
      /^(movie\/tt\d{1,12}|series\/tt\d{1,12}\/\d{1,4}\/[1-9]\d{0,4})$/.test(key) &&
      Number.isSafeInteger(at) &&
      at >= 0 &&
      typeof watched === 'boolean'
    )
      valid.push({ key, at, watched });
  }
  return valid;
}
export function watchEvents(entries: readonly ProgressEntry[]): WatchEvent[] {
  const events: WatchEvent[] = [];
  for (const entry of entries) {
    if (entry.from === 'trakt' || !Number.isSafeInteger(entry.updatedAt) || entry.updatedAt < 0)
      continue;
    const key =
      entry.type === 'movie' && entry.videoId === entry.metaId
        ? titleKey('movie', entry.metaId)
        : entry.type === 'series'
          ? episodeKey(entry.metaId, { id: entry.videoId })
          : undefined;
    if (!key) continue;
    if (
      entry.unmarkedAt !== undefined &&
      entry.unmarkedAt < entry.updatedAt &&
      entry.unmarkedAt >= 0 &&
      Number.isSafeInteger(entry.unmarkedAt)
    ) {
      events.push({ key, at: entry.unmarkedAt, watched: false });
    }
    if (entry.watched || isUnmarked(entry))
      events.push({ key, at: entry.updatedAt, watched: entry.watched });
  }
  return events;
}
export function reconcile(history: WatchEvent[], incoming: WatchEvent[]) {
  const latest = new Map<string, number>();
  history.forEach((event, index) => latest.set(event.key, index));
  let changed: WatchEvent[] | undefined;
  for (const event of incoming
    .slice()
    .sort((a, b) => a.at - b.at || Number(b.watched) - Number(a.watched))) {
    const index = latest.get(event.key);
    const before = index === undefined ? undefined : (changed ?? history)[index];
    if (
      before &&
      (before.at > event.at || (before.at === event.at && (!before.watched || event.watched)))
    )
      continue;
    changed ??= history.slice();
    // Advance the watermark even for a repeated state. An older, delayed
    // watch must not undo a newer unwatch. No extra event for a heartbeat.
    if (index !== undefined && before?.watched === event.watched) {
      changed[index] = event;
    } else {
      latest.set(event.key, changed.length);
      changed.push(event);
    }
  }
  if (!changed) return history;
  return changed
    .sort((a, b) => a.at - b.at || Number(b.watched) - Number(a.watched))
    .slice(-EVENT_LIMIT);
}
export const JOURNAL_KEY = 'trials/history/v1';
export function createJournal(storage: KeyValueStore) {
  let events: WatchEvent[] = [];
  let pending: WatchEvent[] = [];
  let loaded = false;
  let work = Promise.resolve();
  // Never replace a value we failed to read. If a write fails, retain the
  // transitions in memory and retry on the next progress change or refresh.
  function append(incoming: WatchEvent[], active = () => true) {
    const save = work.then(async () => {
      if (!active()) return;
      pending = reconcile(pending, incoming);
      if (!loaded) {
        const raw = await storage.get(JOURNAL_KEY);
        if (raw !== undefined && !Array.isArray(raw)) throw new Error('Unknown history version');
        const valid = readEvents(raw);
        if (Array.isArray(raw) && valid.length !== raw.length)
          throw new Error('Unreadable history');
        events = valid.sort((a, b) => a.at - b.at || Number(b.watched) - Number(a.watched));
        loaded = true;
      }
      if (!active()) return;
      const next = reconcile(events, pending);
      if (next !== events) await storage.set(JOURNAL_KEY, next);
      events = next;
      pending = [];
    });
    work = save.catch(() => undefined);
    return save;
  }
  return { append, get: () => events, load: () => append([]) };
}

// A conservative subtitle candidate uses a single full track in the requested
// language. Ambiguous, forced and commentary tracks never substitute for one.
export function nativeTrack<T extends { lang: string; forced?: boolean; commentary?: boolean }>(
  versions: readonly T[],
  language: string,
) {
  const wanted = languageKey(language);
  if (!wanted) return;
  const found = versions.filter(
    (v) => !v.forced && !v.commentary && languageKey(v.lang) === wanted,
  );
  return found.length === 1 ? found[0] : undefined;
}

export function compareIntro(marks: EpisodeMarks, learned?: { start: number; end: number }) {
  if (marks.noIntro || !learned) return 'unavailable';
  const intro = marks.segments.find((s) => s.kind === 'intro' && !s.learned);
  if (!intro) return 'unavailable';
  return Math.abs(learned.start - intro.start) <= 2 && Math.abs(learned.end - intro.end) <= 2
    ? 'match'
    : 'different';
}

// Read concurrently with the play, using the same clock as the learner.
// Only a guess made before this play is independent evidence.
export async function priorIntro(
  store: {
    load(): Promise<void>;
    get(id: string): { at: number; start: number; end: number } | undefined;
  },
  id: string,
  before: number,
) {
  try {
    await store.load();
    const guess = store.get(id);
    if (guess && guess.at < before) return { start: guess.start, end: guess.end };
  } catch {
    /* Optional comparison only. */
  }
  return undefined;
}

// A single late sample after the player's automatic switching interval.
// Abstain rather than grading any manual, remembered or unresolved choice.
export function automaticSample() {
  let used = false;
  return (
    decision: { auto: boolean; remembered?: boolean; language?: string },
    settled: boolean,
  ) => {
    if (
      used ||
      !decision.auto ||
      decision.remembered ||
      decision.language !== undefined ||
      !settled
    )
      return false;
    used = true;
    return true;
  };
}
