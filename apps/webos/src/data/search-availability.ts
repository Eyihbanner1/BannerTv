import type { MetaPreview } from '@bannertv/protocol';
import { useEffect, useState } from 'react';
import { API_SERVICE } from './api';
import { isKidsProfile } from './profiles';
import { keys, type Platform } from './releases';

export const titleKey = (item: MetaPreview) => item.type + '.' + item.id;
const batchSize = 12;
type Offers = Record<string, Platform[]>;

// Only ask about public IMDb IDs after an explicit service selection. Keep answers
// in this results view, so switching profile, country or search discards them.
export function useAvailability(items: readonly MetaPreview[], country: string, active: boolean) {
  const [offers, setOffers] = useState<Offers>({});
  const [limit, setLimit] = useState(batchSize);
  const [error, setError] = useState(false);
  const ids = items.map(titleKey);
  const pending = ids
    .slice(0, limit)
    .filter((id) => !offers[id])
    .slice(0, batchSize)
    .join(',');
  useEffect(() => {
    if (!active || !pending || !country || error || isKidsProfile()) return;
    const controller = new AbortController();
    let running = true;
    let timeout: number | undefined;
    const timer = window.setTimeout(() => {
      timeout = window.setTimeout(() => controller.abort(), 25000);
      const path =
        '/search/availability?country=' +
        encodeURIComponent(country) +
        '&titles=' +
        encodeURIComponent(pending);
      void fetch(API_SERVICE + path, { credentials: 'omit', signal: controller.signal })
        .then(async (r) => {
          if (!r.ok) throw Error('availability');
          const response = (await r.json()) as {
            offers?: Record<string, unknown>;
            partial?: boolean;
          };
          if (!running) return;
          const batch: Offers = {};
          for (const id of pending.split(',')) {
            const plans = response.offers?.[id];
            if (Array.isArray(plans) && plans.every((p) => keys.includes(p))) batch[id] = plans;
          }
          const incomplete = Object.keys(batch).length !== pending.split(',').length;
          if (incomplete || response.partial) setError(true);
          if (!response.partial || incomplete) setOffers((previous) => ({ ...previous, ...batch }));
        })
        .catch(() => {
          if (running) setError(true);
        })
        .finally(() => window.clearTimeout(timeout));
    }, 300);
    return () => {
      running = false;
      window.clearTimeout(timer);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [country, pending, error, active]);
  return {
    offers,
    error,
    checking: !!pending && !error,
    more: ids.length > limit,
    loadMore: () => setLimit((n) => n + batchSize),
    retry: () => setError(false),
  };
}
