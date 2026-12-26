import { createStore, recommendationScore, type WatchTaste } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { API_SERVICE, serviceStatus } from './api';
import { isKidsProfile } from './profiles';
import { profileKv } from './storage';

export const platforms = {
  netflix: 'Netflix',
  prime: 'Prime Video',
  max: 'HBO Max',
  disney: 'Disney+',
  apple: 'Apple TV+',
  paramount: 'Paramount+',
};
export type Platform = keyof typeof platforms;
export const keys = Object.keys(platforms) as Platform[];
export const countries =
  'US GB CA AU NZ IE FR DE ES IT NL BE SE NO DK FI PL PT IN JP KR BR MX ZA NG GH KE AE PH SG MY ID TR AT CH AR CO CL TH HK TW'.split(
    ' ',
  );
export const countriesLabel =
  'United States|United Kingdom|Canada|Australia|New Zealand|Ireland|France|Germany|Spain|Italy|Netherlands|Belgium|Sweden|Norway|Denmark|Finland|Poland|Portugal|India|Japan|South Korea|Brazil|Mexico|South Africa|Nigeria|Ghana|Kenya|UAE|Philippines|Singapore|Malaysia|Indonesia|Türkiye|Austria|Switzerland|Argentina|Colombia|Chile|Thailand|Hong Kong|Taiwan'.split(
    '|',
  );
export type Mode =
  | 'trending'
  | 'popular'
  | 'new'
  | 'soon'
  | 'returning'
  | 'leaving'
  | 'network'
  | 'mine'
  | 'picks'
  | 'arrivals';
export type Kind = 'movie' | 'series';
export interface Release extends MetaPreview {
  released?: string;
  platforms: Platform[];
  rating?: number;
  eventPlatform?: Platform;
  season?: number;
  episode?: number;
  note?: string;
}
export interface Selection {
  mode: Mode;
  type: Kind;
  services: Platform[];
  sort: string;
  genre: string;
  year: string;
  min: string;
  period: string;
  hide: boolean;
}
export interface Reply {
  items: Release[];
  more: boolean;
  partial?: boolean;
  unconfigured?: boolean;
}
export function localDay(now = new Date()) {
  return [
    now.getFullYear(),
    ('0' + (now.getMonth() + 1)).slice(-2),
    ('0' + now.getDate()).slice(-2),
  ].join('-');
}
export function initial(mode: Mode): Selection {
  return {
    mode,
    type: 'movie',
    services: [],
    sort: mode === 'soon' || mode === 'new' ? 'highlights' : 'popular',
    genre: '',
    year: '',
    min: '0',
    period: '30',
    hide: false,
  };
}
/** Keep both interfaces on the same filters as the service query. */
export function releaseModes(upcoming: boolean, s: Selection): Mode[] {
  const modes: Mode[] = upcoming
    ? ['soon', 'new', 'returning', 'mine', 'arrivals', 'leaving', 'picks']
    : ['trending', 'popular', 'picks', 'new', 'soon', 'returning', 'leaving'];
  if (s.services.length && s.mode !== 'mine') modes.push('network');
  return modes;
}
export function releaseSelection(s: Selection, patch: Partial<Selection>): Selection {
  const selection = { ...s, ...patch };
  if (
    (selection.mode === 'network' && !selection.services.length) ||
    (selection.mode === 'trending' &&
      (selection.services.length ||
        selection.genre ||
        selection.year ||
        selection.min !== '0' ||
        selection.sort !== 'popular'))
  )
    selection.mode = 'popular';
  return selection;
}
export function switchMode(s: Selection, mode: Mode): Selection {
  return {
    ...initial(mode),
    type: mode === 'network' || mode === 'returning' ? 'series' : s.type,
    period: s.period,
    services: mode === 'mine' ? [] : s.services,
  };
}
export function requestPath(s: Selection, country: string, page: number, date: string) {
  let mode = s.mode;
  if (
    mode === 'picks' ||
    (mode === 'trending' &&
      (s.services.length || s.year || s.genre || s.min !== '0' || s.sort !== 'popular'))
  )
    mode = 'popular';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries({
    mode,
    country,
    type: s.type,
    period: s.period,
    genre: s.genre,
    sort: s.sort === 'personal' || s.sort === 'highlights' ? 'popular' : s.sort,
    services: s.services.slice().sort().join(','),
    year: s.year,
    min: s.min,
    date,
    page: String(page),
  }))
    if (v) params.set(k, v);
  return '/releases?' + params.toString();
}

export function releaseKey(x: Release) {
  return [x.type, x.id, x.released, x.season, x.episode, x.eventPlatform].join('/');
}
export function order(
  items: readonly Release[],
  s: Selection,
  taste: WatchTaste | null,
  seen: (id: string) => boolean,
) {
  const personal = s.mode === 'picks' || s.sort === 'personal';
  const scores = new Map<Release, number>();
  const out = items.filter((item) => {
    if (
      (s.hide || s.mode === 'picks') &&
      (seen(item.id) || taste?.seen.has(item.type + ':' + item.id))
    )
      return false;
    if (personal && taste) {
      const score = recommendationScore(item, taste);
      if (score < 0) return false;
      scores.set(item, score);
    }
    return true;
  });
  if (personal) out.sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0));
  else if (s.sort === 'rating') out.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  // For Highlights, take a popular page within the selected date window,
  // then present its known titles in calendar order. Explicit date sorts
  // still page through the entire provider ranking by date.
  else if (s.sort === 'newest' || s.sort === 'soonest' || s.sort === 'highlights')
    out.sort(
      (a, b) =>
        (s.sort === 'newest' || (s.sort === 'highlights' && s.mode === 'new') ? -1 : 1) *
        (a.released ?? '').localeCompare(b.released ?? ''),
    );
  return out;
}
export function validCard(data: unknown): data is Release {
  if (!data || typeof data !== 'object') return false;
  const x = data as Release;
  return (
    typeof x.name === 'string' &&
    typeof x.id === 'string' &&
    (x.type === 'movie' || x.type === 'series') &&
    Array.isArray(x.platforms) &&
    x.platforms.every((k) => keys.includes(k)) &&
    Array.isArray(x.genres) &&
    Array.isArray(x.trailers) &&
    (!x.released || /^\d{4}-\d\d-\d\d$/.test(x.released))
  );
}

const memory = new Map<string, { at: number; data: Reply }>();
export function useReleasePage(path: string, active: boolean, retry: number) {
  const [state, set] = useState<{ path: string; data?: Reply; error?: boolean; pending?: boolean }>(
    { path: '' },
  );
  useEffect(() => {
    if (!active || !path || isKidsProfile()) return;
    const hit = memory.get(path);
    if (hit && Date.now() - hit.at < 20 * 60000) {
      const handle = window.setTimeout(() => set({ path, data: hit.data }), 0);
      return () => clearTimeout(handle);
    }
    const controller = new AbortController();
    let running = true;

    let timeout: number | undefined;
    // Ignore rapid changes while the viewer chooses several platforms.
    const timer = window.setTimeout(() => {
      set({ path, data: hit?.data, pending: true });
      timeout = window.setTimeout(() => controller.abort(), 30000);
      void fetch(API_SERVICE + path, { credentials: 'omit', signal: controller.signal })
        .then(async (result) => {
          if (!result.ok) throw Error('catalogue');
          const reply = (await result.json()) as Reply;
          if (!Array.isArray(reply.items) || !reply.items.every(validCard))
            throw Error('catalogue');
          if (!running) return;
          if (!reply.partial && !reply.unconfigured) {
            memory.set(path, { data: reply, at: Date.now() });
            if (memory.size > 22) memory.delete(memory.keys().next().value!);
          }
          set({ path, data: reply });
        })
        .catch(() => {
          if (running) set({ path, data: hit?.data, error: true });
        })
        .finally(() => clearTimeout(timeout));
    }, 250);
    return () => {
      running = false;
      clearTimeout(timer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [path, active, retry]);
  return state.path === path ? state : { path, pending: true };
}

type Saved = { country: string; reminders: Release[]; notified: string[] };
const region =
  typeof navigator === 'undefined'
    ? ''
    : (navigator.language?.split('-').pop()?.toUpperCase() ?? '');
const defaults: Saved = {
  country: countries.includes(region) ? region : 'GB',
  reminders: [],
  notified: [],
};
const state = createStore(defaults);
const STORE = 'release-reminders-v1';
let read: Promise<void> | undefined;
function load() {
  if (!read)
    read = profileKv
      .get(STORE)
      .then((raw) => {
        if (!raw || typeof raw !== 'object') return;
        const data = raw as Saved;
        state.set({
          country: countries.includes(data.country) ? data.country : defaults.country,
          reminders: Array.isArray(data.reminders)
            ? data.reminders.filter(validCard).slice(0, 100)
            : [],
          notified: Array.isArray(data.notified)
            ? data.notified.filter((x) => typeof x === 'string').slice(-100)
            : [],
        });
      })
      .catch(() => undefined);
  return read;
}
let saves = Promise.resolve();
export function changeSaved(update: (current: Saved) => Saved) {
  const job = saves.then(async () => {
    await load();
    const saved = update(state.get());
    await profileKv.set(STORE, saved);
    state.set(saved);
  });
  saves = job.catch(() => undefined);
  return job;
}
export function useReleasesEnabled() {
  const enabled = useSyncExternalStore(
    serviceStatus.subscribe,
    () => serviceStatus.get().releases === true,
  );
  return enabled && !isKidsProfile();
}
export function useReleaseSettings() {
  const current = useSyncExternalStore(state.subscribe, state.get);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!isKidsProfile()) void load().then(() => setLoaded(true));
  }, []);
  return { ...current, loaded };
}
export function remind(item: Release) {
  const key = releaseKey(item);
  return changeSaved((s) => {
    const remove = s.reminders.some((x) => releaseKey(x) === key);
    if (!remove && s.reminders.length >= 100) throw Error('full');
    return {
      ...s,
      reminders: remove ? s.reminders.filter((x) => releaseKey(x) !== key) : [item, ...s.reminders],
      notified: s.notified.filter((x) => x !== key),
    };
  });
}
