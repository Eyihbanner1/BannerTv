import { createProgressStore, memoryKeyValueStore, type KeyValueStore } from '@bannertv/core';
import { describe, expect, it, vi } from 'vitest';
import { createTrials } from './trials';
import { JOURNAL_KEY } from './alternatives';

const key = 'trials/enabled/v1';
const movie = { type: 'movie', metaId: 'tt111', videoId: 'tt111' };

async function open(storage: KeyValueStore) {
  const progress = createProgressStore({ storage });
  await progress.load();
  const trial = createTrials();
  await trial.start(storage, progress, () => false);
  return { progress, trial };
}

describe('saving local comparison choices', () => {
  it('Refresh retries the latest choices after a write failure and never reimports while off', async () => {
    const kv = memoryKeyValueStore();
    await kv.set(key, ['history', 'catalog']);
    let full = true;
    const storage = {
      ...kv,
      async set(k: string, value: unknown) {
        if (full && k.startsWith('trials/')) throw Error('full');
        await kv.set(k, value);
      },
    };
    const { trial, progress } = await open(storage);
    trial.toggle('history');
    await vi.waitFor(() => expect(trial.get().flagsError).toBe(true));
    expect(trial.on('history')).toBe(false);
    progress.mark([movie], true);
    full = false;
    trial.refresh();
    await vi.waitFor(() => expect(trial.get().flagsError).toBe(false));
    expect(await kv.get(key)).toEqual(['catalog']);
    const next = await open(storage);
    expect(next.trial.get().enabled).toEqual(['catalog']);
    expect(await kv.get(JOURNAL_KEY)).toBeUndefined();
  });

  it.each(['rejected', 'aborted'])(
    'protects a disabled comparison on reload after a save is %s',
    async (failure) => {
      const kv = memoryKeyValueStore();
      await kv.set(key, ['history', 'catalog']);
      const storage = {
        ...kv,
        async set(k: string, value: unknown) {
          if (k !== key) return kv.set(k, value);
          if (failure === 'rejected') throw Error('write failed');
          // The put request resolved but the transaction aborted before commit.
        },
      };
      const { trial } = await open(storage);
      trial.toggle('history');
      await vi.waitFor(() => expect(trial.get().flagsError).toBe(true));
      const next = await open(kv);
      expect(next.trial.get().enabled).toEqual(['catalog']);
      expect(next.trial.get().flagsError).toBe(true);
      next.trial.refresh();
      await vi.waitFor(() => expect(next.trial.get().flagsError).toBe(false));
      expect(await kv.get(key)).toEqual(['catalog']);
      next.trial.toggle('history');
      await vi.waitFor(async () => expect(await kv.get(key)).toEqual(['catalog', 'history']));
      expect((await open(kv)).trial.on('history')).toBe(true);
    },
  );

  it('keeps the latest choices when a slow failed save overlaps a second toggle', async () => {
    const kv = memoryKeyValueStore();
    await kv.set(key, ['history', 'catalog']);
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    const storage = {
      ...kv,
      async set(k: string, value: unknown) {
        if (k === key && first) {
          first = false;
          await wait;
          throw Error('first save failed');
        }
        await kv.set(k, value);
      },
    };
    const { trial } = await open(storage);
    trial.toggle('history');
    trial.toggle('intro');
    release();
    await vi.waitFor(async () => {
      expect(await kv.get(key)).toEqual(['catalog', 'intro']);
      expect(trial.get().flagsError).toBe(false);
    });
    expect((await open(kv)).trial.get().enabled).toEqual(['catalog', 'intro']);
  });

  it('never replaces preferences that could not be read', async () => {
    const set = vi.fn();
    const { trial } = await open({
      get: async (k) => {
        if (k === key) throw Error('read failed');
      },
      set,
    });
    trial.refresh();
    trial.toggle('history');
    expect(trial.get().ready).toBe(false);
    expect(trial.get().flagsError).toBe(true);
    expect(set).not.toHaveBeenCalled();
  });
});
