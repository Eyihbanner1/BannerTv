import { createProgressStore, memoryKeyValueStore, type ProgressEntry } from '@bannertv/core';
import { describe, expect, it, vi } from 'vitest';
import {
  compareIntro,
  automaticSample,
  priorIntro,
  createJournal,
  JOURNAL_KEY,
  createLocalCatalogue,
  episodeKey,
  nativeTrack,
  reconcile,
  titleKey,
  watchEvents,
} from './alternatives';
import { createTrials } from './trials';

const movie = { type: 'movie', metaId: 'tt42', videoId: 'tt42' };
const watched: ProgressEntry = {
  ...movie,
  duration: 100,
  position: 100,
  updatedAt: 100,
  watched: true,
};

describe('local comparisons', () => {
  it('abstains for remembered, manual, provisional or repeated subtitle decisions', () => {
    const sample = automaticSample();
    expect(sample({ auto: true, remembered: true }, true)).toBe(false);
    expect(sample({ auto: false }, true)).toBe(false);
    expect(sample({ auto: true, language: 'en' }, true)).toBe(false);
    expect(sample({ auto: true }, false)).toBe(false);
    expect(sample({ auto: true }, true)).toBe(true);
    expect(sample({ auto: true }, true)).toBe(false);
  });
  it('reads the pre-play guess only after startup and rejects guesses learned during this play', async () => {
    let resolve!: () => void;
    const loaded = new Promise<void>((done) => {
      resolve = done;
    });
    const guess = { start: 3, end: 66, at: 30 };
    const source = { load: () => loaded, get: vi.fn(() => guess) };
    const before = priorIntro(source, 'tt1', 35);
    expect(source.get).not.toHaveBeenCalled();
    resolve();
    const sample = await before;
    guess.end = 81;
    expect(sample).toEqual({ start: 3, end: 66 });
    expect(await priorIntro(source, 'tt1', 20)).toBeUndefined();
  });
  it('rejects every occurrence of a duplicated video identifier, including the first', async () => {
    const kv = memoryKeyValueStore();
    const trial = createTrials();
    await trial.start(kv, createProgressStore({ storage: kv }), () => false);
    trial.toggle('identity');
    trial.title('tt1', {
      id: 'tt1',
      type: 'series',
      name: 'Example',
      posterShape: 'poster',
      genres: [],
      trailers: [],
      cast: [],
      directors: [],
      writers: [],
      links: [],
      behaviorHints: { hasScheduledVideos: false },
      videos: [
        { id: 'tt1:1:1', title: 'One' },
        { id: 'tt1:1:1', title: 'Other edit', episode: 2 },
        { id: 'tt1:1:2', title: 'Two' },
      ],
    });
    await Promise.resolve();
    expect(trial.get().counts.identity).toMatchObject({ match: 1, different: 2 });
  });
  it('advances the latest timestamp without inventing a second unwatch or accepting a stale watch', () => {
    const at = (at: number, watched: boolean) => ({ key: 'movie/tt42', at, watched });
    let history = reconcile([], [at(100, true), at(200, false)]);
    history = reconcile(history, [at(400, false)]);
    expect(reconcile(history, [at(300, true)])).toEqual([at(100, true), at(400, false)]);
    expect(reconcile(history, [at(400, true)])).toBe(history);
    expect(reconcile(history, [at(500, true), at(600, true)])).toEqual([...history, at(600, true)]);
  });
  it('preserves the prior journal across read and write failures, restart and rollback', async () => {
    const kv = memoryKeyValueStore();
    const before = watchEvents([watched]);
    await kv.set(JOURNAL_KEY, before);
    const set = vi.fn(kv.set).mockRejectedValueOnce(Error('full'));
    const get = vi.fn(kv.get).mockRejectedValueOnce(Error('offline'));
    const journal = createJournal({ get, set });
    const changed = [{ key: 'movie/tt43', watched: true, at: 200 }];
    await expect(journal.append(changed)).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
    await expect(journal.load()).rejects.toThrow();
    expect(await kv.get(JOURNAL_KEY)).toEqual(before);
    await journal.load();
    const reboot = createJournal(kv);
    await reboot.load();
    expect(reboot.get()).toEqual([...before, ...changed]);
    await kv.set(JOURNAL_KEY, { future: true });
    await expect(createJournal(kv).append(before)).rejects.toThrow();
    expect(await kv.get(JOURNAL_KEY)).toEqual({ future: true });
  });
  it('keeps metadata out of catalogue results and pairs either response order once', async () => {
    const kv = memoryKeyValueStore();
    const trial = createTrials();
    await trial.start(kv, createProgressStore({ storage: kv }), () => false);
    trial.toggle('catalog');
    trial.toggle('metadata');
    const item = {
      id: 'tt1',
      type: 'series',
      name: 'Series',
      posterShape: 'poster' as const,
      genres: [],
      videos: [],
      trailers: [],
      cast: ['One'],
      directors: [],
      writers: [],
      links: [],
      behaviorHints: { hasScheduledVideos: false },
    };
    const data = { kind: 'tv' as const, tmdbId: 44, cast: [{ name: 'One', character: 'One' }] };
    trial.metadata('series', 'tt1', data);
    trial.title('tt1', item);
    trial.title('tt2', { ...item, id: 'tt2' });
    trial.metadata('series', 'tt2', data);
    trial.title('tt1', item);
    await Promise.resolve();
    expect(trial.get().counts).toMatchObject({
      catalog: { match: 0, unavailable: 3 },
      metadata: { match: 2, unavailable: 0 },
    });
    trial.catalog([item]);
    trial.title('tt1', item);
    trial.metadata('series', 'tt1', { ...data, logoPath: '/logo.png' });
    await Promise.resolve();
    expect(trial.get().counts).toMatchObject({
      catalog: { match: 1 },
      metadata: { match: 2, different: 1 },
    });
    trial.metadata('series', 'tt3', data);
    await Promise.resolve();
    trial.toggle('metadata');
    trial.toggle('metadata');
    trial.title('tt3', { ...item, id: 'tt3' });
    await Promise.resolve();
    expect(trial.get().counts.metadata?.match).toBe(2);
    trial.catalog([{ ...item, id: 'tt4' }]);
    trial.toggle('catalog');
    trial.toggle('catalog');
    trial.title('tt4', { ...item, id: 'tt4' });
    await Promise.resolve();
    expect(trial.get().counts.catalog?.match).toBe(1);
  });
  it('bounds pending metadata and expires unanswered comparisons', async () => {
    vi.useFakeTimers();
    try {
      const kv = memoryKeyValueStore();
      const trial = createTrials();
      await trial.start(kv, createProgressStore({ storage: kv }), () => false);
      trial.toggle('metadata');
      for (let i = 0; i < 33; i++)
        trial.metadata('series', 'tt' + i, {
          kind: 'tv',
          tmdbId: 2,
          cast: [{ name: 'One', character: 'One' }],
        });
      await Promise.resolve();
      expect(trial.get().counts.metadata?.unavailable).toBe(1);
      vi.advanceTimersByTime(30000);
      expect(trial.get().counts.metadata?.unavailable).toBe(33);
    } finally {
      vi.useRealTimers();
    }
  });
  it('keeps the public identifier exact and abstains on conflicting episode data', () => {
    expect(titleKey('movie', 'tt003')).not.toEqual(titleKey('series', 'tt003'));
    expect(titleKey('series', 'tt3:1:1')).toBeUndefined();
    expect(episodeKey('tt003', { id: 'tt003:0:2', season: 0, episode: 2 })).toBe(
      'series/tt003/0/2',
    );
    expect(episodeKey('tt003', { id: 'tt003:1:2', episode: 3 })).toBeUndefined();
    expect(episodeKey('tt003', { id: 'tt039:1:2' })).toBeUndefined();
    expect(episodeKey('tt003', { id: 'anime:1' })).toBeUndefined();
  });
  it('separates remakes and types, keeps richer fields and bounds the catalogue', () => {
    const list = createLocalCatalogue(3);
    list.index({ type: 'movie', id: 'tt1', name: 'Example', cast: ['One'], description: 'Old' });
    list.index({ type: 'movie', id: 'tt2', name: 'Example' });
    list.index({ type: 'series', id: 'tt3', name: 'Another Example' });
    list.index({ type: 'movie', id: 'tt1', name: 'Example' });
    expect(list.search('  EXAMPLE ', 'movie')).toHaveLength(2);
    expect(list.search('another   example', 'series')).toHaveLength(1);
    expect(list.get('movie', 'tt1')).toMatchObject({ cast: ['One'], synopsis: 'Old' });
    list.index({ type: 'movie', id: 'tt4', name: 'More' });
    expect(list.get('movie', 'tt2')).toBeUndefined();
    list.clear();
    expect(list.search('Example')).toEqual([]);
  });
  it('imports known local transitions once, honours unwatch and does not import Trakt positions or opaque IDs', () => {
    const events = watchEvents([
      watched,
      { ...watched, videoId: 'https://secret' },
      { ...watched, metaId: 'tt111', videoId: 'tt111', from: 'trakt' },
    ]);
    expect(events).toEqual([{ key: 'movie/tt42', watched: true, at: 100 }]);
    expect(reconcile(events, events)).toBe(events);
    const undo = watchEvents([{ ...watched, watched: false, updatedAt: 120, unmarkedAt: 120 }]);
    const merged = reconcile(events, undo);
    expect(reconcile(merged, events)).toBe(merged);
    expect(
      reconcile(merged, watchEvents([{ ...watched, updatedAt: 130, unmarkedAt: 120 }])).map(
        (e) => e.watched,
      ),
    ).toEqual([true, false, true]);
    expect(reconcile(events, [{ ...events[0]!, watched: false }]).slice(-1)[0]?.watched).toBe(
      false,
    );
  });
  it('never starts history until enabled, retains it when progress rolls over and stops independently', async () => {
    const kv = memoryKeyValueStore();
    let time = 100;
    const progress = createProgressStore({ storage: kv, now: () => time++, maxEntries: 1 });
    await progress.load();
    progress.mark([movie], true);
    const trial = createTrials();
    await trial.start(kv, progress, () => false);
    expect(trial.get().enabled).toEqual([]);
    trial.toggle('history');
    await vi.waitFor(() => expect(trial.get().events).toBe(1));
    progress.mark([{ type: 'movie', metaId: 'tt111', videoId: 'tt111' }], true);
    await vi.waitFor(() => expect(trial.get().events).toBe(2));
    trial.toggle('history');
    progress.mark([movie], false);
    const journal = createJournal(kv);
    await journal.load();
    expect(journal.get().map((event) => event.key)).toEqual(['movie/tt42', 'movie/tt111']);
    expect(progress.recent()).toHaveLength(1);
    expect(progress.get('tt42')?.watched).toBe(false);
    const child = createTrials();
    await kv.set('trials/enabled/v1', ['history', 'catalog']);
    await child.start(kv, progress, () => true);
    child.toggle('history');
    expect(child.get().enabled).toEqual([]);
  });
  it('abstains on ambiguous, forced and commentary tracks or explicitly absent intros', () => {
    const full = { lang: 'eng', id: '1' };
    expect(nativeTrack([full], 'en')).toBe(full);
    expect(nativeTrack([full, { ...full, id: '2' }], 'en')).toBeUndefined();
    expect(
      nativeTrack(
        [
          { ...full, forced: true },
          { ...full, commentary: true },
        ],
        'en',
      ),
    ).toBeUndefined();
    const learned = { start: 10, end: 75 };
    expect(compareIntro({ segments: [], noIntro: true }, learned)).toBe('unavailable');
    expect(compareIntro({ segments: [{ kind: 'intro', start: 9, end: 76 }] }, learned)).toBe(
      'match',
    );
    expect(compareIntro({ segments: [{ kind: 'intro', start: 10, end: 79 }] }, learned)).toBe(
      'different',
    );
  });
  it('compares existing data without network calls or writing back candidates', async () => {
    const kv = memoryKeyValueStore();
    const trial = createTrials();
    await trial.start(kv, createProgressStore({ storage: kv }), () => false);
    const item = {
      id: 'tt1',
      name: 'Example',
      type: 'series',
      posterShape: 'poster' as const,
      cast: ['One'],
      genres: [],
      trailers: [],
      directors: [],
      writers: [],
      links: [],
      behaviorHints: { hasScheduledVideos: false },
      videos: [{ title: 'Pilot', id: 'tt1:1:1' }],
    };
    for (const flag of ['catalog', 'metadata', 'identity', 'intro', 'subtitles'] as const)
      trial.toggle(flag);
    trial.catalog([item]);
    trial.title('tt1', item);
    trial.metadata('series', 'tt1', {
      kind: 'tv',
      tmdbId: 55,
      cast: [{ name: 'One', character: 'Alice' }],
    });
    trial.intro({ segments: [{ kind: 'intro', start: 10, end: 80 }] }, { start: 10, end: 70 });
    trial.subtitles([{ id: 'one', lang: 'eng' }], 'en', 'one');
    await Promise.resolve();
    expect(trial.get().counts).toMatchObject({
      catalog: { match: 1 },
      identity: { match: 1 },
      metadata: { match: 1 },
      intro: { different: 1 },
      subtitles: { match: 1 },
    });
    trial.toggle('subtitles');
    trial.subtitles([], 'en');
    await Promise.resolve();
    expect(trial.get().counts.subtitles?.unavailable).toBe(0);
  });
});
