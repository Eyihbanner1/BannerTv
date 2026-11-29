import { buildWatchTaste, type WatchTaste } from '@bannertv/core';
import { useSyncExternalStore } from 'react';
import { playedVideos, progress } from './playback';
import { activeProfileId, isKidsProfile } from './profiles';

const noSubscription = () => () => undefined;
const noTaste = () => null;

function subscribe(listener: () => void) {
  const offProgress = progress.subscribe(listener);
  const offCards = playedVideos.subscribe(listener);
  return () => {
    offProgress();
    offCards();
  };
}

// Home, Discover and title details read the same snapshot of this profile's history.
let last: { profile: string | null; history: number; cards: number; taste: WatchTaste } | undefined;
function snapshot(): WatchTaste {
  const profile = activeProfileId.get();
  const history = progress.version();
  const cards = playedVideos.version();
  if (last && last.profile === profile && last.history === history && last.cards === cards) {
    return last.taste;
  }
  const taste = buildWatchTaste(progress.recent(), playedVideos.get);
  last = { profile, history, cards, taste };
  return taste;
}

/** Captures a settled starting order for a visit whose grid may span many pages. */
export async function loadWatchTaste(): Promise<WatchTaste | null> {
  if (isKidsProfile()) return null;
  await Promise.all([progress.load(), playedVideos.load()]);
  return isKidsProfile() ? null : snapshot();
}

export function useWatchTaste(enabled: boolean): WatchTaste | null {
  const active = enabled && !isKidsProfile();
  return useSyncExternalStore<WatchTaste | null>(
    active ? subscribe : noSubscription,
    active ? snapshot : noTaste,
  );
}
