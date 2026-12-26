import { createStore } from '@bannertv/core';

// Only positions actually mounted by the virtual row are selectable.
export const rowPosition = createStore<{
  key: string;
  index: number;
  first: number;
  end: number;
} | null>(null);
export function notePosition(
  key: string,
  index: number,
  first: number,
  last: number,
  count: number,
) {
  if (!key.startsWith('home-')) return;
  const end = Math.min(last, count);
  rowPosition.set(index < end ? { key, index, first, end } : null);
}
