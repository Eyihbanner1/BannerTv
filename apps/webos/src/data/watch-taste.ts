import { loadSignals, signals, titleMetadata } from './recommendation-signals';
import { buildWatchTaste, dayPart, type WatchTaste } from '@bannertv/core';
import { useSyncExternalStore } from 'react';
import { playedVideos, progress } from './playback';
import { activeProfileId, isKidsProfile } from './profiles';

const noSubscription = () => () => undefined;
const noTaste = () => null;

function subscribe(listener: () => void) {
  const offMetadata = titleMetadata.subscribe(listener);
  const offSignals = signals.subscribe(listener);
  const offProgress = progress.subscribe(listener);
  const offCards = playedVideos.subscribe(listener);
  return () => {
    offMetadata();
    offSignals();
    offProgress();
    offCards();
  };
}

// Home, Discover and title details read the same snapshot of this profile's history.
let last:
  | {
      profile: string | null;
      history: number;
      cards: number;
      extras: ReturnType<typeof signals.get>;
      metadata: ReturnType<typeof titleMetadata.get>;
      taste: WatchTaste;
    }
  | undefined;
function snapshot(): WatchTaste {
  const profile = activeProfileId.get();
  const history = progress.version();
  const cards = playedVideos.version();
  const extras = signals.get();
  const metadata = titleMetadata.get();
  if (
    last &&
    last.extras === extras &&
    last.metadata === metadata &&
    last.taste.asOf !== undefined &&
    dayPart(last.taste.asOf) === dayPart(Date.now()) &&
    Date.now() - last.taste.asOf < 6 * 3600000 &&
    last.profile === profile &&
    last.history === history &&
    last.cards === cards
  ) {
    return last.taste;
  }
  const taste = buildWatchTaste(progress.recent(), playedVideos.get, { ...extras, metadata });
  last = { profile, history, cards, taste, extras, metadata };
  return taste;
}

/** Captures a settled starting order for a visit whose grid may span many pages. */
export async function loadWatchTaste(): Promise<WatchTaste | null> {
  if (isKidsProfile()) return null;
  await Promise.all([progress.load(), playedVideos.load(), loadSignals()]);
  return isKidsProfile() ? null : snapshot();
}

export function useWatchTaste(enabled: boolean): WatchTaste | null {
  const active = enabled && !isKidsProfile();
  return useSyncExternalStore<WatchTaste | null>(
    active ? subscribe : noSubscription,
    active ? snapshot : noTaste,
  );
}
