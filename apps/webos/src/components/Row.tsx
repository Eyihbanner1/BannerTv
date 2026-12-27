import type { MetaPreview } from '@bannertv/protocol';
import {
  type FocusableComponent,
  FocusContext,
  setFocus,
  useFocusable,
} from '@noriginmedia/norigin-spatial-navigation';
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  recallFocus,
  recallScroll,
  rememberFocus,
  rememberScroll,
} from '../navigation/focus-memory';
import { focusedKey } from '../navigation/spatial';
import { canSlide } from '../platform/input-mode';
import { mark } from '../platform/marks';
import { tuning } from '../platform/tuning';
import { Button } from './Button';
import { notePosition } from './row-position';
import { MoreTile, Tile, type TileExtra, type TileShape } from './Tile';
import styles from './Row.module.css';

/** Tile pitch and how many fit across the 1704 px the row shows. */
export const ROW_GEOMETRY = {
  // The next poster must start past x=1920 even on the 209px Home inset.
  // A sliver of an eighth poster would force another decode on the LG.
  poster: { step: 245, visible: 7 },
  landscape: { step: 384 + 24, visible: 4 },
} as const;

// Tiles drawn either side of the visible ones, so the next arrow press always has a target.
const OVERSCAN = tuning.overscan;

/** The remembered tile, if it is among those drawn. */
export function drawnTile(
  focusKey: string,
  remembered: string | undefined,
  first: number,
  last: number,
): string | undefined {
  const prefix = `${focusKey}-tile-`;
  if (!remembered || remembered.indexOf(prefix) !== 0) return undefined;
  const index = Number(remembered.slice(prefix.length));
  return index >= first && index < last ? remembered : undefined;
}

/**
 * Left and Right move to the next tile by its index, so spatial navigation
 * does not measure every tile in the row on each press. Up and Down, and
 * Left or Right past either end, leave the row as before.
 */
export function nextTile(
  direction: string,
  focusKey: string,
  siblings: FocusableComponent[],
): FocusableComponent | null {
  if (direction !== 'left' && direction !== 'right') return null;
  const match = /-tile-(\d+)$/.exec(focusKey);
  if (!match) return null;
  const index = Number(match[1]) + (direction === 'right' ? 1 : -1);
  const target = `${focusKey.slice(0, match.index)}-tile-${index}`;
  for (const sibling of siblings) if (sibling.focusKey === target) return sibling;
  return null;
}

interface RowProps {
  onArrowPress?: (direction: string) => boolean;
  focusKey: string;
  title: string;
  /** Muted words after the title, such as "Movies", or a source's logo. Keep an element's identity between draws. */
  tag?: ReactNode;
  shape: TileShape;
  /** Null while loading: the row shows focusable placeholders. */
  items: readonly MetaPreview[] | null;
  /** Shown instead of tiles, with a Try again button, when nothing could be loaded. */
  error?: string;
  onRetry?: () => void;
  /** Any focus in the row. The item is undefined on a placeholder, See all or Try again. */
  onItemFocus: (item: MetaPreview | undefined, row: HTMLElement) => void;
  onItemPress: (item: MetaPreview) => void;
  /** OK held on a title: what else can be done with it. Without one, OK presses at once. */
  onItemLongPress?: (item: MetaPreview, focusKey: string) => void;
  /** Adds a last tile that opens the whole catalog. */
  onSeeAll?: () => void;
  /**
   * How many tiles show whole, for a row narrower than the screen (beside the
   * episodes): paging moves by it, and its width should fit them exactly.
   */
  visible?: number;
  badgeAt?: (index: number) => string | undefined;
  /** Labelled compact posters keep a window of visible titles on screen. */
  posterInfo?: (item: MetaPreview) => string;
  /** Per item, in the same order: a progress bar and a short note on the tile. */
  extras?: ReadonlyArray<TileExtra | undefined>;
  /**
   * When this changes, the row scrolls to the position remembered for it,
   * for a row whose titles move about while the screen is hidden.
   */
  scrollKey?: unknown;
}

/**
 * Most rows slide under a fixed left anchor. Labelled Search posters move
 * focus across the visible titles before the row scrolls.
 * With the pointer the row holds still and arrows at its edges
 * page through it. Only tiles near the view are drawn, which keeps poster
 * decoding and memory down on 2020 TVs.
 */
export const Row = memo(function Row(props: RowProps) {
  const {
    focusKey,
    title,
    tag,
    shape,
    items,
    error,
    onRetry,
    onItemFocus,
    onItemPress,
    onItemLongPress,
    onSeeAll,
    extras,
    scrollKey,
    visible: shown,
  } = props;
  const { t } = useTranslation();
  const geometry = extras ? { step: 333, visible: 5 } : ROW_GEOMETRY[shape];
  const { step } = geometry;
  const visible = shown ?? geometry.visible;
  const seeAll = onSeeAll !== undefined && items !== null && items.length > 0 && !error;
  const count = items ? items.length + (seeAll ? 1 : 0) : visible;
  const [scrolled, setAnchor] = useState(() => recallScroll(focusKey));
  // A row that loaded fewer titles than it showed placeholders keeps focus on a real one.
  // In a compact Search shelf, cross the visible posters before sliding.
  const windowSize = props.posterInfo ? visible : 1;
  const anchor = Math.min(scrolled, Math.max(0, count - windowSize));
  const focusAfterPaging = useRef<number | null>(null);
  const first = Math.max(0, anchor - OVERSCAN);
  const last = Math.min(count, anchor + visible + OVERSCAN + 1);
  const { ref } = useFocusable<object, HTMLElement>({
    focusKey,
    saveLastFocusedChild: true,
    // Always naming a drawn tile spares spatial navigation searching the
    // tiles by position, which it cannot do: they are not measured.
    preferredChildFocusKey:
      drawnTile(focusKey, recallFocus(focusKey), first, last) ?? `${focusKey}-tile-${anchor}`,
    measureChildrenLayout: false,
    nextFocusResolver: nextTile,
  });

  const scrollTo = useCallback(
    (index: number) => {
      setAnchor(index);
      rememberScroll(focusKey, index);
    },
    [focusKey],
  );

  // Before paint, so the remembered tile is drawn by the time focus lands on it.
  const lastScrollKey = useRef(scrollKey);
  useLayoutEffect(() => {
    if (lastScrollKey.current === scrollKey) return;
    lastScrollKey.current = scrollKey;
    setAnchor(recallScroll(focusKey));
  }, [scrollKey, focusKey]);

  // Tiles get handlers that never change, so moving along the row redraws the
  // two tiles whose focus changed, not every tile.
  const latest = useRef({
    items,
    scrolled,
    anchor,
    first,
    last,
    onItemFocus,
    onItemPress,
    onItemLongPress,
  });
  useLayoutEffect(() => {
    latest.current = {
      items,
      scrolled,
      anchor,
      first,
      last,
      onItemFocus,
      onItemPress,
      onItemLongPress,
    };
  });
  const onTileFocus = useCallback(
    (index: number) => {
      const current = latest.current;
      rememberFocus(focusKey, `${focusKey}-tile-${index}`);
      // Against the remembered position, not the drawn one: a row that showed
      // fewer tiles than that keeps the tile focus landed on once it grows.
      const start = Math.max(0, index - windowSize + 1);
      const next = Math.min(index, Math.max(start, current.anchor));
      if (canSlide() && next !== current.scrolled) scrollTo(next);
      const item = current.items ? current.items[index] : undefined;
      notePosition(focusKey, index, current.first, current.last, current.items?.length ?? 0);
      if (ref.current) current.onItemFocus(item, ref.current);
    },
    [focusKey, scrollTo, ref, windowSize],
  );
  // When the row's titles reach the page, for a TV trace.
  useLayoutEffect(() => {
    if (items) mark(`row:${focusKey}:${items.length}`);
  }, [items, focusKey]);

  // Focus can rest on a placeholder while the row loads. Once the titles
  // arrive, report the one under it, so the hero catches up. If that tile is
  // no longer drawn (the row loaded fewer titles, or failed), move focus to
  // what is, at once, rather than leave it on nothing.
  useEffect(() => {
    const prefix = `${focusKey}-tile-`;
    const focused = focusedKey();
    if (!items || focused.indexOf(prefix) !== 0) return;
    const index = Number(focused.slice(prefix.length));
    const current = latest.current;
    if (index < current.first || index >= current.last) {
      void setFocus(`${prefix}${current.anchor}`);
      return;
    }
    const item = items[index];
    notePosition(focusKey, index, current.first, current.last, items.length);
    if (item && ref.current) current.onItemFocus(item, ref.current);
  }, [items, focusKey, ref]);
  const onTilePress = useCallback((index: number) => {
    const { items: list, onItemPress: press } = latest.current;
    const item = list ? list[index] : undefined;
    if (item) press(item);
  }, []);
  const hasLongPress = onItemLongPress !== undefined;
  const onTileLongPress = useCallback(
    (index: number) => {
      const { items: list, onItemLongPress: longPress } = latest.current;
      const item = list ? list[index] : undefined;
      if (item && longPress) longPress(item, `${focusKey}-tile-${index}`);
    },
    [focusKey],
  );

  useEffect(() => {
    if (focusAfterPaging.current === null) return;
    void setFocus(`${focusKey}-tile-${focusAfterPaging.current}`);
    focusAfterPaging.current = null;
  }, [anchor, focusKey]);

  const page = (direction: 1 | -1) => {
    const target = Math.max(0, Math.min(count - visible, anchor + direction * (visible - 1)));
    if (target === anchor) return;
    focusAfterPaging.current = target;
    scrollTo(target);
  };

  const loadingLabel = t('home.loadingTile');
  const tiles = [];
  for (let index = first; index < last; index++) {
    const item = items ? items[index] : undefined;
    const tileKey = `${focusKey}-tile-${index}`;
    if (seeAll && index === items!.length) {
      tiles.push(
        <MoreTile
          key={index}
          focusKey={tileKey}
          onArrowPress={props.onArrowPress}
          shape={shape}
          label={t('home.seeAll')}
          style={{ left: index * step }}
          onPress={onSeeAll}
          onFocus={() => onTileFocus(index)}
        />,
      );
      continue;
    }
    tiles.push(
      <Tile
        key={index}
        focusKey={tileKey}
        onArrowPress={props.onArrowPress}
        item={item}
        shape={shape}
        index={index}
        loadingLabel={loadingLabel}
        left={index * step}
        badge={props.badgeAt?.(index)}
        posterInfo={item && props.posterInfo?.(item)}
        extra={extras ? extras[index] : undefined}
        onTileFocus={onTileFocus}
        onTilePress={onTilePress}
        onTileLongPress={hasLongPress ? onTileLongPress : undefined}
      />,
    );
  }

  return (
    <FocusContext.Provider value={focusKey}>
      <section ref={ref} className={styles.row} aria-label={title} data-row-key={focusKey}>
        <h2 className={styles.title}>
          {title}
          {tag && <span className={styles.tag}>{tag}</span>}
        </h2>
        <div className={`${styles.viewport} ${extras ? styles.continueWatching : styles[shape]}`}>
          {error ? (
            <div className={styles.message}>
              <p>{error}</p>
              <Button
                focusKey={`${focusKey}-tile-0`}
                label={t('common.tryAgain')}
                onArrowPress={props.onArrowPress}
                onPress={onRetry}
                onFocus={() => onTileFocus(0)}
              />
            </div>
          ) : (
            <div className={styles.track} style={{ transform: `translateX(${-anchor * step}px)` }}>
              {tiles}
            </div>
          )}
          {!error && anchor > 0 && (
            <div
              className={`${styles.arrow} ${styles.previous}`}
              role="button"
              aria-label={t('home.previous')}
              onClick={() => page(-1)}
            />
          )}
          {!error && anchor + visible < count && (
            <div
              className={`${styles.arrow} ${styles.next}`}
              role="button"
              aria-label={t('home.next')}
              onClick={() => page(1)}
            />
          )}
        </div>
      </section>
    </FocusContext.Provider>
  );
});

/** A row far from the view: same size, no tiles, nothing to focus. */
export function RowPlaceholder({ title, tag, shape }: Pick<RowProps, 'title' | 'tag' | 'shape'>) {
  return (
    <section className={styles.row} aria-hidden="true">
      <h2 className={styles.title}>
        {title}
        {tag && <span className={styles.tag}>{tag}</span>}
      </h2>
      <div className={`${styles.viewport} ${styles[shape]}`} />
    </section>
  );
}
