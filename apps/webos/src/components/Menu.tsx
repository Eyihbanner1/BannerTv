import {
  type CSSProperties,
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { canSlide } from '../platform/input-mode';
import { Artwork } from './Artwork';
import { Clock } from './Clock';
import { Overlay } from './Overlay';
import { Pressable } from './Pressable';
import styles from './Menu.module.css';

export interface MenuOption {
  value: string;
  label: string;
  /** A quieter note after the label: "Spanish audio". */
  detail?: string;
}

const ITEM_HEIGHT = 88;
const VISIBLE = 9;
// Eight rows with a 12px gap fit beside the tall artwork.
const COVER_ROWS = 8;
const COVER_STEP = 99.6;
const OVERSCAN = 2;
// The focused option sits this many places from the top while the list scrolls.
const LEAD = 3;

interface MenuProps {
  /** Reserve a stable action area even when a profile has fewer choices. Long menus scroll inside it. */
  cover?: {
    src?: string;
    category: string;
    description?: string;
    status?: string;
    rows?: 3 | 4 | 5 | 6 | 7 | 8;
  };
  focusKey: string;
  title: string;
  options: readonly MenuOption[];
  selected: string | undefined;
  /** Where focus lands when it opens, when not on the option selected: a menu of menus. */
  landOn?: string;
  /** Focused again when the menu closes. A function is read at closing time. */
  returnFocusKey: string | (() => string);
  onSelect: (value: string) => void;
  onClose: () => void;
}

interface MenuItemProps {
  /** The menu's focus key: the option's own is the menu's, a dash and its index. */
  menuKey: string;
  index: number;
  step: number;
  option: MenuOption;
  isSelected: boolean;
  /** Stable handlers that take the option's index, so a move redraws only what changed. */
  onItemFocus: (index: number) => void;
  onItemPress: (index: number) => void;
}

/** One option in the list. */
const MenuItem = memo(function MenuItem({
  menuKey,
  index,
  step,
  option,
  isSelected,
  onItemFocus,
  onItemPress,
}: MenuItemProps) {
  const style = useMemo<CSSProperties>(() => ({ top: index * step }), [index, step]);
  return (
    <Pressable
      focusKey={`${menuKey}-${index}`}
      label={option.detail ? `${option.label}, ${option.detail}` : option.label}
      className={isSelected ? `${styles.option} ${styles.selected}` : styles.option}
      focusedClassName={styles.focused}
      style={style}
      onPress={() => onItemPress(index)}
      onFocus={() => onItemFocus(index)}
    >
      {option.detail ? (
        <>
          <span className={styles.label}>{option.label}</span>
          <span className={styles.detail}>{option.detail}</span>
        </>
      ) : (
        option.label
      )}
    </Pressable>
  );
});

/**
 * A list to pick one option from, sliding in from the right. Long lists
 * (Cinemeta has over a hundred years) draw only the options near the view.
 */
export function Menu({
  cover,
  focusKey,
  title,
  options,
  selected,
  landOn,
  returnFocusKey,
  onSelect,
  onClose,
}: MenuProps) {
  const landing = Math.max(
    0,
    options.findIndex((option) => option.value === (landOn ?? selected)),
  );
  const visible = cover ? (cover.rows ?? COVER_ROWS) - (cover.status ? 1 : 0) : VISIBLE;
  const reserved = cover?.rows ?? Math.min(visible, options.length);
  const step = cover ? COVER_STEP : ITEM_HEIGHT;
  const lastAnchor = Math.max(0, options.length - visible);
  const anchorFor = (index: number) =>
    Math.max(0, Math.min(lastAnchor, index - Math.min(LEAD, visible - 1)));
  const [anchor, setAnchor] = useState(() => anchorFor(landing));

  // Options get handlers that never change, so a move redraws the options
  // whose focus changed and the ones that slid into view, not every one drawn.
  const latest = useRef({ options, lastAnchor, onSelect });
  useLayoutEffect(() => {
    latest.current = { options, lastAnchor, onSelect };
  });
  const onItemFocus = useCallback(
    (index: number) => {
      const { lastAnchor: end } = latest.current;
      if (canSlide()) setAnchor(Math.max(0, Math.min(end, index - Math.min(LEAD, visible - 1))));
    },
    [visible],
  );
  const onItemPress = useCallback((index: number) => {
    const { options: list, onSelect: select } = latest.current;
    const option = list[index];
    if (option) select(option.value);
  }, []);

  const first = Math.max(0, anchor - OVERSCAN);
  const last = Math.min(options.length, anchor + visible + OVERSCAN);
  const items = [];
  for (let index = first; index < last; index++) {
    const option = options[index]!;
    items.push(
      <MenuItem
        key={index}
        menuKey={focusKey}
        index={index}
        step={step}
        option={option}
        isSelected={option.value === selected}
        onItemFocus={onItemFocus}
        onItemPress={onItemPress}
      />,
    );
  }

  return (
    <Overlay
      focusKey={focusKey}
      label={title}
      defaultFocusKey={`${focusKey}-${landing}`}
      returnFocusKey={returnFocusKey}
      onClose={onClose}
      placement={cover ? 'gallery' : 'choices'}
    >
      {cover && (
        <div className={styles.cover}>
          <Clock className={styles.clock} />
          <Artwork key={cover.src} src={cover.src} className={styles.coverArt} />
          <div className={styles.caption}>
            {cover.description && <div className={styles.description}>{cover.description}</div>}
            <p>{cover.category}</p>
            <h2>{title}</h2>
          </div>
        </div>
      )}
      {!cover && <h2 className={styles.title}>{title}</h2>}
      <div
        className={cover ? styles.coverOptions : undefined}
        style={cover ? { height: reserved * step - 12 } : undefined}
      >
        {cover?.status && (
          <div className={styles.context} data-testid="menu-status">
            {cover.status}
          </div>
        )}
        <div
          className={styles.list}
          style={cover?.status ? { height: visible * step - 12 } : undefined}
        >
          <div className={styles.track} style={{ transform: `translateY(${-anchor * step}px)` }}>
            {items}
          </div>
        </div>
      </div>
    </Overlay>
  );
}
