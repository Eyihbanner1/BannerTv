import { createStore } from '@bannertv/core';
import { useLayoutEffect } from 'react';
import { useScreenActive } from '../app/screen-slot';

// Section roots stay mounted beneath details. Only a visible cover may
// collapse the rail, and pressing Left must still reach the section links.
export const hasPageCover = createStore(false);
export function CoverRail() {
  const active = useScreenActive();
  useLayoutEffect(() => {
    if (!active) return;
    hasPageCover.set(true);
    return () => {
      hasPageCover.set(false);
    };
  }, [active]);
  return null;
}
