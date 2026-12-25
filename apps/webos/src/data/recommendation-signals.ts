import {
  buildWatchTaste,
  createStore,
  profileKeyPrefix,
  titleKey,
  traitsForStorage,
  type Preference,
  type Viewing,
  type TitleTraits,
  type TitleMetadata,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { activeProfile, isKidsProfile, profilePrefix, profiles } from './profiles';
import { profileKv, storage } from './storage';
import { playedVideos, progress } from './playback';

type LocalHistory = { preferences: Preference[]; views: Viewing[] };
type State = LocalHistory & { ready: boolean; sharing: boolean; neighbours: string[][] };
const PRIVATE = 'recommendations-v1';
const SHARED = 'recommendation-genres-v1';
const EMPTY: State = { preferences: [], views: [], ready: false, sharing: false, neighbours: [] };
export const signals = createStore<State>(EMPTY);
// In-memory view of this profile's cached title traits and this session's browse results.
export const titleMetadata = createStore<TitleMetadata>(new Map());
let loading: Promise<void> | undefined;
let saving = Promise.resolve();
const textList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((s) => typeof s === 'string');
export function validTraits(v: TitleTraits) {
  return (
    !!v &&
    typeof v === 'object' &&
    [v.name, v.description, v.country].every((s) => s === undefined || typeof s === 'string') &&
    [v.cast, v.genres, v.keywords, v.directors].every((x) => x === undefined || textList(x))
  );
}
function readHistory(raw: unknown): LocalHistory {
  const data = raw as Partial<LocalHistory> | null;
  return {
    preferences: Array.isArray(data?.preferences)
      ? data.preferences
          .filter(
            (p) =>
              p &&
              typeof p.key === 'string' &&
              validTraits(p.traits) &&
              (!p.reaction || p.reaction === 'like' || p.reaction === 'dislike'),
          )
          .slice(0, 240)
      : [],
    views: Array.isArray(data?.views)
      ? data.views
          .filter(
            (p) =>
              p &&
              typeof p.key === 'string' &&
              typeof p.videoId === 'string' &&
              [p.seconds, p.duration, p.at].every(Number.isFinite),
          )
          .slice(0, 160)
      : [],
  };
}

// Shared records contain only ordinary genre labels. Private history stays in its profile's key.
async function neighbours() {
  const who = activeProfile();
  if (!who || who.kids || who.pin) return [];
  const eligible = profiles.get().profiles.filter((p) => p.id !== who.id && !p.kids && !p.pin);
  const records = await Promise.all(
    eligible.map((p) => storage.kv.get(profileKeyPrefix(p.id) + SHARED).catch(() => null)),
  );
  return records.filter(textList).map((values) => values.slice(0, 6));
}
export function loadSignals() {
  return (loading ??= (async () => {
    await profilePrefix;
    if (isKidsProfile() || !activeProfile()) return;
    const [raw, shared] = await Promise.all([
      profileKv.get(PRIVATE).catch(() => null),
      profileKv.get(SHARED).catch(() => null),
    ]);
    const sharing = !activeProfile()?.pin && textList(shared);
    const related = sharing ? await neighbours() : [];
    signals.set({ ...readHistory(raw), ready: true, sharing, neighbours: related });
  })());
}
function persist(next: State) {
  signals.set(next);
  const { preferences, views } = next;
  saving = saving
    .then(async () => {
      await profileKv.set(PRIVATE, { preferences, views });
      if (next.sharing && !isKidsProfile() && !activeProfile()?.pin) await publishGenres(next);
    })
    .catch(() => undefined);
}
async function publishGenres(current: State) {
  await Promise.all([progress.load(), playedVideos.load()]);
  const taste = buildWatchTaste(progress.recent(), playedVideos.get, {
    preferences: current.preferences,
    views: current.views,
  });
  await profileKv.set(SHARED, taste.genres.slice(0, 6));
}

export async function shareGenres(on: boolean) {
  await loadSignals();
  if (!activeProfile() || isKidsProfile() || activeProfile()?.pin) return false;
  const related = on ? await neighbours() : [];
  const next = { ...signals.get(), sharing: on, neighbours: related };
  const job = saving.then(() => (on ? publishGenres(next) : profileKv.set(SHARED, null)));
  saving = job.catch(() => undefined);
  try {
    await job;
    signals.set((old) => ({ ...old, sharing: on, neighbours: related }));
    return true;
  } catch {
    return false;
  }
}

function updatePreference(
  key: string,
  update: (old: Preference | undefined) => Preference | undefined,
) {
  if (!signals.get().ready) {
    void loadSignals().then(() => {
      if (signals.get().ready) updatePreference(key, update);
    });
    return;
  }
  if (isKidsProfile()) return;
  const old = signals.get();
  const previous = old.preferences.find((p) => p.key === key);
  const result = update(previous);
  if (result === previous) return;
  const rows = old.preferences.filter((p) => p.key !== key);
  if (result) rows.unshift(result);
  // A long browse should not evict deliberate ratings.
  const preferences = rows
    .filter((p) => p.reaction)
    .slice(0, 120)
    .concat(rows.filter((p) => !p.reaction).slice(0, 120));
  persist({ ...old, preferences });
}
export function rateTitle(item: MetaPreview, reaction: Preference['reaction']) {
  if (item.sport) return;
  const key = titleKey(item);
  updatePreference(key, () => ({ key, traits: traitsForStorage(item), reaction }));
}
export function rememberTraits(key: string, item: MetaPreview) {
  if (item.sport) return;
  updatePreference(key, (old) => ({
    key,
    ...old,
    traits: traitsForStorage(item),
    ignored: 0,
    lastIgnored: undefined,
  }));
}
export function passedOver(item: MetaPreview) {
  if (item.sport) return;
  const key = titleKey(item),
    now = Date.now();
  updatePreference(key, (old) =>
    old?.reaction || now - (old?.lastIgnored ?? 0) < 12 * 3600000
      ? old
      : {
          key,
          traits: old?.traits ?? {},
          ignored: Math.min((old?.ignored ?? 0) + 1, 5),
          lastIgnored: now,
        },
  );
}
export function openedSuggestion(item: MetaPreview) {
  const key = titleKey(item);
  updatePreference(key, (old) =>
    old?.ignored ? { ...old, ignored: 0, lastIgnored: undefined } : old,
  );
}
export async function recordViewing(play: Viewing) {
  if (play.seconds < 30 || isKidsProfile()) return;
  await loadSignals();
  const old = signals.get();
  if (old.ready) persist({ ...old, views: [play, ...old.views].slice(0, 160) });
}
