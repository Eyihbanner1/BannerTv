import type { Size } from './picture-fit';

type Track = { isSupported: boolean; size: Size };

/** Only the current native source can supply renditions of the same broadcast.
 * Addon results at other resolutions can be entirely different channels. */
export function liveSizes(tracks: readonly Track[]): Size[] {
  const sizes = new Map<number, Size>();
  for (const { isSupported, size } of tracks) {
    if (
      !isSupported ||
      !size ||
      !Number.isSafeInteger(size.width) ||
      !Number.isSafeInteger(size.height) ||
      size.width <= 0 ||
      size.height <= 0
    )
      continue;
    const previous = sizes.get(size.height);
    if (!previous || size.width > previous.width)
      sizes.set(size.height, { width: size.width, height: size.height });
  }
  return Array.from(sizes.values()).sort((a, b) => b.height - a.height);
}

export interface LiveQuality {
  sizes: readonly Size[];
  limit: Size | null;
}
export const automatic: LiveQuality = { sizes: [], limit: null };

/** Ignore a tap from a previous source. Do not seek, load a URL or toggle play. */
export function changeLimit(
  target: { maxResolution: Size | null },
  current: LiveQuality,
  size: Size | null,
): LiveQuality {
  if (size === current.limit || (size && !current.sizes.includes(size))) return current;
  target.maxResolution = size;
  return { ...current, limit: size };
}
