import type { ContinueItem } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { Tonight } from './Tonight';
import {
  memo,
  useState,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { openSection, push } from '../../app/router';
import { useScreenActive } from '../../app/screen-slot';
import { Artwork } from '../../components/Artwork';
import { artworkUrl } from '../../components/artwork-size';
import { rowPosition } from '../../components/row-position';
import { Clock } from '../../components/Clock';
import { Avatar } from '../../components/Avatar';
import { Pressable } from '../../components/Pressable';
import { metaFacts } from '../../data/describe';
import { library } from '../../data/library';
import { activeProfile, isKidsProfile, profiles, profileSwitcher } from '../../data/profiles';
import { useHomePlay } from '../../data/use-home-play';
import { mark } from '../../platform/marks';
import { tuning } from '../../platform/tuning';
import { backdrops, firstBackdrops } from './backdrops';
import { heroItem, showWaitingHero } from './hero-item';
import styles from './Hero.module.css';

export function openDetails(item: MetaPreview): void {
  push({ name: 'details', type: item.type, id: item.id, preview: item });
}

/** How long a new backdrop takes to fade in over the old one (Hero.module.css), if it fades. */
const FADE_MS = tuning.heroFade ? 400 : 0;

const LAYER_CLASS = {
  loading: styles.backdrop,
  shown: `${styles.backdrop} ${styles.loaded}`,
  // Still drifting while it fades: a new animation would make it jump.
  gone: `${styles.backdrop} ${styles.loaded} ${styles.gone}`,
};

/**
 * The backdrop. A new one is decoded before it fades in over the old one, so
 * the hero never goes dark between titles and the fade never waits on a
 * decode. Once it is in, the old one goes, and the new one drifts slowly. A
 * title whose backdrop fails to load fades the old one out.
 */
function Backdrop({ src, retrySrc }: { src: string | undefined; retrySrc: string | undefined }) {
  const [{ layers }, dispatch] = useReducer(backdrops, undefined, () =>
    firstBackdrops(src, retrySrc),
  );
  // Before paint, so the new layer starts loading in the same frame.
  useLayoutEffect(() => dispatch({ type: 'want', src, retrySrc }), [src, retrySrc]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Once the fade is over, drop what it covered or faded out. With no fade,
  // in the same render, so no frame draws both backdrops and none draws the
  // hero twice.
  const settle = () => {
    clearTimeout(timer.current);
    if (FADE_MS === 0) dispatch({ type: 'settled' });
    else timer.current = setTimeout(() => dispatch({ type: 'settled' }), FADE_MS);
  };

  const show = (id: number, image: HTMLImageElement) => {
    const reveal = () => {
      dispatch({ type: 'shown', id });
      settle();
    };
    if (typeof image.decode === 'function') image.decode().then(reveal, reveal);
    else reveal();
  };

  // For a TV trace: a new backdrop on show, and the one it covered gone.
  const top = layers[layers.length - 1];
  const shownId = top && top.state === 'shown' ? top.id : -1;
  useLayoutEffect(() => {
    if (shownId >= 0) mark('backdrop:shown');
  }, [shownId]);
  const covering = layers.length > 1;
  const wasCovering = useRef(false);
  useLayoutEffect(() => {
    if (wasCovering.current && !covering) mark('backdrop:settled');
    wasCovering.current = covering;
  }, [covering]);

  return (
    <>
      {layers.map((layer) => (
        <Artwork
          key={layer.id}
          src={layer.src}
          retrySrc={layer.retrySrc}
          className={LAYER_CLASS[layer.state]}
          onLoad={(image) => show(layer.id, image)}
          onFail={() => {
            dispatch({ type: 'failed', id: layer.id });
            settle();
          }}
        />
      ))}
    </>
  );
}

const DETAILS = 'home-hero-details';
const ROWS = 'home-hero-rows';
const PROFILE = 'home-hero-profile';

function HeroDots() {
  const { t } = useTranslation();
  const page = useSyncExternalStore(rowPosition.subscribe, rowPosition.get);
  if (!page || page.end - page.first < 2) return null;
  const start = Math.max(page.first, Math.min(page.index - 2, page.end - 5));
  return (
    <div className={styles.dots}>
      {Array.from({ length: Math.min(5, page.end - start) }, (_, offset) => {
        const i = start + offset;
        return (
          <button
            type="button"
            key={i}
            tabIndex={-1}
            aria-current={i === page.index ? 'true' : undefined}
            className={i === page.index ? styles.current : undefined}
            aria-label={t('home.showTitle', { count: i + 1 })}
            onClick={() => void setFocus(page.key + '-tile-' + i)}
          />
        );
      })}
    </div>
  );
}

function moveTo(key: string) {
  void setFocus(key);
  return false;
}

/** The title follows the focused tile. Keep Up from a row on Details even when Play is available. */
export const Hero = memo(function Hero({
  onPicks,
  continueItems,
}: {
  onPicks: () => readonly MetaPreview[];
  continueItems: readonly ContinueItem[] | null;
}) {
  const [pool, show] = useState<readonly MetaPreview[] | null>(null);
  const { t } = useTranslation();
  const item = useSyncExternalStore(heroItem.subscribe, heroItem.get);
  const { ref, focusKey } = useFocusable<object, HTMLElement>({
    focusKey: 'home-hero',
    preferredChildFocusKey: DETAILS,
    saveLastFocusedChild: false,
  });
  const active = useScreenActive();
  const { profiles: list } = useSyncExternalStore(profiles.subscribe, profiles.get);
  const profile = activeProfile();
  const canSwitch = !!profile && list.length > 1;
  const kids = isKidsProfile();
  const up = kids ? (canSwitch ? PROFILE : 'kids-settings') : ROWS;
  const actionArrow = (direction: string) => (direction === 'up' && up ? moveTo(up) : true);
  useSyncExternalStore(library.subscribe, library.version);
  const saved = item && library.has(item.id);
  const resume = continueItems?.find(
    ({ preview }) => preview.id === item?.id && preview.type === item.type,
  );
  const {
    play: directPlay,
    cancel,
    starting,
  } = useHomePlay(item, resume, (video) => push({ name: 'player', ...video }));

  // A child request goes through Details, including its full metadata and
  // certification check. The ordinary Home playback shortcut is adult only.
  const play =
    kids && item?.type === 'movie'
      ? () => {
          if (!isKidsProfile() || heroItem.get() !== item) return;
          push({ name: 'details', type: item.type, id: item.id, preview: item, childPlay: true });
        }
      : directPlay;
  const playKey = kids ? 'kids-request-play' : 'home-hero-play';
  const facts = item ? metaFacts(t, item) : [];
  const genres = item ? item.genres.slice(0, 3) : [];
  const logo = artworkUrl(item?.logo, 'titleLogo');

  return (
    <FocusContext.Provider value={focusKey}>
      <section
        ref={ref}
        data-kids={kids || undefined}
        className={styles.hero}
        aria-label={item?.name ?? t('home.heroLoading')}
      >
        <div className={styles.art}>
          <Backdrop src={artworkUrl(item?.background, 'backdrop')} retrySrc={item?.background} />
        </div>
        {pool && !kids && <Tonight pool={pool} close={() => show(null)} />}
        <div className={styles.tools}>
          {item && !kids && (
            <Pressable
              focusKey="home-tonight"
              label="Tonight’s picks"
              className={styles.tool}
              focusedClassName={styles.focused}
              onPress={() => show(onPicks())}
            >
              Tonight’s picks
            </Pressable>
          )}
          {item && (
            <Pressable
              focusKey={kids ? 'kids-settings' : ROWS}
              label={t(kids ? 'rail.settings' : 'homeRows.title')}
              className={styles.tool}
              focusedClassName={styles.focused}
              onArrowPress={(direction) => (direction === 'down' ? moveTo(DETAILS) : true)}
              onPress={() =>
                isKidsProfile() ? openSection('settings') : push({ name: 'home-rows' })
              }
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M3 6h5m4 0h9M3 17h10m4 0h4M8 3v6m9 5v6" />
              </svg>
              {t(kids ? 'rail.settings' : 'homeRows.title')}
            </Pressable>
          )}
          {active && <Clock className={styles.clock} />}
          {profile &&
            (canSwitch && item ? (
              <Pressable
                focusKey={PROFILE}
                label={t('profiles.switch', { name: profile.name })}
                className={styles.profile}
                focusedClassName={styles.focused}
                onArrowPress={(direction) => (direction === 'down' ? moveTo(DETAILS) : true)}
                onPress={() => profileSwitcher.set(true)}
              >
                <Avatar profile={profile} size="corner" />
              </Pressable>
            ) : (
              <Avatar profile={profile} size="corner" />
            ))}
        </div>
        {item ? (
          <div className={styles.text}>
            <div className={styles.logoBox}>
              <Artwork
                key={logo}
                src={logo}
                retrySrc={item.logo}
                className={styles.logo}
                fallback={<h1 className={styles.title}>{item.name}</h1>}
              />
            </div>
            <p className={styles.facts}>
              {facts.join(' · ')}
              {genres.length > 0 && <span className={styles.genres}>{genres.join(' · ')}</span>}
            </p>
            <p className={styles.description}>{item.description}</p>
            <div
              className={styles.actions}
              data-list-first={(kids && !play) || undefined}
              onBlur={cancel}
            >
              {play && (
                <Pressable
                  focusKey={playKey}
                  label={t(
                    starting ? 'player.starting' : resume?.startAt ? 'home.resume' : 'player.play',
                  )}
                  className={`${styles.action} ${styles.primary}`}
                  focusedClassName={styles.focused}
                  onFocus={showWaitingHero}
                  onArrowPress={(direction) =>
                    direction === 'right' ? moveTo(DETAILS) : actionArrow(direction)
                  }
                  onPress={play}
                >
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M6 3.5v17l14-8.5z" />
                  </svg>
                  {t(
                    starting ? 'player.starting' : resume?.startAt ? 'home.resume' : 'player.play',
                  )}
                </Pressable>
              )}
              <Pressable
                focusKey={DETAILS}
                label={t('home.details')}
                className={play ? styles.action : `${styles.action} ${styles.primary}`}
                focusedClassName={styles.focused}
                onFocus={showWaitingHero}
                onArrowPress={(direction) =>
                  direction === 'left' && play ? moveTo(playKey) : actionArrow(direction)
                }
                onPress={() => openDetails(heroItem.get() ?? item)}
              >
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v6m0-10v2" />
                </svg>
                {t('home.moreInfo')}
              </Pressable>
              <Pressable
                focusKey="home-hero-list"
                label={t(saved ? 'library.removeLabel' : 'library.addLabel', { name: item.name })}
                className={`${styles.action} ${styles.list}`}
                focusedClassName={styles.focused}
                onFocus={showWaitingHero}
                onArrowPress={actionArrow}
                onPress={() =>
                  void (library.has(item.id) ? library.remove(item.id) : library.add(item))
                }
              >
                <svg
                  width="36"
                  height="36"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={saved ? 'M5 12.5l4.5 4.5L19 7' : 'M12 5v14M5 12h14'} />
                </svg>
                {kids && !play && t('library.myList')}
              </Pressable>
            </div>
          </div>
        ) : (
          <div className={styles.text}>
            <p className={styles.facts}>{t('home.heroLoading')}</p>
          </div>
        )}
        {active && item && !kids && <HeroDots />}
      </section>
    </FocusContext.Provider>
  );
});
