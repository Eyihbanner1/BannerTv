import { createStore, titleKey, traitsForStorage, type TitleTraits } from '@bannertv/core';
import { supportsResource, type MetaPreview } from '@bannertv/protocol';
import { useEffect } from 'react';
import { useScreenActive } from '../app/screen-slot';
import { addonClient, addonCollection } from './addons';
import { serviceStatus } from './api';
import { library } from './library';
import { progress } from './playback';
import { preferences } from './preferences';
import { activeProfile, isKidsProfile, profilePrefix, profileSwitcher } from './profiles';
import { titleMetadata, validTraits } from './recommendation-signals';
import { profileKv } from './storage';
import { appWhereabouts } from './sync-reload';
import {
  answer,
  missingCredits,
  personalTitles,
  titleTraits,
  type CachedTitle,
  type Target,
} from './title-backfill';
import { tmdbClient } from './tmdb';

const CACHE = 'title-credits-v1';
const WEEK = 7 * 86400000;
const BROWSE = ['home', 'library', 'search', 'discover', 'catalog', 'details', 'settings'];
const limits = { home: 16, search: 12 };
type Area = keyof typeof limits;
const visible = createStore<{ area: Area; items: readonly Target[] } | null>(null);

// Only short-lived suggestions have budgets. Library and history belong to the profile,
// even if no recommendation row is visible or the user never visits Library.
export function useTitleEnrichment(area: Area, enabled: boolean, items: readonly MetaPreview[]) {
  const active = useScreenActive();
  useEffect(() => {
    if (!active || !enabled || isKidsProfile()) return;
    const request = {
      area,
      items: items
        .slice(0, area === 'search' ? 4 : limits[area])
        .filter(
          (item) =>
            (item.type === 'movie' || item.type === 'series') &&
            !item.sport &&
            missingCredits(item),
        ),
    };
    visible.set(request);
    return () => {
      if (visible.get() === request) visible.set(null);
    };
  }, [active, enabled, area, items]);
}

function allowed(item: Target) {
  const providers = addonCollection
    .get()
    .addons.filter((a) => supportsResource(a.manifest, 'meta', item.type, item.id));
  return providers.length > 0 && providers.every((a) => !a.manifest.behaviorHints.adult);
}

function tmdbOn() {
  return preferences.get().tmdb && serviceStatus.get().tmdb;
}

function readCache(raw: unknown) {
  const result = new Map<string, CachedTitle>();
  if (Array.isArray(raw))
    for (const entry of raw) {
      if (!Array.isArray(entry)) continue;
      const [key, value] = entry as [unknown, CachedTitle | undefined];
      if (
        typeof key === 'string' &&
        value &&
        typeof value.tmdb === 'boolean' &&
        Number.isFinite(value.at) &&
        value.at <= Date.now() &&
        validTraits(value.traits)
      ) {
        result.set(key, { at: value.at, tmdb: value.tmdb, traits: traitsForStorage(value.traits) });
      }
    }
  return result;
}

/** One worker for the selected profile. Choosing a different profile reloads the app.
 * Keep compact results locally so short visits can finish even very long histories. */
export async function startTitleEnrichment() {
  await profilePrefix;
  if (!activeProfile() || isKidsProfile()) return;
  const [stored] = await Promise.all([
    profileKv.get(CACHE).catch(() => null),
    progress.load(),
    library.load(),
  ]);
  const profile = activeProfile();
  if (!profile || isKidsProfile()) return;
  const valid = () => activeProfile()?.id === profile.id && !isKidsProfile();
  const canRun = () =>
    valid() &&
    !profileSwitcher.get() &&
    !appWhereabouts.hidden() &&
    BROWSE.includes(appWhereabouts.screen()) &&
    addonCollection.get().ready;
  const cache = readCache(stored);
  const results = new Map<string, TitleTraits>();
  const counts = { home: 0, search: 0 };
  const asked = new Set<string>();
  const retryAfter = new Map<string, number>();
  let targets = new Map<string, Target>();
  let queue: Target[] = [];
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve();
  let changed = false;
  let dirty = false;
  let first = true;
  let refreshPending = false;

  function flush() {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (!valid()) return;
    if (changed) titleMetadata.set(new Map(results));
    if (dirty) {
      const snapshot = Array.from(cache);
      saving = saving
        .then(async () => {
          if (valid()) await profileKv.set(CACHE, snapshot);
        })
        .catch(() => undefined);
    }
    dirty = changed = false;
  }

  function publish() {
    changed = true;
    // Don't recalculate a long profile on every single background answer.
    if (results.size <= 6) flush();
    else if (flushTimer === undefined) flushTimer = setTimeout(flush, 3000);
  }

  function wake(delay = 450) {
    if (!running && timer === undefined && canRun())
      timer = setTimeout(() => {
        void run();
      }, delay);
  }

  function rebuild() {
    // Player progress is saved repeatedly. Do no scans or network work until browsing resumes.
    if (!canRun()) {
      refreshPending = true;
      return;
    }
    refreshPending = false;
    const next = personalTitles(progress.recent(), library.items());
    for (const [key, item] of next) if (!allowed(item)) next.delete(key);
    for (const key of targets.keys())
      if (!next.has(key)) {
        if (results.delete(key)) changed = true;
        retryAfter.delete(key);
      }
    targets = next;
    queue = [];
    for (const [key, record] of cache) {
      if (!targets.has(key) || (record.tmdb && !tmdbOn())) {
        cache.delete(key);
        results.delete(key);
        changed = dirty = true;
      }
    }
    const now = Date.now();
    for (const [key, item] of targets) {
      const record = cache.get(key);
      if (record && results.get(key) !== record.traits) {
        results.set(key, record.traits);
        changed = true;
      }
      if (
        !record ||
        now - record.at >= WEEK ||
        (!record.tmdb && tmdbOn() && /^tt\d+$/.test(item.id) && missingCredits(record.traits))
      ) {
        if ((retryAfter.get(key) ?? 0) <= now) queue.push(item);
      }
    }
    if (changed || dirty) flush();
    wake();
  }

  function take() {
    if (first && queue.length) {
      first = false;
      return { item: queue.shift()!, personal: true };
    }
    const demand = visible.get();
    if (demand && counts[demand.area] < limits[demand.area]) {
      for (const item of demand.items) {
        const key = titleKey(item);
        if (asked.has(key) || targets.has(key) || !allowed(item)) continue;
        asked.add(key);
        counts[demand.area]++;
        return { item, personal: false };
      }
    }
    const item = queue.shift();
    return item && { item, personal: true };
  }

  async function load(item: Target, personal: boolean) {
    const key = titleKey(item);
    const current = () => valid() && allowed(item) && (!personal || targets.has(key));
    const meta = await answer(addonClient.meta(item.type, item.id));
    if (!current()) return;
    if (meta && (meta.type !== item.type || meta.id !== item.id || meta.sport)) {
      retryAfter.set(key, Date.now() + WEEK);
      return;
    }
    const tmdb = personal && tmdbOn() && /^tt\d+$/.test(item.id) && (!meta || missingCredits(meta));
    if (tmdb && !canRun()) {
      queue.unshift(item);
      return;
    }
    const extra = tmdb ? await answer(tmdbClient.details(item.type, item.id)) : undefined;
    if (!current() || (tmdb && !tmdbOn())) return;
    const traits = titleTraits(meta, extra);
    if (!meta || (tmdb && extra === undefined)) retryAfter.set(key, Date.now() + 120000);
    else retryAfter.delete(key);
    if (!meta && !extra) return;
    results.set(key, traits);
    if (personal) {
      // A failed request is retried, never marked complete for a week.
      if (!retryAfter.has(key)) {
        cache.set(key, { traits, at: Date.now(), tmdb });
        dirty = true;
      }
      queue = queue.filter((t) => titleKey(t) !== key);
    }
    publish();
  }

  async function run() {
    timer = undefined;
    if (!canRun() || running) return;
    const job = take();
    if (!job) {
      flush();
      return;
    }
    running = true;
    try {
      await load(job.item, job.personal);
    } catch {
      if (job.personal) retryAfter.set(titleKey(job.item), Date.now() + 120000);
    } finally {
      running = false;
      wake(job.personal ? 750 : 250);
    }
  }

  appWhereabouts.subscribe(() => {
    if (!canRun()) flush();
    else if (refreshPending) rebuild();
    else wake();
  });
  visible.subscribe(() => wake());
  progress.subscribe(rebuild);
  library.subscribe(rebuild);
  addonCollection.subscribe(rebuild);
  serviceStatus.subscribe(rebuild);
  preferences.subscribe(rebuild);
  setInterval(() => {
    if (!canRun()) return;
    for (const [key, until] of retryAfter) if (until <= Date.now()) retryAfter.delete(key);
    rebuild();
  }, 60000);
  rebuild();
}
