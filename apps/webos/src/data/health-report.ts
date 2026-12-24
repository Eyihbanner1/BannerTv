import { HttpError, type KeyValueStore } from '@bannertv/core';

// Only these operation names and counters can enter the device report. A lookup
// includes its queue and parser. Cached results and Diagnostics probes never count.
export const SERVICES = {
  catalog: 'Cinemeta · catalogue',
  title: 'Cinemeta · details',
  tmdb: 'TMDB · details & seasons',
  search: 'TMDB · search',
  trakt: 'Trakt · account & sync',
  open: 'OpenSubtitles · search',
  subdl: 'SubDL · search',
  intro: 'IntroDB · timings',
} as const;
export type Service = keyof typeof SERVICES;
const services = Object.keys(SERVICES) as Service[];
const outcomes = ['ok', 'empty', 'timeout', 'limited', 'denied', 'failed'] as const;
export type Outcome = (typeof outcomes)[number];
const DAY = 86_400_000;
export const HEALTH_KEY = 'diagnostics/dependencies/v1';
export const DAYS = 30;
export type WindowDays = 14 | 30;
const isoDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
// Upper bounds, in ms. An additional bucket catches anything above 60 s.
const bounds = [
  50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 15000,
  20000, 30000, 45000, 60000,
];

interface Bucket {
  day: number;
  // The first observed date may only contain part of a day. Preserve that
  // marker as older rows age out. Earlier builds ignore the optional field.
  first: number;
  service: Service;
  results: number[];
  times: number[];
  last: Outcome;
  at: number;
}

function counters(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every(
      (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < 1e8,
    )
  );
}

function sum(values: number[]) {
  return values.reduce((a, b) => a + b, 0);
}

function read(raw: unknown, today: number): Bucket[] {
  if (!Array.isArray(raw)) return [];
  const rows: Bucket[] = [];
  const seen = new Set<string>();
  for (const value of raw.slice(-(DAYS + 1) * services.length)) {
    if (!value || typeof value !== 'object') continue;
    const { day, service, results, times, last, at, first } = value as Bucket;
    if (
      !services.includes(service) ||
      !outcomes.includes(last) ||
      !Number.isSafeInteger(day) ||
      day > today ||
      day < today - DAYS ||
      !Number.isSafeInteger(at) ||
      Math.floor(at / DAY) !== day ||
      !counters(results, outcomes.length) ||
      !counters(times, bounds.length + 1) ||
      !results[outcomes.indexOf(last)] ||
      sum(results) !== sum(times)
    )
      continue;
    const id = service + day;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({
      day,
      first: Number.isSafeInteger(first) && first >= 0 && first <= day ? first : day,
      service,
      results: [...results],
      times: [...times],
      last,
      at,
    });
  }
  const firstDays = new Map<Service, number>();
  for (const row of rows)
    firstDays.set(row.service, Math.min(firstDays.get(row.service) ?? row.first, row.first));
  for (const row of rows) row.first = firstDays.get(row.service)!;
  return rows;
}

// After a failed initial read the local buckets contain only new observations.
// Join them once, after the old value becomes readable, before ever writing it.
function restore(saved: Bucket[], pending: Bucket[]) {
  for (const fresh of pending) {
    const prior = saved.find((b) => b.service === fresh.service && b.day === fresh.day);
    if (!prior) {
      saved.push(fresh);
      continue;
    }
    prior.first = Math.min(prior.first, fresh.first);
    prior.results = prior.results.map((n, i) => n + fresh.results[i]!);
    prior.times = prior.times.map((n, i) => n + fresh.times[i]!);
    if (fresh.at >= prior.at) {
      prior.last = fresh.last;
      prior.at = fresh.at;
    }
  }
  return saved;
}

function percentile(times: number[], total: number, fraction: number): number {
  let remaining = Math.ceil(total * fraction);
  for (let i = 0; i < times.length; i++) {
    remaining -= times[i]!;
    if (remaining <= 0) return bounds[i] ?? Infinity;
  }
  return Infinity;
}

export function responseOutcome(status: number): Outcome {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 429) return 'limited';
  if (status === 401 || status === 403) return 'denied';
  if (status === 408 || status === 504) return 'timeout';
  return 'failed';
}

export function errorOutcome(error: unknown): Outcome {
  if (error instanceof HttpError) {
    if (error.kind === 'timeout') return 'timeout';
    if (error.kind === 'status') return responseOutcome(error.status ?? 0);
  }
  if (error instanceof Error && error.name === 'AbortError') return 'timeout';
  return 'failed';
}

export function createHealthReport(
  kv: KeyValueStore,
  now = Date.now,
  clock = () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
) {
  let buckets: Bucket[] = [];
  const today = () => Math.floor(now() / DAY);
  let volatile = false;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing = Promise.resolve();
  let recovered = false;
  async function recover() {
    try {
      const raw = await kv.get(HEALTH_KEY);
      if (raw !== undefined && !Array.isArray(raw)) throw new Error('Unknown report version');
      buckets = read(restore(read(raw, today()), buckets), today());
      recovered = true;
      volatile = false;
    } catch {
      volatile = true;
    }
  }
  const loaded = recover();

  function flush() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    writing = writing.then(async () => {
      await loaded;
      if (!recovered) await recover();
      if (!recovered) return;
      if (!dirty) return;
      dirty = false;
      try {
        await kv.set(HEALTH_KEY, read(buckets, today()));
        volatile = false;
      } catch {
        volatile = true;
        dirty = true;
      }
    });
    return writing;
  }

  function begin(service: Service) {
    const start = clock();
    let finished = false;
    return (last: Outcome) => {
      if (finished || !services.includes(service) || !outcomes.includes(last)) return;
      finished = true;
      const at = now();
      const day = Math.floor(at / DAY);
      const ms = Math.max(0, clock() - start);
      void loaded.then(() => {
        const currentDay = today();
        buckets = buckets.filter((b) => b.day >= currentDay - DAYS && b.day <= currentDay);
        let row = buckets.find((b) => b.day === day && b.service === service);
        if (!row) {
          row = {
            day,
            first: buckets.find((b) => b.service === service)?.first ?? day,
            service,
            results: Array<number>(outcomes.length).fill(0),
            times: Array<number>(bounds.length + 1).fill(0),
            last,
            at,
          };
          buckets.push(row);
        }
        row.last = last;
        row.at = at;
        row.results[outcomes.indexOf(last)]!++;
        const bin = bounds.findIndex((limit) => ms <= limit);
        row.times[bin < 0 ? bounds.length : bin]!++;
        dirty = true;
        if (timer === undefined) timer = setTimeout(() => void flush(), 2000);
      });
    };
  }

  function summarize(day: number, windowDays?: WindowDays) {
    const length = windowDays ?? DAYS;
    const end = windowDays ? day - 1 : day;
    const start = end - length + 1;
    const range = buckets.filter((b) => b.day >= start && b.day <= end);
    const recent = windowDays ? range.filter((b) => b.day > b.first) : range;
    const rows = services.map((service) => {
      const data = recent.filter((b) => b.service === service).sort((a, b) => b.at - a.at);
      const count = (kind: Outcome) =>
        data.reduce((n, b) => n + b.results[outcomes.indexOf(kind)]!, 0);
      const times = Array.from({ length: bounds.length + 1 }, (_, i) =>
        data.reduce((n, b) => n + b.times[i]!, 0),
      );
      const attempts = sum(times);
      const answered = count('ok') + count('empty');
      return {
        service,
        attempts,
        answered,
        empty: count('empty'),
        timeout: count('timeout'),
        limited: count('limited'),
        denied: count('denied'),
        failed: count('failed'),
        days: data.length,
        excludedFirst: windowDays
          ? range
              .filter((b) => b.service === service && b.day === b.first)
              .reduce((n, b) => n + sum(b.results), 0)
          : 0,
        last: data[0]?.last,
        at: data[0]?.at,
        p50: attempts ? percentile(times, attempts, 0.5) : undefined,
        p95: attempts ? percentile(times, attempts, 0.95) : undefined,
      };
    });
    return {
      rows,
      days: new Set(recent.map((b) => b.day)).size,
      volatile,
      start: isoDay(start),
      end: isoDay(end),
      length,
    };
  }

  async function snapshot(windowDays?: WindowDays) {
    await loaded;
    return summarize(today(), windowDays);
  }

  // Explicit, local-only export. Construct new records rather than serializing storage.
  // Do not include exact times, profile information, raw samples or trial histories.
  async function exportReport(persistent: boolean) {
    await flush();
    const day = today();
    const ceiling = (ms: number | undefined) =>
      ms === undefined ? null : ms === Infinity ? '>60000' : ms;
    const windows = ([14, 30] as const).map((length) => {
      const { start, end, days, rows } = summarize(day, length);
      return {
        length,
        start,
        end,
        daysWithSamples: days,
        services: rows.map((row) => ({
          service: row.service,
          samples: row.attempts,
          daysWithSamples: row.days,
          daysWithoutSamples: length - row.days,
          excludedFirstDaySamples: row.excludedFirst,
          answered: row.answered,
          empty: row.empty,
          timeout: row.timeout,
          limited: row.limited,
          denied: row.denied,
          failed: row.failed,
          p50CeilingMs: ceiling(row.p50),
          p95CeilingMs: ceiling(row.p95),
        })),
      };
    });
    return {
      schema: 'bannertv-service-health-v1',
      utcDay: isoDay(day),
      storage: !persistent ? 'memory' : volatile ? 'unsaved' : 'persistent',
      excludes: ['today', 'first observed day per service', 'diagnostic probes', 'cache hits'],
      todaySamples: buckets.filter((b) => b.day === day).reduce((n, b) => n + sum(b.results), 0),
      windows,
    };
  }
  return { begin, flush, snapshot, exportReport };
}

export type HealthSnapshot = Awaited<ReturnType<ReturnType<typeof createHealthReport>['snapshot']>>;
