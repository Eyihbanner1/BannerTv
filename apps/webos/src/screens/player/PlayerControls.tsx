import { liveFraction, type LiveWindow } from '@bannertv/core';
import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Pressable } from '../../components/Pressable';
import { markActivity } from '../../navigation/activity';
import { answeredOk, clickCameWithOk } from '../../navigation/ok-click';
import { inputMode } from '../../platform/input-mode';
import { formatClock, formatTime } from '../../player/media';
import { SeekPreview, type PreviewSource } from './SeekPreview';
import { verticalTarget } from './player-direction';
import { PlayerIcon, type PlayerIconName } from './PlayerIcon';
import styles from './PlayerScreen.module.css';

/** How far beside the bar the pointer still reaches its start or end. */
const BAR_REACH_PX = 16;
/** How often the clock is read while the controls show. */
const CLOCK_TICK_MS = 5000;
/** Where the transport sits: five places, 183 px apart, Play and Pause in the middle. */
const TRANSPORT_SLOT_PX = 183;

/** One control: a transport icon with its name under it, or a tool chip. */
export interface PlayerAction {
  focusKey: string;
  icon: PlayerIconName;
  /** Its name, shown and read by Audio Guidance. */
  label: string;
  /** On a tool, what is on now: "English", "1080p". */
  value?: string;
  /** Why it can't be used now. It keeps its place, dimmed, and says this when focused. */
  unavailable?: string;
  /** The coloured key on the remote that does the same. */
  colourKey?: 'blue';
  onPress: () => void;
}

interface PlayerControlsProps {
  preview: PreviewSource;
  health?: import('../../player/sports-buffer').SportsHealth | null;
  visible: boolean;
  title: string;
  sports?: boolean;
  subtitle?: string;
  /** Resolution, HDR and sound, as badges. */
  facts: readonly string[];
  live: boolean;
  /** On a broadcast, what it keeps and where live is, when the engine can tell. */
  liveWindow: LiveWindow | null;
  /** Seconds behind live on a broadcast; 0 while it plays live. */
  behind: number;
  position: number;
  duration: number;
  /** The playback speed, which brings the end nearer or further. */
  rate: number;
  /** Where a scrub would land, while the viewer is moving along the bar. */
  scrubTo: number | null;
  /** Start over, back 10 s, Play or Pause, forward 10 s, Next episode; null leaves a place empty. */
  transport: readonly (PlayerAction | null)[];
  tools: readonly PlayerAction[];
  onMore: () => void;
  onSpeed: () => void;
  onScrub: (direction: -1 | 1, repeats: number) => void;
  /** OK on the bar. */
  onCommit: () => void;
  /** A click on the bar, in seconds. */
  onSeekTo: (seconds: number) => void;
  /** The back arrow at the top left: the same as Back with the controls hidden. */
  onLeave: () => void;
  /**
   * Skip intro or Skip recap, while one plays: a button just above the right
   * end of the bar, reached with Up from it, so nothing in the rows moves.
   */
  skip?: { label: string; onPress: () => void };
}

/** Skip intro's place above the bar, and the bar's: Up and Down go between them. */
const SKIP_KEY = 'player-skip-chrome';
const SEEK_KEY = 'player-seek';

/**
 * Where the video is, and where a skip will land: the time played, the bar
 * and the time left. On a broadcast LIVE takes the place of the time played,
 * its dot red only while it plays live, and the bar is what the broadcast
 * keeps, with how far behind live it is on the right. Left and Right skip,
 * OK lands a skip at once; the pointer shows the time under it and a click
 * jumps there. The whole height of the 64 px row is the pointer's target,
 * across the bar but not the times beside it.
 */
function SeekBar({
  preview,
  position,
  duration,
  scrubTo,
  onScrub,
  onCommit,
  onSeekTo,
  live,
  liveWindow,
  behind,
  skipAbove,
}: Pick<
  PlayerControlsProps,
  | 'preview'
  | 'position'
  | 'duration'
  | 'scrubTo'
  | 'onScrub'
  | 'onCommit'
  | 'onSeekTo'
  | 'live'
  | 'liveWindow'
  | 'behind'
> & { skipAbove: boolean }) {
  const { t } = useTranslation();
  // Whether the pointer is over the row, where its OK is a click.
  const pointerOver = useRef(false);
  const { ref, focused, focusSelf } = useFocusable<object, HTMLDivElement>({
    focusKey: SEEK_KEY,
    accessibilityLabel: t('player.seek'),
    onArrowPress: (direction, _props, details) => {
      if (direction === 'left' || direction === 'right') {
        onScrub(direction === 'left' ? -1 : 1, (details.pressedKeys[direction] ?? 1) - 1);
        return false;
      }
      return moveVertical(SEEK_KEY, direction, skipAbove);
    },
    // The Magic Remote OK over the bar also arrives as a click, which jumps:
    // the key press must not play or pause as well.
    onEnterPress: () => {
      if (inputMode.get() === 'pointer' && pointerOver.current) return;
      answeredOk();
      onCommit();
    },
  });
  const bar = useRef<HTMLDivElement>(null);
  // The fraction of the video under the pointer, while it is over the bar.
  const [hover, setHover] = useState<number | null>(null);
  const pointing = useSyncExternalStore(inputMode.subscribe, inputMode.get) === 'pointer';
  // An arrow hides the pointer without it leaving the bar, so no mouseleave
  // comes: the time goes now, and only a move over the bar brings it back.
  useEffect(
    () =>
      inputMode.subscribe(() => {
        if (inputMode.get() !== 'pointer') setHover(null);
      }),
    [],
  );
  // What the bar spans: the video, or on a broadcast what it keeps, up to live.
  const kept = live ? liveWindow : null;
  // While a skip moves along a broadcast, how far behind live it will land:
  // within the engine's slack of live, it lands live.
  const scrubBehind = kept && scrubTo !== null ? Math.max(0, kept.live - scrubTo) : null;
  const shownBehind =
    scrubBehind === null ? behind : scrubBehind <= Math.max(0, kept?.slack ?? 0) ? 0 : scrubBehind;
  const from = kept ? kept.start : 0;
  const span = kept ? kept.live - kept.start : live ? 0 : duration;
  const fractionAt = (event: MouseEvent): number | null => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !(span > 0)) return null;
    // A little either side of the bar reaches its ends; the times beside it are not a target.
    const x = event.clientX - rect.left;
    if (x < -BAR_REACH_PX || x > rect.width + BAR_REACH_PX) return null;
    return Math.max(0, Math.min(1, x / rect.width));
  };
  const shown = scrubTo ?? position;
  const share = (at: number) =>
    kept ? liveFraction(kept, at) : span > 0 ? Math.max(0, Math.min(1, at / span)) : 0;
  const fraction = share(shown);
  const played = share(position);
  const behindLive = live && shownBehind > 0;
  const target =
    hover !== null && pointing && focused ? hover : scrubTo !== null && focused ? fraction : null;
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={-1}
      data-focus-key="player-seek"
      data-focused={focused ? 'true' : undefined}
      aria-label={t('player.seek')}
      aria-valuetext={
        !live
          ? formatTime(shown)
          : behindLive
            ? t('player.behindLive', { time: formatTime(shownBehind) })
            : t('player.atLive')
      }
      className={focused ? `${styles.seek} ${styles.seekFocused}` : styles.seek}
      onMouseMove={(event) => {
        if (inputMode.get() !== 'pointer') return;
        pointerOver.current = true;
        setHover(fractionAt(event));
        if (!focused) {
          markActivity();
          focusSelf();
        }
      }}
      onMouseLeave={() => {
        pointerOver.current = false;
        setHover(null);
      }}
      onClick={(event) => {
        // Not the click of an OK something else answered, such as the one that brought the bar up.
        if (clickCameWithOk()) return;
        const at = fractionAt(event);
        if (at !== null) onSeekTo(from + at * span);
      }}
    >
      {live ? (
        <span className={styles.time}>
          <span className={behindLive ? `${styles.live} ${styles.liveBehind}` : styles.live}>
            <span className={styles.liveDot} />
            {t('player.live')}
          </span>
        </span>
      ) : (
        <span className={styles.time}>{formatTime(shown)}</span>
      )}
      <div ref={bar} className={styles.seekTarget}>
        <div data-preview={(!live && target !== null) || undefined} className={styles.bar}>
          <div
            className={styles.hoverTime}
            aria-hidden="true"
            style={{
              left: Math.min(1, Math.max(0, target ?? 0)) * 100 + '%',
              display: target === null ? 'none' : 'block',
            }}
          >
            {!live && <SeekPreview source={preview} at={target === null ? null : target * span} />}
            {target !== null && (
              <span>
                {kept ? '−' + formatTime((1 - target) * span) : formatTime(target * span)}
              </span>
            )}
          </div>
          <div className={styles.played} style={{ width: `${played * 100}%` }} />
          {scrubTo !== null && (
            <div
              className={styles.scrubbed}
              style={{
                left: `${Math.min(played, fraction) * 100}%`,
                width: `${Math.abs(fraction - played) * 100}%`,
              }}
            />
          )}
          <div className={styles.thumb} style={{ left: `${fraction * 100}%` }} />
        </div>
      </div>
      <span className={`${styles.time} ${styles.timeLeft}`}>
        {behindLive
          ? `−${formatTime(shownBehind)}`
          : !live && duration > 0
            ? `−${formatTime(Math.max(0, duration - shown))}`
            : ''}
      </span>
    </div>
  );
}

/** The time now, to the last tick, read every few seconds while `active`. */
function useNow(active: boolean): number {
  return useSyncExternalStore(active ? subscribeClock : subscribeNever, readTick) * CLOCK_TICK_MS;
}
function subscribeClock(listener: () => void): () => void {
  const timer = window.setInterval(listener, CLOCK_TICK_MS);
  return () => window.clearInterval(timer);
}
function subscribeNever(): () => void {
  return () => undefined;
}
function readTick(): number {
  return Math.floor(Date.now() / CLOCK_TICK_MS);
}

function classes(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

/**
 * A round transport icon with its name under it. A control that can't be
 * used now stays in its place, dimmed, and says why when focused.
 */
function moveVertical(key: string, direction: string, skip = false) {
  if (direction !== 'up' && direction !== 'down') return true;
  const target = verticalTarget(key, direction === 'down', skip);
  if (target) void setFocus(target);
  return false;
}
function headerArrow(key: string, direction: string) {
  if (direction === 'left') void setFocus('player-back');
  else if (direction === 'right') void setFocus('player-more-toggle');
  else return moveVertical(key, direction);
  return false;
}

function TransportButton({
  action,
  index,
  skip,
  showSides,
}: {
  action: PlayerAction;
  index: number;
  skip: boolean;
  showSides: (visible: boolean) => void;
}) {
  const large = action.icon === 'play' || action.icon === 'pause';
  const dim = action.unavailable !== undefined;
  return (
    <Pressable
      focusKey={action.focusKey}
      label={dim ? `${action.label}. ${action.unavailable}` : action.label}
      className={classes(styles.transportButton, large && styles.transportLarge, dim && styles.dim)}
      focusedClassName={styles.transportFocused}
      style={{ left: index * TRANSPORT_SLOT_PX }}
      onFocus={() => showSides(!large)}
      onArrowPress={(direction) => moveVertical(action.focusKey, direction, skip)}
      onPress={dim ? undefined : action.onPress}
    >
      <span className={styles.disc}>
        <PlayerIcon name={action.icon} size={large ? 70 : 54} />
      </span>
      <span className={styles.transportName}>{action.label}</span>
      {dim && <span className={styles.reason}>{action.unavailable}</span>}
    </Pressable>
  );
}

/**
 * A tool: its icon, its name and what is on now, with the coloured key that
 * opens it. One that can't be used says why in place of the value, so the
 * row keeps its width whatever has focus.
 */
function ToolChip({ action }: { action: PlayerAction }) {
  const dim = action.unavailable !== undefined;
  return (
    <Pressable
      focusKey={action.focusKey}
      label={
        dim
          ? `${action.label}. ${action.unavailable}`
          : action.value
            ? `${action.label}, ${action.value}`
            : action.label
      }
      className={classes(styles.chip, dim && styles.dim)}
      focusedClassName={styles.chipFocused}
      onArrowPress={(direction) => moveVertical(action.focusKey, direction)}
      onPress={dim ? undefined : action.onPress}
    >
      <PlayerIcon name={action.icon} size={32} />
      <span className={styles.chipLabel}>{action.label}</span>
      {dim ? (
        <span className={styles.reason}>{action.unavailable}</span>
      ) : (
        action.value && <span className={styles.chipValue}>{action.value}</span>
      )}
      {action.colourKey && <span className={`${styles.colourKey} ${styles.blueKey}`} />}
    </Pressable>
  );
}

/**
 * A row of controls. Up or Down from the row next to it lands on `first`.
 * Left and Right stay in the row: the header has its own horizontal navigation.
 */
function ControlRow({
  focusKey,
  first,
  className,
  children,
}: {
  focusKey: string;
  first: string;
  className?: string;
  children: ReactNode;
}) {
  const { ref, focusKey: rowKey } = useFocusable<object, HTMLDivElement>({
    focusKey,
    saveLastFocusedChild: false,
    preferredChildFocusKey: first,
    isFocusBoundary: true,
    focusBoundaryDirections: ['left', 'right'],
  });
  return (
    <FocusContext.Provider value={rowKey}>
      <div ref={ref} className={className}>
        {children}
      </div>
    </FocusContext.Provider>
  );
}

/**
 * Centred transport controls above the timeline and playback tools. At the
 * top: a back arrow for the pointer, the title, three facts, the clock and
 * when it ends. Down from Pause reaches Skip when available, then the
 * timeline and the tools. Up follows the reverse order. They stay mounted
 * while hidden, so focus can land on them the moment they show.
 */
export function PlayerControls(props: PlayerControlsProps) {
  const { visible, title, subtitle, facts, transport, tools, live, duration, position } = props;
  const [expanded, showSides] = useState(false);
  const { t } = useTranslation();
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: 'player-controls',
    saveLastFocusedChild: false,
    preferredChildFocusKey: 'player-transport',
    // Skip intro is the one control here that comes and goes, and the screen
    // moves focus itself as it goes: to the bar with the controls up, to the
    // picture as they hide. Norigin's own restore, 300 ms after a focused
    // control goes, would land later still, on Pause while the controls are
    // hidden, wherever focus went meanwhile (a busy TV runs it after the move).
    autoRestoreFocus: false,
  });
  const more = tools.find((action) => action.focusKey === 'player-info-button');
  const now = useNow(visible);
  const shown = props.scrubTo ?? position;
  // Neither on a broadcast nor before the file gives its length. From the
  // clock to the millisecond, not the last tick: playing re-renders this as
  // the time left goes down, and against a tick up to 5 s old the end would
  // go back and forth over a minute. It is only text, so a render that reads
  // the clock again can only bring it up to date.
  const endsAt =
    !live && duration > 0
      ? // eslint-disable-next-line react-hooks/purity
        Math.max(now, Date.now()) + (Math.max(0, duration - shown) * 1000) / props.rate
      : null;
  const pause = transport.find((action) => action?.icon === 'play' || action?.icon === 'pause');
  return (
    <FocusContext.Provider value={focusKey}>
      <div
        ref={ref}
        className={visible ? `${styles.controls} ${styles.controlsShown}` : styles.controls}
      >
        <div className={styles.top} data-live={live || undefined} data-player-chrome>
          <Pressable
            focusKey="player-back"
            onArrowPress={(direction) => headerArrow('player-back', direction)}
            label={t('player.leave')}
            className={styles.backButton}
            focusedClassName={styles.backFocused}
            onPress={props.onLeave}
          >
            <span className={styles.disc}>
              <PlayerIcon name="back" size={44} />
            </span>
          </Pressable>
          <div className={styles.heading}>
            <h1 className={styles.title}>{title}</h1>
            {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
            {facts.length > 0 && (
              <p className={styles.facts}>
                {facts.map((fact) => (
                  <span key={fact} className={styles.fact}>
                    {fact}
                  </span>
                ))}
              </p>
            )}
            {props.health && (
              <div className={styles.sportHealth} aria-label={t('sports.protected')}>
                <strong
                  className={
                    props.health.condition === 'low' || props.health.condition === 'waiting'
                      ? styles.risk
                      : undefined
                  }
                >
                  {t(`sports.${props.health.condition}`)}
                </strong>
                {props.health.buffer !== null && (
                  <span>{t('sports.buffer', { seconds: props.health.buffer })}</span>
                )}
                {props.health.bitrate !== null && (
                  <span>{t('sports.rate', { rate: props.health.bitrate })}</span>
                )}
                {props.health.bandwidth !== null && (
                  <span>{t('sports.estimate', { rate: props.health.bandwidth })}</span>
                )}
              </div>
            )}
          </div>
          {more && (
            <Pressable
              focusKey="player-more-toggle"
              label={t('player.moreTools')}
              className={styles.more}
              focusedClassName={styles.moreFocused}
              onArrowPress={(direction) => headerArrow('player-more-toggle', direction)}
              onPress={props.onMore}
            >
              <svg
                viewBox="0 0 24 24"
                width="33"
                height="33"
                fill="currentColor"
                aria-hidden="true"
              >
                <circle cx="4" cy="12" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="20" cy="12" r="2" />
              </svg>
              {t('player.moreTools')}
            </Pressable>
          )}
          <div className={styles.clock}>
            <p className={styles.now}>{formatClock(now)}</p>
            {endsAt !== null && (
              <p className={styles.endsAt}>{t('player.endsAt', { time: formatClock(endsAt) })}</p>
            )}
          </div>
        </div>
        <div className={styles.bottom} data-player-chrome>
          {live && props.sports && (
            <div className={styles.liveEvent}>
              <b>{t('sports.liveNowLabel')}</b>
              {title}
            </div>
          )}
          <SeekBar
            preview={props.preview}
            position={position}
            duration={duration}
            scrubTo={props.scrubTo}
            live={live}
            liveWindow={props.liveWindow}
            behind={props.behind}
            onScrub={props.onScrub}
            onCommit={props.onCommit}
            onSeekTo={props.onSeekTo}
            skipAbove={!!props.skip}
          />
          {props.skip && (
            <div className={styles.skipInControls}>
              <Button
                focusKey={SKIP_KEY}
                variant="primary"
                label={props.skip.label}
                onPress={props.skip.onPress}
                onArrowPress={(direction) => moveVertical(SKIP_KEY, direction)}
              />
            </div>
          )}
          <ControlRow
            focusKey="player-transport"
            first={pause?.focusKey ?? 'player-play'}
            className={classes(styles.transport, expanded && styles.expanded)}
          >
            {transport.map(
              (action, index) =>
                action && (
                  <TransportButton
                    key={action.focusKey}
                    action={action}
                    index={index}
                    showSides={showSides}
                    skip={!!props.skip}
                  />
                ),
            )}
          </ControlRow>
          <ControlRow
            focusKey="player-tools"
            first={tools[0]?.focusKey ?? 'player-tracks-button'}
            className={classes(styles.tools, tools.length > 4 && styles.crowded)}
          >
            {tools.map((action) => (
              <Fragment key={action.focusKey}>
                <ToolChip action={action} />
                {!live && action.focusKey === 'player-quality-button' && (
                  <Pressable
                    focusKey="player-speed-button"
                    label={t('player.speed.title') + ', ' + props.rate + '×'}
                    className={styles.currentRate}
                    focusedClassName={styles.chipFocused}
                    onArrowPress={(direction) => moveVertical('player-speed-button', direction)}
                    onPress={props.onSpeed}
                  >
                    <PlayerIcon name="speed" size={30} />
                    {props.rate}×
                  </Pressable>
                )}
              </Fragment>
            ))}
          </ControlRow>
        </div>
      </div>
    </FocusContext.Provider>
  );
}
