import { HttpError, memoryKeyValueStore } from '@bannertv/core';
import { describe, it, expect, vi } from 'vitest';
import { createHealthReport, HEALTH_KEY, errorOutcome, responseOutcome } from './health-report';

describe('the device service baseline', () => {
  it('retains the previous 30 closed UTC days and never includes a partial first day or today', async () => {
    const day = 86_400_000;
    const kv = memoryKeyValueStore();
    let now = Date.UTC(2026, 0, 1, 15, 47, 2);
    const health = createHealthReport(
      kv,
      () => now,
      () => 0,
    );
    for (let i = 0; i < 32; i++) {
      health.begin('title')(i === 30 ? 'timeout' : 'ok');
      if (i === 18 || i === 27 || i === 31) health.begin('intro')('empty');
      await health.flush();
      if (i < 31) now += day;
    }
    const restart = createHealthReport(
      kv,
      () => now,
      () => 0,
    );
    const report = await restart.exportReport(true);
    expect(report.todaySamples).toBe(2);
    const [short, long] = report.windows;
    expect(short).toMatchObject({ start: '2026-01-18', end: '2026-01-31', daysWithSamples: 14 });
    expect(long).toMatchObject({ start: '2026-01-02', end: '2026-01-31', daysWithSamples: 30 });
    expect(short!.services.find((r) => r.service === 'title')).toMatchObject({
      samples: 14,
      answered: 13,
      timeout: 1,
    });
    expect(long!.services.find((r) => r.service === 'title')).toMatchObject({
      samples: 30,
      answered: 29,
      timeout: 1,
    });
    expect(short!.services.find((r) => r.service === 'intro')).toMatchObject({
      samples: 1,
      empty: 1,
      excludedFirstDaySamples: 1,
      daysWithSamples: 1,
      daysWithoutSamples: 13,
    });
    expect(short!.services.find((r) => r.service === 'trakt')).toMatchObject({
      samples: 0,
      p95CeilingMs: null,
    });
    expect((await restart.snapshot(30)).rows.find((r) => r.service === 'intro')).toMatchObject({
      days: 1,
      attempts: 1,
    });
    expect((await restart.snapshot()).rows.find((r) => r.service === 'intro')).toMatchObject({
      days: 3,
      attempts: 3,
    });
  });
  it('does not replace unreadable data and merges a recovered day only once even after a failed write', async () => {
    const kv = memoryKeyValueStore();
    let now = 100;
    const original = createHealthReport(kv, () => now);
    original.begin('title')('ok');
    await original.flush();
    now += 86400000;
    original.begin('title')('empty');
    await original.flush();
    const before = await kv.get(HEALTH_KEY);
    const get = vi.fn(kv.get).mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error());
    const set = vi.fn(kv.set).mockRejectedValueOnce(Error());
    const current = createHealthReport({ get, set }, () => now);
    current.begin('title')('timeout');
    await current.flush();
    expect(set).not.toHaveBeenCalled();
    expect(await kv.get(HEALTH_KEY)).toEqual(before);
    expect((await current.snapshot()).volatile).toBe(true);
    await current.flush();
    expect(set).toHaveBeenCalledTimes(1);
    expect((await current.snapshot()).volatile).toBe(true);
    current.begin('catalog')('ok');
    await current.flush();
    expect(get).toHaveBeenCalledTimes(3);
    const reboot = await createHealthReport(kv, () => now).snapshot();
    expect(reboot.rows.find((r) => r.service === 'title')).toMatchObject({
      days: 2,
      attempts: 3,
      empty: 1,
      timeout: 1,
    });
    expect(reboot.rows.find((r) => r.service === 'catalog')?.attempts).toBe(1);
  });
  it('recovers an old report after one failed startup read before a successful first write', async () => {
    const kv = memoryKeyValueStore();
    const first = createHealthReport(kv, () => 100);
    first.begin('catalog')('ok');
    await first.flush();
    const second = createHealthReport(
      { ...kv, get: vi.fn(kv.get).mockRejectedValueOnce(Error()) },
      () => 86400100,
    );
    second.begin('catalog')('failed');
    await second.flush();
    const saved = await createHealthReport(kv, () => 86400100).snapshot();
    expect(saved.rows[0]).toMatchObject({ days: 2, attempts: 2, failed: 1, answered: 1 });
  });
  it('accepts old rows, is safe for downgrade and exports no timestamps, malformed keys or profile data', async () => {
    const kv = memoryKeyValueStore();
    const old = createHealthReport(kv, () => 100);
    old.begin('open')('empty');
    await old.flush();
    const raw = (await kv.get(HEALTH_KEY)) as Record<string, unknown>[];
    delete raw[0]!.first;
    raw[0]!.title = 'secret';
    await kv.set('trials/history/v1', [{ key: 'tt1234' }]);
    await kv.set(HEALTH_KEY, [...raw, { ...raw[0], service: 'https://secret' }]);
    const current = createHealthReport(kv, () => 86400100);
    current.begin('open')('limited');
    const report = await current.exportReport(false);
    expect(report.storage).toBe('memory');
    expect(JSON.stringify(report)).not.toMatch(/secret|tt1234|"at"|https?:|profile|token|history/);
    const written = (await kv.get(HEALTH_KEY)) as {
      day: number;
      results: number[];
      times: number[];
    }[];
    expect(written).toHaveLength(2);
    expect(written.map((row) => row.results.reduce((x, y) => x + y))).toEqual([1, 1]);
    expect(await kv.get('trials/history/v1')).toEqual([{ key: 'tt1234' }]);
    await kv.set(HEALTH_KEY, { future: true });
    const rollback = createHealthReport(kv);
    rollback.begin('title')('ok');
    await rollback.flush();
    expect(await kv.get(HEALTH_KEY)).toEqual({ future: true });
  });
  it('keeps daily counts, nearest rank latency bounds and separate empty and failure totals across launches', async () => {
    const storage = memoryKeyValueStore();
    let time = 100;
    const report = createHealthReport(
      storage,
      () => time,
      () => time,
    );
    for (let i = 1; i <= 20; i++) {
      const end = report.begin('subdl');
      time += i === 20 ? 68000 : i * 100;
      end(
        i === 20
          ? 'timeout'
          : i === 19
            ? 'empty'
            : i === 18
              ? 'limited'
              : i === 17
                ? 'denied'
                : 'ok',
      );
      end('failed');
    }
    await report.flush();
    const next = createHealthReport(storage, () => time);
    const row = async () => (await next.snapshot()).rows.find((r) => r.service === 'subdl');
    expect(await row()).toMatchObject({
      attempts: 20,
      answered: 17,
      timeout: 1,
      limited: 1,
      denied: 1,
      empty: 1,
      days: 1,
      p50: 1000,
      p95: 2000,
      last: 'timeout',
    });
    time += 29 * 86400000;
    expect((await row())?.attempts).toBe(20);
    time += 86400000;
    expect((await row())?.attempts).toBe(0);
    expect((await row())?.p95).toBeUndefined();
  });

  it('survives unavailable storage and never includes untrusted strings or unrecognised fields', async () => {
    const storage = memoryKeyValueStore();
    const sample = createHealthReport(storage);
    sample.begin('title')('ok');
    await sample.flush();
    const raw = (await storage.get(HEALTH_KEY)) as Record<string, unknown>[];
    await storage.set(HEALTH_KEY, [
      null,
      ...raw.map((r) => ({ ...r, token: 'secret' })),
      ...raw,
      { ...raw[0], service: 'https://secret' },
    ]);
    const report = createHealthReport(storage);
    report.begin('catalog')(errorOutcome(new Error('secret')));
    await report.flush();
    expect(JSON.stringify(await storage.get(HEALTH_KEY))).not.toContain('secret');
    expect((await report.snapshot()).rows.find((r) => r.service === 'title')?.attempts).toBe(1);
    const broken = createHealthReport({
      get: async () => {
        throw Error();
      },
      set: async () => {
        throw Error();
      },
    });
    broken.begin('intro')('ok');
    await broken.flush();
    const snapshot = await broken.snapshot();
    expect(snapshot.volatile).toBe(true);
    expect(snapshot.rows.find((r) => r.service === 'intro')?.attempts).toBe(1);
  });

  it('retains observations made during startup and coalesces write bursts', async () => {
    const store = memoryKeyValueStore();
    let release!: () => void;
    const ready = new Promise<void>((r) => {
      release = r;
    });
    const set = vi.fn(store.set);
    const report = createHealthReport({ get: () => ready, set });
    for (let i = 0; i < 60; i++) report.begin('intro')('ok');
    release();
    await report.flush();
    expect(set).toHaveBeenCalledTimes(1);
    expect((await report.snapshot()).rows.find((r) => r.service === 'intro')?.attempts).toBe(60);
  });

  it('separates HTTP and transport outcomes', () => {
    expect([200, 204, 401, 403, 429, 503, 504].map(responseOutcome)).toEqual([
      'ok',
      'ok',
      'denied',
      'denied',
      'limited',
      'failed',
      'timeout',
    ]);
    expect(errorOutcome(new HttpError('timeout', 'late'))).toBe('timeout');
    expect(errorOutcome(new HttpError('status', 'slow down', 429))).toBe('limited');
  });
});
