import { getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useRef } from 'react';
import { GRID_COLUMNS, gridTileKey } from './grid-nav';

const selectors = {
  streaming: '[data-focus-key="discover-services"]',
  filters: '[data-discover-filters] [data-focus-key]',
  collections: '[data-focus-key^="discover-collection-"]',
  posters: Array.from(
    { length: GRID_COLUMNS },
    (_, i) => `[data-focus-key="${gridTileKey(i)}"]`,
  ).join(','),
};
type Row = keyof typeof selectors;

function center(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  return rect.left + rect.width / 2;
}

// Discover's heading, collections and grid belong to different focus groups.
// Cross one visible row at a time and remember which item led to each landing.
export function useDiscoverRows() {
  const screen = useRef<HTMLDivElement>(null);
  const returns = useRef(new Map<string, string>());
  function move(from: Row, to: Row) {
    const node = screen.current;
    const key = getCurrentFocusKey();
    if (!node || !key) return false;
    const current = node.querySelector<HTMLElement>(`[data-focus-key="${key}"]`);
    if (!current) return false;
    const targets = Array.from(node.querySelectorAll<HTMLElement>(selectors[to])).filter(
      (el) => el.getClientRects().length,
    );
    if (!targets.length) return false;

    const back = returns.current.get(to + ':' + key);
    let target = targets.find((el) => el.dataset.focusKey === back);
    // Keep the left edge aligned when the first collection spans two filters.
    if (
      !target &&
      from === 'collections' &&
      to === 'filters' &&
      node.querySelector(selectors.collections) === current
    )
      target = targets[0];
    if (!target) {
      const x = center(current);
      let distance = Infinity;
      for (const el of targets) {
        const gap = Math.abs(center(el) - x);
        if (gap < distance) {
          target = el;
          distance = gap;
        }
      }
    }
    const destination = target?.dataset.focusKey;
    if (!destination) return false;
    returns.current.set(from + ':' + destination, key);
    void setFocus(destination);
    return true;
  }

  function filters(dir: string) {
    if (dir === 'down') {
      if (!move('filters', 'collections')) move('filters', 'posters');
      return false;
    }
    return dir !== 'up' || !move('filters', 'streaming');
  }
  function collection(dir: string) {
    if (dir === 'up') move('collections', 'filters');
    else if (dir === 'down') move('collections', 'posters');
    else return true;
    return false;
  }
  function top(dir: string) {
    if (dir !== 'up') return true;
    if (!move('posters', 'collections')) move('posters', 'filters');
    return false;
  }
  const streaming = (dir: string) => dir !== 'down' || !move('streaming', 'filters');
  return { screen, filters, collection, top, streaming };
}
