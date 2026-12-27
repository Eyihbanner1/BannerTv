import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { back, currentSection, openSection, router, topRoute, SECTIONS } from '../app/router';
import { useVisibleSections } from '../app/sections';
import { clickCameWithOk } from '../navigation/ok-click';
import { hasPageCover } from './CoverRail';
import { backStack } from '../navigation/back';
import { Clock } from './Clock';
import markUrl from '../../../../brand/logo/bannertv-mark.svg';
import wordmarkUrl from '../../../../brand/logo/bannertv-lockup-horizontal.svg';
import { isKidsProfile, activeProfile, profiles, profileSwitcher } from '../data/profiles';
import { RAIL_PROFILE_FOCUS_KEY } from '../screens/profiles/ProfilePicker';
import { Avatar } from './Avatar';
import { Pressable } from './Pressable';
import { RailIcon } from './RailIcon';
import styles from './Rail.module.css';

export const RAIL_FOCUS_KEY = 'rail';

/**
 * The only global navigation. Collapsed to icons until focus enters it, and it
 * always opens on the current section rather than the last item touched.
 */
export function Rail() {
  const { t } = useTranslation();
  const section = useSyncExternalStore(router.subscribe, () => currentSection());
  const route = useSyncExternalStore(router.subscribe, () => topRoute().name);
  const gallery = useSyncExternalStore(hasPageCover.subscribe, hasPageCover.get);
  const details =
    gallery ||
    (route === 'settings' && isKidsProfile()) ||
    (route === 'settings' && !!activeProfile()?.kids) ||
    [
      'profiles',
      'profile-edit',
      'lab',
      'details',
      'event',
      'home-rows',
      'trakt',
      'subdl',
      'account',
      'stream-helper',
      'streams',
      'phone-watch',
      'languages',
    ].includes(route);
  const masthead =
    SECTIONS.some((item) => item === route) ||
    route === 'catalog' ||
    route === 'platforms' ||
    route === 'diagnostics';
  const viewer = activeProfile();
  const sections = useVisibleSections();
  const { profiles: list } = useSyncExternalStore(profiles.subscribe, profiles.get);
  // With one profile there is nobody to switch to, so no avatar.
  const profile = list.length > 1 ? activeProfile() : undefined;
  const { ref, focusKey, hasFocusedChild } = useFocusable<object, HTMLElement>({
    focusKey: RAIL_FOCUS_KEY,
    trackChildren: true,
    saveLastFocusedChild: false,
    preferredChildFocusKey: `rail-${section}`,
  });

  return (
    <FocusContext.Provider value={focusKey}>
      <nav
        ref={ref}
        aria-label={t('rail.label')}
        className={[styles.rail, hasFocusedChild && styles.expanded, details && styles.details]
          .filter(Boolean)
          .join(' ')}
      >
        <div className={styles.backdrop} />
        <img
          className={styles.logo}
          src={masthead || hasFocusedChild ? wordmarkUrl : markUrl}
          alt="BannerTV"
        />
        {viewer?.kids && !details && <span className={styles.kids}>Kids</span>}
        {hasFocusedChild && viewer && !profile && (
          <div className={styles.viewer}>
            <Avatar profile={viewer} size="small" />
            <span className={styles.label}>{viewer.name}</span>
          </div>
        )}
        {hasFocusedChild && (
          <button
            className={styles.back}
            aria-label={t('rail.goBack')}
            tabIndex={-1}
            onClick={() => {
              if (!clickCameWithOk()) void setFocus('content');
            }}
          >
            ×
          </button>
        )}
        {details && !hasFocusedChild && (
          <button
            className={styles.back}
            tabIndex={-1}
            aria-label={t('rail.goBack')}
            onClick={() => {
              if (!clickCameWithOk()) {
                if (gallery) backStack.handle();
                else back();
              }
            }}
          >
            <svg
              width="38"
              height="38"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M20 12H4m7-7-7 7 7 7" />
            </svg>
          </button>
        )}
        {(masthead || details) && route !== 'home' && viewer && (
          <div className={styles.corner} aria-hidden="true">
            <Clock />
            <Avatar profile={viewer} size="corner" />
          </div>
        )}
        <div className={styles.sections} data-compact={sections.length <= 5 || undefined}>
          {sections.map((item) => (
            <Pressable
              key={item}
              focusKey={`rail-${item}`}
              onArrowPress={(direction) => {
                if (direction === 'up' && profile && item === sections[0]) {
                  void setFocus(RAIL_PROFILE_FOCUS_KEY);
                  return false;
                }
                return true;
              }}
              label={t(`rail.${item}`)}
              className={item === section ? `${styles.item} ${styles.active}` : styles.item}
              focusedClassName={styles.focused}
              onPress={() => {
                if (item === section) void setFocus('content');
                else openSection(item);
              }}
            >
              <RailIcon section={item} />
              <span className={styles.label}>{t(`rail.${item}`)}</span>
            </Pressable>
          ))}
        </div>
        {profile && (
          <Pressable
            focusKey={RAIL_PROFILE_FOCUS_KEY}
            label={t('profiles.switch', { name: profile.name })}
            className={`${styles.item} ${styles.profile}`}
            focusedClassName={styles.focused}
            onArrowPress={(direction) => {
              if (direction === 'up') return false;
              if (direction === 'down') {
                void setFocus('rail-' + sections[0]);
                return false;
              }
              return true;
            }}
            onPress={() => profileSwitcher.set(true)}
          >
            <span className={styles.avatar}>
              <Avatar profile={profile} size="small" />
            </span>
            <span className={styles.label}>{profile.name}</span>
          </Pressable>
        )}
      </nav>
    </FocusContext.Provider>
  );
}
