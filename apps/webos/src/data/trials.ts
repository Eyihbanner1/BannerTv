import {
  createPersisted,
  createStore,
  type EpisodeMarks,
  type KeyValueStore,
  type ProgressStore,
  type TmdbDetails,
} from '@bannertv/core';
import type { MetaPreview, MetaDetail } from '@bannertv/protocol';
import {
  compareIntro,
  createJournal,
  createLocalCatalogue,
  episodeKey,
  nativeTrack,
  titleKey,
  watchEvents,
} from './alternatives';

export const TRIALS = {
  history: 'Watch history',
  identity: 'Episode IDs',
  catalog: 'Local catalogue',
  metadata: 'Cast & artwork',
  subtitles: 'Built-in subtitles',
  intro: 'Learned intros',
} as const;
export type Trial = keyof typeof TRIALS;
export const trialNames = Object.keys(TRIALS) as Trial[];
const disabledKey = 'trials/disabled/v1';

// A successful IndexedDB put can still be rolled back when the transaction
// commits. A new read must see the chosen flags before we clear a warning.
async function saveChoices(storage: KeyValueStore, key: string, value: unknown) {
  await storage.set(key, value);
  const saved = await storage.get(key);
  if (JSON.stringify(saved) !== JSON.stringify(value)) throw Error('Comparison settings not saved');
}

type Comparison = 'match' | 'different' | 'unavailable';
type Count = Record<Comparison, number>;
const zero = (): Count => ({ match: 0, different: 0, unavailable: 0 });
const initial = () => ({
  enabled: [] as Trial[],
  ready: false,
  events: 0,
  historyError: false,
  flagsError: false,
  counts: {} as Partial<Record<Trial, Count>>,
});

// A one-way observer. No trial has a handle to a request, a stream or a write
// to the live account. Switching profile reloads the app and drops the index.
export function createTrials() {
  const state = createStore(initial());
  const catalogue = createLocalCatalogue();
  // Pair by exact title ID, regardless of which provider answers first.
  // Never use a previous details response to grade a catalogue search.
  type Evidence = { cast: string[]; logo: boolean; backdrop: boolean };
  const metadataIndex = new Map<string, Evidence>();
  const waiting = new Map<string, { data: Evidence; timer: ReturnType<typeof setTimeout> }>();
  function forget(key: string) {
    const prior = waiting.get(key);
    if (prior) clearTimeout(prior.timer);
    waiting.delete(key);
  }
  const generations = new Map<Trial, number>();
  const on = (name: Trial) => state.get().enabled.includes(name);
  function compare(name: Trial, comparison: Comparison) {
    const before = state.get();
    const count = { ...(before.counts[name] ?? zero()) };
    count[comparison]++;
    state.set({ ...before, counts: { ...before.counts, [name]: count } });
  }
  // All provider callbacks are synchronous. Keep trial work out of their error
  // and return paths, even if a future trial cannot interpret a new response.
  function later(name: Trial, run: () => void) {
    if (!on(name)) return;
    const version = generations.get(name);
    void Promise.resolve()
      .then(() => {
        if (on(name) && version === generations.get(name)) run();
      })
      .catch(() => {
        if (on(name) && version === generations.get(name)) compare(name, 'unavailable');
      });
  }
  let toggle: (name: Trial) => void = () => undefined;
  let refresh: () => void = () => undefined;
  let started = false;
  let session = 0;
  let unsubscribe: (() => void) | undefined;
  function stop() {
    session++;
    started = false;
    unsubscribe?.();
    unsubscribe = undefined;
    toggle = () => undefined;
    refresh = () => undefined;
    for (const name of trialNames) generations.set(name, (generations.get(name) ?? 0) + 1);
    catalogue.clear();
    metadataIndex.clear();
    for (const key of waiting.keys()) forget(key);
    state.set(initial());
  }
  async function start(storage: KeyValueStore, progress: ProgressStore, kids: () => boolean) {
    if (started) return;
    started = true;
    const launch = session;
    let readable = false;
    let previous: Trial[] = [];
    let disabled: Trial[] = [];
    const flags = createPersisted<Trial[]>({
      storage: {
        async get(key) {
          const saved = await storage.get(key);
          if (Array.isArray(saved) && !kids()) {
            previous = trialNames.filter((name) => saved.includes(name));
            const blocked = await storage.get(disabledKey);
            if (blocked !== undefined && !Array.isArray(blocked))
              throw Error('Unreadable comparison settings');
            disabled = trialNames.filter((name) => blocked?.includes(name));
          }
          readable = saved === undefined || Array.isArray(saved);
          return saved;
        },
        async set(key, value) {
          const selected = trialNames.filter(
            (name) => Array.isArray(value) && value.includes(name),
          );
          try {
            await saveChoices(storage, key, value);
            previous = selected;
            if (disabled.length) {
              await saveChoices(storage, disabledKey, []);
              disabled = [];
            }
          } catch {
            // If the main preference write failed, a second profile-local key
            // can veto a stale opt-in. It can never turn a comparison on.
            disabled = trialNames.filter(
              (name) =>
                disabled.includes(name) || (previous.includes(name) && !selected.includes(name)),
            );
            // If readback failed, either snapshot could have committed.
            previous = trialNames.filter(
              (name) => previous.includes(name) || selected.includes(name),
            );
            if (disabled.length) {
              try {
                await saveChoices(storage, disabledKey, disabled);
              } catch {
                // Both writes failed. The screen must still warn before restart.
              }
            }
            if (launch === session) state.set({ ...state.get(), flagsError: true });
            return;
          }
          if (launch === session) state.set({ ...state.get(), flagsError: false });
        },
      },
      key: 'trials/enabled/v1',
      initial: [],
      read: (value) =>
        trialNames.filter(
          (name) => Array.isArray(value) && value.includes(name) && !disabled.includes(name),
        ),
    });
    await flags.load();
    if (launch !== session || kids()) return;
    if (!readable) {
      state.set({ ...state.get(), flagsError: true });
      return;
    }
    if (disabled.length) state.set({ ...state.get(), flagsError: true });
    const journal = createJournal(storage);
    const mirror = () => {
      const version = generations.get('history');
      const active = () =>
        launch === session && on('history') && version === generations.get('history') && !kids();
      if (!active()) return;
      try {
        void journal
          .append(watchEvents(progress.recent()), active)
          .then(() => {
            if (active())
              state.set({ ...state.get(), events: journal.get().length, historyError: false });
          })
          .catch(() => {
            if (active()) state.set({ ...state.get(), historyError: true });
          });
      } catch {
        if (active()) state.set({ ...state.get(), historyError: true });
      }
    };
    refresh = mirror;
    function apply() {
      if (launch !== session) return;
      const enabled = flags.get();
      for (const name of trialNames) {
        if (enabled.includes(name) !== on(name))
          generations.set(name, (generations.get(name) ?? 0) + 1);
      }
      state.set({ ...state.get(), enabled, ready: true });
      if (!on('catalog')) catalogue.clear();
      if (!on('metadata')) {
        metadataIndex.clear();
        for (const key of waiting.keys()) forget(key);
      }
      if (on('history') && !unsubscribe) {
        unsubscribe = progress.subscribe(mirror);
        void progress
          .load()
          .then(mirror)
          .catch(() => {
            if (launch === session && on('history'))
              state.set({ ...state.get(), historyError: true });
          });
      } else if (!on('history') && unsubscribe) {
        unsubscribe();
        unsubscribe = undefined;
      }
    }
    const refreshHistory = refresh;
    refresh = () => {
      // Reuse the serialized writer. Never replay an older toggle over a newer choice.
      if (state.get().flagsError) void flags.updateNow((list) => list.slice());
      refreshHistory();
    };
    toggle = (name) =>
      void flags.updateNow((list) =>
        list.includes(name) ? list.filter((item) => item !== name) : list.concat(name),
      );
    flags.subscribe(apply);
    apply();
  }
  function catalog(items: readonly MetaPreview[]) {
    later('catalog', () => {
      for (const item of items) catalogue.index(item);
    });
  }
  function title(
    id: string,
    item: MetaDetail,
    requestedType: string = item.type,
    videoIds?: () => string[],
  ) {
    if (on('identity'))
      later('identity', () => {
        if (item.id !== id || item.type !== requestedType || !titleKey(item.type, id)) {
          compare('identity', 'different');
          return;
        }
        if (item.type !== 'series') return;
        const ids = videoIds ? videoIds() : item.videos.map((video) => video.id);
        const parsed = new Map(item.videos.map((video) => [video.id, video] as const));
        const occurrences = new Map<string, number>();
        for (const id of ids) occurrences.set(id, (occurrences.get(id) ?? 0) + 1);
        const before = state.get();
        const count = { ...(before.counts.identity ?? zero()) };
        for (const videoId of ids) {
          const video = parsed.get(videoId);
          const key = video && episodeKey(id, video);
          count[!key || occurrences.get(videoId) !== 1 ? 'different' : 'match']++;
        }
        state.set({ ...before, counts: { ...before.counts, identity: count } });
      });
    if (item.id !== id || item.type !== requestedType) return;
    if (on('catalog'))
      later('catalog', () => {
        const matches = catalogue
          .search(item.name)
          .find((candidate) => candidate.key === titleKey(item.type, id));
        compare(
          'catalog',
          matches ? 'match' : catalogue.get(item.type, id) ? 'different' : 'unavailable',
        );
      });
    later('metadata', () => {
      const key = titleKey(item.type, id);
      if (!key) return;
      const local = {
        cast: item.cast.slice(0, 12).map((name) => name.trim().toLowerCase()),
        logo: !!item.logo,
        backdrop: !!item.background,
      };
      metadataIndex.delete(key);
      metadataIndex.set(key, local);
      if (metadataIndex.size > 600) metadataIndex.delete(metadataIndex.keys().next().value!);
      const pending = waiting.get(key);
      if (pending) {
        forget(key);
        grade(local, pending.data);
      }
    });
  }
  function grade(local: Evidence, reference: Evidence) {
    const cast = reference.cast.every((person) => local.cast.includes(person));
    const art = (!reference.logo || local.logo) && (!reference.backdrop || local.backdrop);
    compare('metadata', cast && art ? 'match' : 'different');
  }
  function metadata(type: string, id: string, details: TmdbDetails) {
    later('metadata', () => {
      const key = titleKey(type, id);
      if (!key || !details.cast.length || details.kind !== (type === 'series' ? 'tv' : 'movie')) {
        compare('metadata', 'unavailable');
        return;
      }
      const data = {
        cast: details.cast.slice(0, 3).map((person) => person.name.trim().toLowerCase()),
        logo: !!details.logoPath,
        backdrop: !!details.backdropPath,
      };
      const item = metadataIndex.get(key);
      if (item) return grade(item, data);
      if (waiting.has(key)) return;
      if (waiting.size >= 32) {
        forget(waiting.keys().next().value!);
        compare('metadata', 'unavailable');
      }
      const timer = setTimeout(() => {
        if (waiting.get(key)?.timer !== timer) return;
        waiting.delete(key);
        if (on('metadata')) compare('metadata', 'unavailable');
      }, 30000);
      waiting.set(key, { data, timer });
    });
  }
  function subtitles(
    tracks: readonly { lang: string; id: string; forced?: boolean; commentary?: boolean }[],
    language: string,
    selected?: string,
  ) {
    later('subtitles', () => {
      const choice = nativeTrack(tracks, language);
      compare(
        'subtitles',
        choice ? (choice.id === selected ? 'match' : 'different') : 'unavailable',
      );
    });
  }
  function intro(marks: EpisodeMarks, learned?: { start: number; end: number }) {
    later('intro', () => compare('intro', compareIntro(marks, learned)));
  }
  return {
    get: state.get,
    subscribe: state.subscribe,
    on,
    capture(name: Trial) {
      const version = generations.get(name);
      return () => on(name) && version === generations.get(name);
    },
    start,
    stop,
    toggle: (name: Trial) => toggle(name),
    refresh: () => refresh(),
    catalog,
    title,
    metadata,
    subtitles,
    intro,
  };
}
export const trials = createTrials();
