import {
  type BoardRow,
  canPersonalizeCatalog,
  kidsTitleAllowed,
  rankBrowseTitles,
  type WatchTaste,
} from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useMemo, useState } from 'react';
import { isKidsProfile } from './profiles';

/** Home previews one page; See all opens the rest of the catalogue. */
const MAX_ROW_ITEMS = 40;

/** Keep the remote's tile indices stable while new catalogs answer. */
export function keepFocusedOrder(
  shown: readonly MetaPreview[],
  ranked: readonly MetaPreview[],
): readonly MetaPreview[] {
  if (shown.length === 0) return ranked;
  if (shown.length >= ranked.length) return shown;
  const newTitles = ranked.filter(
    (item) => !shown.some((old) => old.type === item.type && old.id === item.id),
  );
  return newTitles.length > 0
    ? shown.concat(newTitles.slice(0, ranked.length - shown.length))
    : shown;
}

export function useHomeCatalogItems(
  row: BoardRow,
  data: readonly MetaPreview[] | undefined,
  taste: WatchTaste | null,
  keepOrder: boolean,
): readonly MetaPreview[] | null {
  const personal =
    !row.addon.manifest.behaviorHints.adult && canPersonalizeCatalog(row.catalog) ? taste : null;
  const filteredGenre = row.extra.find(([name]) => name === 'genre')?.[1];
  const ranked = useMemo<readonly MetaPreview[] | null>(() => {
    if (!data) return null;
    // A kids row asked its catalog for Family titles; keep its order and child filter.
    const allowed = isKidsProfile()
      ? data.filter((item) => kidsTitleAllowed(item, true))
      : rankBrowseTitles(data, personal, filteredGenre);
    return allowed.slice(0, MAX_ROW_ITEMS);
  }, [data, personal, filteredGenre]);
  // webOS restores tiles by index. Keep the focused row in place during late
  // replies and while Details covers it; moving to another row releases it.
  const [last, setLast] = useState({ row, items: ranked, personalized: false });
  const personalized = Boolean(personal?.weights.size);
  const items = useMemo(
    () =>
      keepOrder &&
      last.row === row &&
      (personalized || last.personalized) &&
      last.items &&
      ranked?.length
        ? keepFocusedOrder(last.items, ranked)
        : ranked,
    [keepOrder, last, row, personalized, ranked],
  );
  const keepPersonalized = personalized || (keepOrder && last.row === row && last.personalized);
  if (last.row !== row || last.items !== items || last.personalized !== keepPersonalized) {
    setLast({ row, items, personalized: keepPersonalized });
  }
  return items;
}
