import { createStore, type StreamEntry } from '@bannertv/core';

// Device only. No playback URLs, account keys, event IDs or channel names in storage.
const ENABLED = 'bannertv-sports-stability';
const HISTORY = 'bannertv-sports-health-v1';
const MAX_AGE = 7 * 86400000;
const MAX_RECORDS = 64;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, text: string) {
  try {
    localStorage.setItem(key, text);
  } catch {
    // Storage can be full. Keep using this session's observations.
  }
}

export const sportsStability = createStore(read(ENABLED) !== 'off');
export function toggleSportsStability() {
  sportsStability.set(!sportsStability.get());
  save(ENABLED, sportsStability.get() ? 'on' : 'off');
}

interface RecordOfPlay {
  id: string;
  at: number;
  score: number;
  ceiling: number;
}

// A short lookup key. A collision only shares a temporary playback preference.
function key(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value >>> 0).toString(36);
}
function identities(entry: StreamEntry) {
  const provider = entry.addonId + '/' + (entry.facts.service ?? '');
  const channel = entry.stream.name?.split('\n')[0]?.trim().toLowerCase();
  const ids = ['p' + key(provider)];
  if (channel && !channel.includes('://')) ids.push('c' + key(provider + '/' + channel));
  return ids;
}

export function createSportsHistory(initial: string | null, persist: (text: string) => void) {
  let records: RecordOfPlay[] = [];
  try {
    const data: unknown = JSON.parse(initial ?? '[]');
    if (Array.isArray(data)) {
      records = data
        .filter(
          (r) =>
            r &&
            typeof r.id === 'string' &&
            /^[pc][a-z0-9]{1,7}$/.test(r.id) &&
            Number.isFinite(r.score) &&
            Math.abs(r.score) <= 3 &&
            Number.isFinite(r.at) &&
            Number.isFinite(r.ceiling) &&
            r.ceiling >= 0 &&
            r.ceiling <= 200e6,
        )
        .slice(0, MAX_RECORDS)
        .map(({ id, at, score, ceiling }) => ({ id, at, score, ceiling }));
    }
  } catch {
    // Ignore a damaged local history.
  }
  const find = (id: string, now: number) =>
    records.find((r) => r.id === id && now >= r.at && now - r.at < MAX_AGE);
  return {
    observe(entry: StreamEntry, good: boolean, bitrate?: number) {
      const at = Date.now();
      for (const id of identities(entry)) {
        const prev = find(id, at);
        const score = Math.max(-3, Math.min(3, (prev?.score ?? 0) + (good ? 1 : -2)));
        let ceiling = prev?.ceiling ?? 0;
        if (bitrate && Number.isFinite(bitrate) && bitrate > 0 && bitrate <= 200e6) {
          ceiling = good
            ? Math.max(ceiling, bitrate)
            : Math.round(Math.min(ceiling || Infinity, bitrate * 0.75));
        }
        records = [{ id, at, score, ceiling }, ...records.filter((r) => r.id !== id)].slice(
          0,
          MAX_RECORDS,
        );
      }
      persist(JSON.stringify(records));
    },
    preference(entry: StreamEntry) {
      const now = Date.now();
      const [provider, channel] = identities(entry).map((id) => find(id, now));
      return {
        penalty: -((provider?.score ?? 0) + 2 * (channel?.score ?? 0)),
        ceiling: channel?.ceiling || provider?.ceiling || undefined,
      };
    },
  };
}
export const sportsHistory = createSportsHistory(read(HISTORY), (text) => save(HISTORY, text));
