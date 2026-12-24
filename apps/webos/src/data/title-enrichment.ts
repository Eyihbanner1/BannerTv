import { isUnmarked, titleKey, traitsForStorage } from '@bannertv/core';
import { supportsResource, type MetaPreview } from '@bannertv/protocol';
import { useEffect } from 'react';
import { useScreenActive } from '../app/screen-slot';
import { addonClient, addonCollection } from './addons';
import { progress } from './playback';
import { activeProfileId, isKidsProfile } from './profiles';
import { titleMetadata } from './recommendation-signals';

type Target = Pick<MetaPreview, 'type' | 'id' | 'cast' | 'directors' | 'sport'>;
const limits = { history: 6, home: 16, library: 16, search: 12 };
type Area = keyof typeof limits;
const counts = { history: 0, home: 0, library: 0, search: 0 };
const asked = new Set<string>();
const empty: readonly Target[] = [];

function recentTitles(): Target[] {
  const result: Target[] = [];
  const seen = new Set<string>();
  for (const entry of progress.recent()) {
    if (
      entry.continueRow === false ||
      isUnmarked(entry) ||
      (!entry.watched && entry.position < 300)
    )
      continue;
    const item = { type: entry.type, id: entry.metaId };
    const key = titleKey(item);
    if (seen.has(key) || !eligible(item)) continue;
    result.push(item);
    seen.add(key);
    if (result.length === limits.history) break;
  }
  return result;
}
function eligible(item: Target) {
  return (
    (item.type === 'movie' || item.type === 'series') &&
    !item.sport &&
    (!item.cast?.length || !item.directors?.length)
  );
}

// Use the configured Details query, including its cache and request limiter. Avoid sending
// speculative lookups to adult sources or asking for a title through a disabled addon.
function allowed(item: Target) {
  const providers = addonCollection
    .get()
    .addons.filter((a) => supportsResource(a.manifest, 'meta', item.type, item.id));
  return providers.length > 0 && providers.every((a) => !a.manifest.behaviorHints.adult);
}

// An initiated lookup belongs to this profile, not to the current array of posters.
// Screen changes cancel queued work. A late response still fills the session cache.
let pending: Promise<void> | undefined;
function loadOne(item: Target, key: string, valid: () => boolean): Promise<void> {
  return new Promise<void>((resolve) => {
    const query = addonClient.meta(item.type, item.id);
    let settled = false;
    function done() {
      if (settled) return;
      const state = query.get();
      if (state.status !== 'error' && !state.data) return;
      settled = true;
      off();
      const meta = state.data;
      if (valid() && meta && meta.id === item.id && meta.type === item.type && !meta.sport) {
        const traits = traitsForStorage(meta);
        titleMetadata.set((previous) => new Map(previous).set(key, traits));
      }
      resolve();
    }
    const off = query.subscribe(done);
    query.load();
    done();
  });
}

/** Background work only while the current screen is visible, one title at a time.
 * The session budgets cover failures too. No extra history, search or credentials store. */
export function useTitleEnrichment(
  area: Exclude<Area, 'history'>,
  enabled: boolean,
  items: readonly Target[] = empty,
) {
  const active = useScreenActive();
  useEffect(() => {
    const profile = activeProfileId.get();
    if (!enabled || !active || !profile || isKidsProfile()) return;
    const targets: { item: Target; area: Area }[] = recentTitles().map((item) => ({
      item,
      area: 'history',
    }));
    for (const item of items.slice(0, area === 'search' ? 4 : limits[area])) {
      if (eligible(item)) targets.push({ item, area });
    }
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const valid = () => activeProfileId.get() === profile && !isKidsProfile();
    function next() {
      if (stopped || !valid()) return;
      if (pending) {
        void pending.then(next);
        return;
      }
      while (targets.length) {
        const { item, area: group } = targets.shift()!;
        const key = titleKey(item);
        if (counts[group] >= limits[group] || asked.has(key) || !allowed(item)) continue;
        counts[group]++;
        asked.add(key);
        pending = loadOne(item, key, valid)
          .catch(() => undefined)
          .then(() => {
            pending = undefined;
            if (!stopped) timer = setTimeout(next, 250);
          });
        return;
      }
    }
    timer = setTimeout(next, area === 'search' ? 700 : 450);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [area, enabled, active, items]);
}
