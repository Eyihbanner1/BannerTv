import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import type { ComponentProps } from 'react';
import { MAIN_PROFILE_ID } from '@bannertv/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import appinfo from '../../webos-meta/appinfo.json';
import { push } from '../app/router';
import { useScreenFocus } from '../app/use-screen-focus';
import { Button } from '../components/Button';
import { Menu } from '../components/Menu';
import { serviceStatus } from '../data/api';
import { homebrewUpdatesShown } from '../data/homebrew';
import { type Preferences, preferences, setPreference } from '../data/preferences';
import { shareGenres, signals } from '../data/recommendation-signals';
import {
  activeProfile,
  activeProfileId,
  isKidsProfile,
  profileSwitcher,
  profiles,
} from '../data/profiles';
import { subdlKey } from '../data/subdl';
import { accountSection, checkAccountSection } from '../data/sync';
import { SubtitleStylePanel } from './player/SubtitleStylePanel';
import { HomebrewUpdates } from './settings/HomebrewUpdates';
import { subdlSettingsValue } from './settings/subdl-status';
import styles from './Screen.module.css';
import settings from './SettingsScreen.module.css';

const glyphs: Record<string, string> = {
  'settings-stream-choice': 'M7 4l13 8-13 8Z',
  'settings-probing': 'M3 11h4l3-8 4 18 3-10h4',
  'settings-subtitle-style': 'M2 5h20v14H2zM5 12h2m3 0h9M5 15h8m3 0h3',
  'settings-still-watching': 'M2 12Q12 -3 22 12Q12 27 2 12ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  'settings-next-at-credits': 'M5 5l11 7-11 7ZM19 5v14',
  'settings-diagnostics': 'M2 12h5l3-9 4 18 3-9h5',
  'settings-lab': 'M8 3h8m-6 0v7L4 20h16l-6-10V3M8 14h8',
  'settings-stream-helper': 'M4 5h16v12H4zM7 21h10m-5-4v4',
  'settings-languages': 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q6 7 0 14',
  'settings-recommendations': 'M12 21L4 13C-2 5 7 0 12 7C17 0 26 5 20 13Z',
  'settings-profiles':
    'M8 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8ZM1 21a7 7 0 0 1 14 0m0-17q7 4 0 7m2 3q5 1 5 7',
  'settings-home-rows': 'M3 4h18v6H3zM3 14h18v6H3z',
  'settings-account': 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  'settings-subdl': 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  'settings-trakt': 'M3 12l6 6L21 5',
  'settings-tmdb': 'M3 4h18v16H3zM3 10h18M7 4v6m5-6v6m5-6v6',
  'settings-about': 'M12 2a10 10 0 1 0 .01 0M12 7v1m0 4v5',
  'settings-metadata': 'M3 5h18v14H3zM7 9h10M7 14h7',
  'settings-phone-watch': 'M6 2h12v20H6zM11 19h2',
};
// Keep the full translated label (including the current value) for the remote
// and screen readers. The indicator is just a second, visual cue.
function Setting({ checked, ...button }: ComponentProps<typeof Button> & { checked?: boolean }) {
  return (
    <Button
      block
      onFocus={({ node }) => {
        if (
          node.parentElement?.scrollHeight &&
          node.parentElement.scrollHeight > node.parentElement.clientHeight
        )
          node.scrollIntoView({ block: 'nearest' });
      }}
      {...button}
    >
      <span className={settings.setting}>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={glyphs[button.focusKey]} />
        </svg>
        <span>{button.label}</span>
        {checked === undefined ? (
          <span aria-hidden="true" className={settings.arrow} />
        ) : (
          <span
            aria-hidden="true"
            className={checked ? `${settings.toggle} ${settings.on}` : settings.toggle}
          />
        )}
      </span>
    </Button>
  );
}

const STREAM_CHOICES: ReadonlyArray<Preferences['streamChoice']> = ['quality', 'fast'];
const PROBING: ReadonlyArray<Preferences['probing']> = ['auto', 'on', 'off'];

type Open = 'streamChoice' | 'probing' | 'style' | 'sharing' | 'metadata' | 'about' | null;

/** A kids profile's Settings: only how subtitles look. */
function KidsSettings() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useScreenFocus('settings-subtitle-style');
  return (
    <div data-choices="2" className={[styles.screen, styles.gallery].join(' ')}>
      <h1 className={styles.pageCover}>
        <small>Profiles &amp; setup</small>Kids settings
      </h1>
      <p className={styles.lead}>{t('settings.kidsLead')}</p>
      <div className={styles.column}>
        <Setting
          focusKey="settings-subtitle-style"
          label={t('player.style')}
          onPress={() => setOpen(true)}
        />
        {profiles.get().profiles.length > 1 && (
          <Setting
            focusKey="settings-kids-switch"
            label="Switch profile"
            onPress={() => profileSwitcher.set(true)}
          />
        )}
      </div>
      <p className={styles.muted}>
        {t('settings.about', { title: appinfo.title, version: appinfo.version, id: appinfo.id })}
      </p>
      {open && (
        <SubtitleStylePanel
          returnFocusKey="settings-subtitle-style"
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

export function SettingsScreen() {
  return isKidsProfile() ? <KidsSettings /> : <FullSettings />;
}

function FullSettings() {
  const { t } = useTranslation();
  const prefs = useSyncExternalStore(preferences.subscribe, preferences.get);
  const service = useSyncExternalStore(serviceStatus.subscribe, serviceStatus.get);
  const section = useSyncExternalStore(accountSection.subscribe, accountSection.get);
  const subdlRecord = useSyncExternalStore(subdlKey.subscribe, subdlKey.get);
  const subdlValue = subdlSettingsValue(subdlRecord);
  const [open, setOpen] = useState<Open>(null);
  const [shareError, setShareError] = useState(false);
  const { sharing } = useSyncExternalStore(signals.subscribe, signals.get);
  useScreenFocus('settings-stream-choice');
  // The account is Main's to manage: other profiles, kids or not, never see it (ADR 0006).
  const isMain = activeProfileId.get() === MAIN_PROFILE_ID;
  const showUpdates = homebrewUpdatesShown();
  // The update status can span several lines. Distance-based navigation can
  // otherwise jump across the gutter to Playback Lab instead of scrolling.
  const rightColumn = [
    'profiles',
    'home-rows',
    ...(isMain && section.shown ? ['account'] : []),
    'subdl',
    ...(service.trakt ? ['trakt'] : []),
    ...(service.tmdb ? ['tmdb'] : []),
    ...(showUpdates ? ['homebrew'] : []),
    'phone-watch',
    'metadata',
    'about',
  ];
  const columnArrow = (key: string) => (direction: string) => {
    if (direction === 'left' && (key === 'trakt' || key === 'tmdb')) {
      void setFocus('settings-diagnostics');
      return false;
    }
    if (direction !== 'up' && direction !== 'down') return true;
    const next = rightColumn[rightColumn.indexOf(key) + (direction === 'down' ? 1 : -1)];
    if (next) void setFocus('settings-' + next);
    return false;
  };
  useEffect(() => {
    if (isMain) checkAccountSection();
  }, [isMain]);

  return (
    <div className={[styles.screen, settings.page].join(' ')}>
      <h1 className={styles.title}>{t('rail.settings')}</h1>
      <p className={`${styles.lead} ${settings.lead}`}>{t('settings.lead')}</p>
      <div className={`${styles.column} ${settings.left}`}>
        <h2 className={settings.heading}>{t('settings.playback')}</h2>
        <Setting
          focusKey="settings-stream-choice"
          label={t('settings.streamChoice', {
            value: t(`settings.streamChoiceValue.${prefs.streamChoice}`),
          })}
          onPress={() => setOpen('streamChoice')}
        />
        <Setting
          focusKey="settings-probing"
          label={t('settings.probing', { value: t(`settings.probingValue.${prefs.probing}`) })}
          onPress={() => setOpen('probing')}
        />
        <Setting
          focusKey="settings-subtitle-style"
          label={t('player.style')}
          onPress={() => setOpen('style')}
        />
        <Setting
          focusKey="settings-still-watching"
          checked={prefs.stillWatching}
          label={t('settings.stillWatching', {
            value: t(prefs.stillWatching ? 'common.on' : 'common.off'),
          })}
          onPress={() => setPreference('stillWatching', !prefs.stillWatching)}
        />
        <Setting
          focusKey="settings-next-at-credits"
          checked={prefs.nextAtCredits}
          label={t('settings.nextAtCredits', {
            value: t(prefs.nextAtCredits ? 'common.on' : 'common.off'),
          })}
          onPress={() => setPreference('nextAtCredits', !prefs.nextAtCredits)}
        />
        <Setting
          focusKey="settings-diagnostics"
          label={t('settings.diagnostics')}
          onPress={() => push({ name: 'diagnostics' })}
        />
        <Setting
          focusKey="settings-lab"
          label={t('settings.lab')}
          onPress={() => push({ name: 'lab' })}
        />
        <Setting
          focusKey="settings-stream-helper"
          label={t('settings.streamHelper')}
          onPress={() => push({ name: 'stream-helper' })}
        />
        <Setting
          focusKey="settings-languages"
          label={t('languages.title')}
          onPress={() => push({ name: 'languages' })}
        />
        {!activeProfile()?.pin && (
          <Setting
            focusKey="settings-recommendations"
            label={t('recommendations.sharing')}
            onPress={() => {
              setShareError(false);
              setOpen('sharing');
            }}
          />
        )}
      </div>
      <div className={`${styles.column} ${settings.right}`}>
        <h2 className={settings.heading}>{t('settings.people')}</h2>
        <Setting
          focusKey="settings-profiles"
          onArrowPress={columnArrow('profiles')}
          label={t('profiles.title')}
          onPress={() => push({ name: 'profiles' })}
        />
        <Setting
          focusKey="settings-home-rows"
          onArrowPress={columnArrow('home-rows')}
          label={t('homeRows.title')}
          onPress={() => push({ name: 'home-rows' })}
        />
        {isMain && section.shown && (
          <Setting
            focusKey="settings-account"
            onArrowPress={columnArrow('account')}
            label={t('settings.account')}
            onPress={() => push({ name: 'account' })}
          />
        )}
        <h2 className={`${settings.heading} ${settings.later}`}>{t('settings.services')}</h2>
        <Setting
          focusKey="settings-subdl"
          onArrowPress={columnArrow('subdl')}
          label={t('settings.subdl', {
            value: t(subdlValue === 'refused' ? 'settings.subdlRefused' : `common.${subdlValue}`),
          })}
          onPress={() => push({ name: 'subdl' })}
        />
        {service.trakt && (
          <Setting
            focusKey="settings-trakt"
            onArrowPress={columnArrow('trakt')}
            label={t('settings.trakt')}
            onPress={() => push({ name: 'trakt' })}
          />
        )}
        {service.tmdb && (
          <Setting
            focusKey="settings-tmdb"
            onArrowPress={columnArrow('tmdb')}
            checked={prefs.tmdb}
            label={t('settings.tmdb', { value: t(prefs.tmdb ? 'common.on' : 'common.off') })}
            onPress={() => setPreference('tmdb', !prefs.tmdb)}
          />
        )}
        {/* The app's own updates have their line in this part too, on the same TVs. */}
        {showUpdates && <HomebrewUpdates onArrowPress={columnArrow('homebrew')} />}
        <Setting
          focusKey="settings-phone-watch"
          onArrowPress={columnArrow('phone-watch')}
          label={t('phoneWatch.receive')}
          onPress={() => push({ name: 'phone-watch' })}
        />
        <Setting
          focusKey="settings-metadata"
          onArrowPress={columnArrow('metadata')}
          label="Metadata & services"
          onPress={() => setOpen('metadata')}
        />
        <Setting
          focusKey="settings-about"
          onArrowPress={columnArrow('about')}
          label="About & updates"
          onPress={() => setOpen('about')}
        />
      </div>
      {open === 'metadata' && (
        <Menu
          cover={{ rows: 5, category: 'Settings & support' }}
          focusKey="settings-services"
          title="Metadata & services"
          returnFocusKey="settings-metadata"
          selected={undefined}
          options={[
            ...(service.tmdb
              ? [
                  {
                    value: 'tmdb',
                    label: t('settings.tmdb', {
                      value: t(prefs.tmdb ? 'common.on' : 'common.off'),
                    }),
                  },
                ]
              : []),
            ...(service.trakt ? [{ value: 'trakt', label: t('settings.trakt') }] : []),
            { value: 'subdl', label: 'SubDL' },
            { value: 'addons', label: 'Installed add-ons' },
          ]}
          onSelect={(v) => {
            if (v === 'tmdb') {
              setPreference('tmdb', !prefs.tmdb);
              return;
            }
            setOpen(null);
            if (v === 'trakt' && service.trakt) push({ name: 'trakt' });
            if (v === 'subdl') push({ name: 'subdl' });
            if (v === 'addons') push({ name: 'addons' });
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'about' && (
        <Menu
          cover={{ rows: 7, category: 'Settings & support' }}
          focusKey="settings-version"
          title="About & updates"
          selected={undefined}
          returnFocusKey="settings-about"
          options={[
            { value: 'version', label: appinfo.title + ' · ' + appinfo.version },
            ...(showUpdates ? [{ value: 'updates', label: t('updates.title') }] : []),
            { value: 'health', label: t('settings.diagnostics') },
            { value: 'close', label: 'Done' },
          ]}
          onSelect={(v) => {
            setOpen(null);
            if (v === 'updates') requestAnimationFrame(() => void setFocus('settings-homebrew'));
            if (v === 'health') push({ name: 'diagnostics' });
          }}
          onClose={() => setOpen(null)}
        />
      )}
      <div className={settings.about}>
        <p className={styles.muted}>
          {t('settings.about', { title: appinfo.title, version: appinfo.version, id: appinfo.id })}
        </p>
        {service.tmdb && prefs.tmdb && <p className={styles.muted}>{t('settings.tmdbCredit')}</p>}
      </div>
      {open === 'sharing' && (
        <Menu
          cover={{
            rows: 3,
            category: 'Settings & support',
            status: t('recommendations.sharing') + ' · ' + t(sharing ? 'common.on' : 'common.off'),
          }}
          focusKey="settings-sharing"
          title={t(shareError ? 'recommendations.failed' : 'recommendations.shareTitle')}
          options={[
            { value: 'off', label: t('recommendations.off') },
            { value: 'on', label: t('recommendations.on') },
          ]}
          selected={sharing ? 'on' : 'off'}
          returnFocusKey="settings-recommendations"
          onSelect={(value) => {
            void shareGenres(value === 'on').then((saved) => {
              if (saved) setOpen((old) => (old === 'sharing' ? null : old));
              else setShareError(true);
            });
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'streamChoice' && (
        <Menu
          cover={{ rows: 6, category: 'Settings & support' }}
          focusKey="settings-stream-choice-menu"
          title={t('settings.streamChoiceTitle')}
          options={[
            ...STREAM_CHOICES.map((value) => ({
              value,
              label: t(`settings.streamChoiceValue.${value}`),
            })),
            {
              value: 'probing',
              label: t('settings.probing', { value: t(`settings.probingValue.${prefs.probing}`) }),
            },
            {
              value: 'stillWatching',
              label: t('settings.stillWatching', {
                value: t(prefs.stillWatching ? 'common.on' : 'common.off'),
              }),
            },
            {
              value: 'nextAtCredits',
              label: t('settings.nextAtCredits', {
                value: t(prefs.nextAtCredits ? 'common.on' : 'common.off'),
              }),
            },
            { value: 'languages', label: t('languages.title') },
          ]}
          selected={prefs.streamChoice}
          returnFocusKey="settings-stream-choice"
          onSelect={(value) => {
            if (value === 'probing') {
              setOpen('probing');
              return;
            }
            if (value === 'stillWatching' || value === 'nextAtCredits') {
              setPreference(value, !prefs[value]);
              return;
            }
            if (value === 'languages') {
              setOpen(null);
              push({ name: 'languages' });
              return;
            }
            setPreference('streamChoice', value as Preferences['streamChoice']);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'probing' && (
        <Menu
          cover={{ rows: 4, category: 'Settings & support' }}
          focusKey="settings-probing-menu"
          title={t('settings.probingTitle')}
          options={PROBING.map((value) => ({ value, label: t(`settings.probingValue.${value}`) }))}
          selected={prefs.probing}
          returnFocusKey="settings-probing"
          onSelect={(value) => {
            setPreference('probing', value as Preferences['probing']);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'style' && (
        <SubtitleStylePanel
          returnFocusKey="settings-subtitle-style"
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
