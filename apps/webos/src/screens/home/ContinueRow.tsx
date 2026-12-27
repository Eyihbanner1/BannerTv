import { type ContinueItem, continueWatching, kidsTitleAllowed } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import type { TFunction } from 'i18next';
import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { push } from '../../app/router';
import { useScreenSlot } from '../../app/screen-slot';
import { Menu, type MenuOption } from '../../components/Menu';
import { Row } from '../../components/Row';
import { Overlay } from '../../components/Overlay';
import { clickCameWithOk } from '../../navigation/ok-click';
import styles from './HomeScreen.module.css';
import { Tile, type TileExtra } from '../../components/Tile';
import { cardsMissing, fillPlayedCards, onCardAnswer } from '../../data/continue';
import { library } from '../../data/library';
import { leaveContinueWatching } from '../../data/marks';
import { playedVideos, progress } from '../../data/playback';
import { isKidsProfile } from '../../data/profiles';
import { onActivity } from '../../navigation/activity';
import { rememberFocus, rememberScroll } from '../../navigation/focus-memory';

/** The row's key on Home, beside the catalog rows' keys. */
export const CONTINUE_ROW_KEY = 'continue';
export const CONTINUE_FOCUS_KEY = `home-${CONTINUE_ROW_KEY}`;
const HOUR_MS = 60 * 60 * 1000;
/** How long after launch Home waits for a tile whose card is still being fetched. */
const CARD_WAIT_MS = 3000;
// A steady clock, so the TV setting its time just after power-on cannot stretch the wait.
const launchedAt = performance.now();
const sinceLaunch = () => performance.now() - launchedAt;

const sameTitles = (a: readonly ContinueItem[], b: readonly ContinueItem[]) =>
  a.length === b.length &&
  a.every((item, index) => {
    const other = b[index]!;
    return (
      item.videoId === other.videoId &&
      item.startAt === other.startAt &&
      item.progress === other.progress &&
      item.upNext === other.upNext
    );
  });

// The list is worked out once per change of progress or cards, whoever asks,
// and once an hour, for next episodes that air while the app is open.
let latest: { versions: string; hour: number; items: ContinueItem[] } | null = null;
function snapshot(): ContinueItem[] {
  const now = Date.now();
  const versions = `${progress.version()}:${playedVideos.version()}`;
  const hour = Math.floor(now / HOUR_MS);
  if (latest && latest.versions === versions && latest.hour === hour) return latest.items;
  let items = continueWatching(progress, playedVideos.get, now);
  // A kids profile's own history can hold titles from before it was a kids
  // profile, or above a rating since lowered: those that say they are not for
  // children leave the row, and the rest open on Details, which checks them.
  if (isKidsProfile()) items = items.filter((item) => kidsTitleAllowed(item.preview, true));
  // With the same progress and cards, a new hour changes the row only when an episode aired.
  if (latest && latest.versions === versions && sameTitles(items, latest.items)) {
    items = latest.items;
  }
  latest = { versions, hour, items };
  return items;
}

/**
 * The tile Back lands on after playing `metaId` from tile `pressed`: that
 * title wherever the row has it now (the first tile once playing made it the
 * most recent, the same tile if nothing was saved), or the first tile once it
 * has left the row. The row is scrolled to match before it draws again.
 */
function returnTile(metaId: string, pressed: number, focusKey: string): string | undefined {
  const items = snapshot();
  if (items.length === 0) return undefined;
  const found = items.findIndex((item) => item.preview.id === metaId);
  const index = found < 0 ? 0 : found;
  const tile = `${focusKey}-tile-${index}`;
  if (index !== pressed) {
    rememberScroll(focusKey, index);
    rememberFocus(focusKey, tile);
  }
  return tile;
}

/**
 * The titles to continue, or null until saved progress has been read (and,
 * just after launch, until titles waiting for their cards have them). Worked
 * out again only while Home is on show: the player saves progress every few
 * seconds while Home sits hidden underneath, and showing Home again catches
 * up. Covering or uncovering Home re-renders it only when the list changed.
 */
export function useContinueItems(): ContinueItem[] | null {
  const slot = useScreenSlot();
  const subscribe = useCallback(
    (listener: () => void) => {
      const whileShown = () => {
        if (slot.get()) listener();
      };
      // On the hour while Home is on show, for a next episode that has just aired.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onTheHour = () => {
        clearTimeout(timer);
        if (!slot.get()) return;
        timer = setTimeout(
          () => {
            listener();
            onTheHour();
          },
          HOUR_MS - (Date.now() % HOUR_MS) + 1000,
        );
      };
      onTheHour();
      const undo = [
        slot.subscribe(() => {
          onTheHour();
          listener();
        }),
        progress.subscribe(whileShown),
        playedVideos.subscribe(whileShown),
        () => clearTimeout(timer),
      ];
      return () => undo.forEach((stop) => stop());
    },
    [slot],
  );
  const items = useSyncExternalStore(subscribe, snapshot);
  const [loaded, setLoaded] = useState(false);
  // The wait ends at the cap, when no answer is still to come, or when the
  // viewer uses the remote. A press then shows where focus is, as on a screen
  // with nothing focused: the wait ends after the press is handled, so OK
  // never presses a tile that was not shown focused, nor Back leaves the app.
  const [waited, setWaited] = useState(() => sinceLaunch() >= CARD_WAIT_MS);
  useEffect(() => {
    if (waited) return;
    const stop = () => setWaited(true);
    const timer = setTimeout(stop, CARD_WAIT_MS - sinceLaunch());
    const undo = [
      onCardAnswer(() => {
        if (!cardsMissing()) stop();
      }),
      onActivity(() => {
        setTimeout(stop, 0);
      }),
    ];
    return () => {
      clearTimeout(timer);
      undo.forEach((off) => off());
    };
  }, [waited]);
  useEffect(() => {
    let live = true;
    void Promise.all([progress.load(), playedVideos.load()])
      .catch(() => undefined)
      .then(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, []);
  // Cards for older progress are filled in while Home is on show, walking
  // further back as cards that arrive turn out to take no place on the row.
  useEffect(() => {
    if (!loaded) return;
    const fill = () => {
      if (slot.get()) fillPlayedCards();
    };
    fill();
    const undo = [slot.subscribe(fill), playedVideos.subscribe(fill)];
    return () => undo.forEach((stop) => stop());
  }, [loaded, slot]);
  if (!loaded) return null;
  // Progress can come without the title's name and artwork, as after an
  // update, and its card is fetched at launch. Home waits a moment for it, so
  // it opens on the row rather than the row arriving above the catalogs.
  if (items.length === 0 && !waited && cardsMissing()) return null;
  return items;
}

function noteFor(t: TFunction, item: ContinueItem): string | undefined {
  if (item.season !== undefined && item.episode !== undefined) {
    const numbers = { season: item.season, episode: item.episode };
    if (item.newEpisode) return t('browsing.newEpisodeNote', numbers);
    return item.upNext ? t('home.nextEpisodeNote', numbers) : t('home.episodeNote', numbers);
  }
  if (item.newEpisode) return t('browsing.newNote');
  return item.upNext ? t('home.nextNote') : undefined;
}

const CONTINUE_COLUMNS = 3;
const CONTINUE_PITCH = 360;

interface ContinueRowProps {
  focusKey?: string;
  items: readonly ContinueItem[];
  onItemFocus: (rowKey: string, item: MetaPreview | undefined) => void;
  /** Where focus goes when the last title is taken off the row and the row goes. */
  focusAfterRow: () => string;
}

type HeldChoice = 'resume' | 'remove' | 'details' | 'list';

/** What OK held on a tile offers, in order. */
function heldOptions(t: TFunction, preview: MetaPreview): MenuOption[] {
  return [
    ...(!isKidsProfile() ? [{ value: 'resume', label: 'Resume' }] : []),
    { value: 'details', label: t('home.details') },
    {
      value: 'list',
      label: library.has(preview.id) ? t('browsing.removeFromList') : t('browsing.addToList'),
    },
    { value: 'remove', label: t('browsing.removeFromContinue') },
  ];
}

/**
 * Continue Watching: what was left part-way, most recent first, as wide
 * tiles with a progress bar. OK goes straight back into the player where
 * playback stopped, or into the next episode; in a kids profile, to the
 * title's Details first. OK held offers to take the title off the row, its
 * Details, and My List.
 */
export const ContinueRow = memo(function ContinueRow({
  focusKey = CONTINUE_FOCUS_KEY,
  items,
  onItemFocus,
  focusAfterRow,
}: ContinueRowProps) {
  const { t } = useTranslation();
  const [grid, setGrid] = useState(false);
  const [firstRow, setFirstRow] = useState(0);
  const openGrid = useCallback(() => {
    setFirstRow(0);
    setGrid(true);
  }, []);
  const closeGrid = () => setGrid(false);
  const reveal = useCallback((index: number) => {
    const row = Math.floor(index / CONTINUE_COLUMNS);
    setFirstRow((previous) => Math.min(row, Math.max(previous, row - 1)));
  }, []);
  const [held, setHeld] = useState<{ preview: MetaPreview; index: number; key: string } | null>(
    null,
  );
  const previews = useMemo(() => items.map((item) => item.preview), [items]);
  const extras = useMemo(
    () =>
      items.map((item): TileExtra => {
        const extra: TileExtra = {};
        const note = noteFor(t, item);
        if (note) extra.note = note;
        if (item.progress !== undefined) {
          extra.progress = item.progress;
          const entry = progress.get(item.videoId);
          if (entry && entry.duration > entry.position) {
            extra.remaining = t('home.timeLeft', {
              count: Math.ceil((entry.duration - entry.position) / 60),
            });
          }
        }
        return extra;
      }),
    [items, t],
  );
  // A card filled in while the row has focus can move titles under it; Row
  // reports the title now under focus, so the hero follows.
  const onFocus = useCallback(
    (preview: MetaPreview | undefined) => onItemFocus(CONTINUE_ROW_KEY, preview),
    [onItemFocus],
  );
  const onPress = useCallback(
    (preview: MetaPreview) => {
      const index = previews.indexOf(preview);
      const item = items[index];
      if (!item) return;
      if (isKidsProfile()) {
        push({ name: 'details', type: preview.type, id: preview.id, preview }, () =>
          returnTile(preview.id, index, focusKey),
        );
        return;
      }
      push(
        {
          name: 'player',
          type: preview.type,
          metaId: preview.id,
          videoId: item.videoId,
          preview,
          startAt: item.startAt,
        },
        () => returnTile(preview.id, index, focusKey),
      );
    },
    [items, previews, focusKey],
  );
  const onLongPress = useCallback(
    (preview: MetaPreview, key: string) =>
      setHeld({ preview, index: previews.indexOf(preview), key }),
    [previews],
  );
  // Back on the tile the menu came from, or, once the title has left the row,
  // on the one now in its place; the next row's when none is left.
  const menuReturn = useCallback(() => {
    if (!held) return focusKey;
    const now = snapshot();
    if (now.some((item) => item.preview.id === held.preview.id)) return held.key;
    if (now.length === 0) return focusAfterRow();
    const index = Math.min(held.index, now.length - 1);
    rememberScroll(focusKey, index);
    return `${focusKey}-tile-${index}`;
  }, [held, focusAfterRow, focusKey]);
  const onHeldChoice = (choice: HeldChoice) => {
    if (!held) return;
    const { preview, index } = held;
    setHeld(null);
    if (choice === 'resume') {
      onPress(preview);
      return;
    }
    if (choice === 'remove') {
      leaveContinueWatching({ metaId: preview.id, type: preview.type });
    } else if (choice === 'details') {
      push({ name: 'details', type: preview.type, id: preview.id, preview }, () =>
        returnTile(preview.id, index, focusKey),
      );
    } else if (library.has(preview.id)) {
      void library.remove(preview.id);
    } else {
      void library.add(preview);
    }
  };

  return (
    <>
      <Row
        focusKey={focusKey}
        scrollKey={items}
        title={t('home.continueWatching')}
        shape="landscape"
        tag={
          <button
            className={styles.seeAll}
            type="button"
            tabIndex={-1}
            onClick={() => {
              if (!clickCameWithOk()) openGrid();
            }}
          >
            {t('home.seeAll')} ›
          </button>
        }
        onSeeAll={openGrid}
        items={previews}
        extras={extras}
        onItemFocus={onFocus}
        onItemPress={onPress}
        onItemLongPress={onLongPress}
      />
      {grid && previews.length > 0 && (
        <Overlay
          placement="gallery"
          gallerySection="library"
          label={t('home.continueWatching')}
          focusKey={focusKey + '-gallery'}
          defaultFocusKey={focusKey + '-grid-0'}
          returnFocusKey={focusKey}
          onClose={closeGrid}
        >
          <h1 className={styles.gridTitle}>{t('home.continueWatching')}</h1>
          <div className={styles.gridViewport}>
            <div
              className={styles.gridTrack}
              style={{ transform: 'translateY(' + -CONTINUE_PITCH * firstRow + 'px)' }}
            >
              {previews.map((preview, i) => (
                <Tile
                  key={items[i]!.videoId}
                  focusKey={focusKey + '-grid-' + i}
                  index={i}
                  item={preview}
                  shape="landscape"
                  extra={extras[i]!}
                  left={(i % CONTINUE_COLUMNS) * 556}
                  top={CONTINUE_PITCH * Math.floor(i / CONTINUE_COLUMNS)}
                  loadingLabel={t('home.loadingTile')}
                  onTileFocus={reveal}
                  onTilePress={() => {
                    closeGrid();
                    onPress(preview);
                  }}
                  onTileLongPress={() => {
                    closeGrid();
                    onLongPress(preview, focusKey);
                  }}
                />
              ))}
            </div>
          </div>
        </Overlay>
      )}
      {held && (
        <Menu
          cover={{
            rows: 4,
            category: 'Home & discovery',
            src: held.preview.background ?? held.preview.poster,
          }}
          focusKey="continue-menu"
          title={held.preview.name}
          options={heldOptions(t, held.preview)}
          selected={undefined}
          returnFocusKey={menuReturn}
          onSelect={(value) => onHeldChoice(value as HeldChoice)}
          onClose={() => setHeld(null)}
        />
      )}
    </>
  );
});
