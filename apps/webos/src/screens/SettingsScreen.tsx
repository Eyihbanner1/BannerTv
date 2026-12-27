import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import type { ComponentProps } from 'react';
import { MAIN_PROFILE_ID } from '@bannertv/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import appinfo from '../../webos-meta/appinfo.json';
import { push } from '../app/router';
import { useScreenFocus } from '../app/use-screen-focus';
import { Button } from '../components/Button';
import { Overlay } from '../components/Overlay';
import { Menu } from '../components/Menu';
import { serviceStatus } from '../data/api';
import { homebrewUpdatesShown } from '../data/homebrew';
import { type Preferences, preferences, setPreference } from '../data/preferences';
import { HouseholdMenu } from './HouseholdMenu';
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
  'settings-addons': 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6m-3-3v6',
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
function Setting({
  checked,
  caption,
  ...button
}: ComponentProps<typeof Button> & { checked?: boolean; caption?: string }) {
  return (
    <Button
      block
      onFocus={({ node }) => {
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
        <span>{caption ?? button.label}</span>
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

type Open =
  'streamChoice' | 'probing' | 'style' | 'sharing' | 'metadata' | 'credit' | 'about' | null;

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
  useScreenFocus('settings-profiles');
  // The account is Main's to manage: other profiles, kids or not, never see it (ADR 0006).
  const isMain = activeProfileId.get() === MAIN_PROFILE_ID;
  const showUpdates = homebrewUpdatesShown();
  const account = isMain && section.shown;
  const allowSharing = !activeProfile()?.pin;
  const leftColumn = [
    'profiles',
    'stream-choice',
    'subtitle-style',
    'addons',
    'stream-helper',
    ...(allowSharing ? ['recommendations'] : []),
    'about',
    'probing',
    'still-watching',
    'next-at-credits',
  ];
  const rightColumn = [
    'home-rows',
    'languages',
    account ? 'account' : 'subdl',
    'metadata',
    'phone-watch',
    'diagnostics',
    'lab',
    ...(account ? ['subdl'] : []),
    ...(service.trakt ? ['trakt'] : []),
    ...(service.tmdb ? ['tmdb'] : []),
    ...(showUpdates ? ['homebrew'] : []),
  ];
  const columnArrow = (key: string) => (direction: string) => {
    const left = leftColumn.includes(key);
    const column = left ? leftColumn : rightColumn;
    const other = left ? rightColumn : leftColumn;
    const index = column.indexOf(key);
    if (left && direction === 'left') return true;
    if (!left && direction === 'right') return false;
    const next =
      direction === 'up' || direction === 'down'
        ? column[index + (direction === 'up' ? -1 : 1)]
        : other[index];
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
      <div className={settings.grid}>
        <div className={settings.left}>
          <Setting
            onArrowPress={columnArrow('profiles')}
            focusKey="settings-profiles"
            label={t('profiles.title')}
            onPress={() => push({ name: 'profiles' })}
          />
          <Setting
            onArrowPress={columnArrow('stream-choice')}
            caption="Playback"
            focusKey="settings-stream-choice"
            label={t('settings.streamChoice', {
              value: t(`settings.streamChoiceValue.${prefs.streamChoice}`),
            })}
            onPress={() => setOpen('streamChoice')}
          />
          <Setting
            onArrowPress={columnArrow('subtitle-style')}
            focusKey="settings-subtitle-style"
            label={t('player.style')}
            onPress={() => setOpen('style')}
          />
          <Setting
            onArrowPress={columnArrow('addons')}
            focusKey="settings-addons"
            label={t('rail.addons')}
            onPress={() => push({ name: 'addons' })}
          />
          <Setting
            onArrowPress={columnArrow('stream-helper')}
            focusKey="settings-stream-helper"
            label={t('settings.streamHelper')}
            onPress={() => push({ name: 'stream-helper' })}
          />
          {allowSharing && (
            <Setting
              onArrowPress={columnArrow('recommendations')}
              caption="Household recommendations"
              focusKey="settings-recommendations"
              label={t('recommendations.sharing')}
              onPress={() => {
                setOpen('sharing');
              }}
            />
          )}
          <Setting
            onArrowPress={columnArrow('about')}
            focusKey="settings-about"
            label="About & updates"
            onPress={() => setOpen('about')}
          />
          <Setting
            onArrowPress={columnArrow('probing')}
            focusKey="settings-probing"
            label={t('settings.probing', { value: t(`settings.probingValue.${prefs.probing}`) })}
            onPress={() => setOpen('probing')}
          />
          <Setting
            onArrowPress={columnArrow('still-watching')}
            focusKey="settings-still-watching"
            checked={prefs.stillWatching}
            label={t('settings.stillWatching', {
              value: t(prefs.stillWatching ? 'common.on' : 'common.off'),
            })}
            onPress={() => setPreference('stillWatching', !prefs.stillWatching)}
          />
          <Setting
            onArrowPress={columnArrow('next-at-credits')}
            focusKey="settings-next-at-credits"
            checked={prefs.nextAtCredits}
            label={t('settings.nextAtCredits', {
              value: t(prefs.nextAtCredits ? 'common.on' : 'common.off'),
            })}
            onPress={() => setPreference('nextAtCredits', !prefs.nextAtCredits)}
          />
        </div>
        <div className={settings.right}>
          <Setting
            onArrowPress={columnArrow('home-rows')}
            focusKey="settings-home-rows"
            label={t('homeRows.title')}
            onPress={() => push({ name: 'home-rows' })}
          />
          <Setting
            onArrowPress={columnArrow('languages')}
            caption="Languages & picture"
            focusKey="settings-languages"
            label={t('languages.title')}
            onPress={() => push({ name: 'languages' })}
          />
          {account && (
            <Setting
              onArrowPress={columnArrow('account')}
              focusKey="settings-account"
              label={t('settings.account')}
              onPress={() => push({ name: 'account' })}
            />
          )}
          {!account && (
            <Setting
              onArrowPress={columnArrow('subdl')}
              focusKey="settings-subdl"
              label={t('settings.subdl', {
                value: t(
                  subdlValue === 'refused' ? 'settings.subdlRefused' : `common.${subdlValue}`,
                ),
              })}
              onPress={() => push({ name: 'subdl' })}
            />
          )}
          <Setting
            onArrowPress={columnArrow('metadata')}
            focusKey="settings-metadata"
            label="Metadata & services"
            onPress={() => setOpen('metadata')}
          />
          <Setting
            onArrowPress={columnArrow('phone-watch')}
            caption="Play from phone"
            focusKey="settings-phone-watch"
            label={t('phoneWatch.receive')}
            onPress={() => push({ name: 'phone-watch' })}
          />
          <Setting
            onArrowPress={columnArrow('diagnostics')}
            focusKey="settings-diagnostics"
            label={t('settings.diagnostics')}
            onPress={() => push({ name: 'diagnostics' })}
          />
          <Setting
            onArrowPress={columnArrow('lab')}
            focusKey="settings-lab"
            label={t('settings.lab')}
            onPress={() => push({ name: 'lab' })}
          />
          {account && (
            <Setting
              onArrowPress={columnArrow('subdl')}
              focusKey="settings-subdl"
              label={t('settings.subdl', {
                value: t(
                  subdlValue === 'refused' ? 'settings.subdlRefused' : `common.${subdlValue}`,
                ),
              })}
              onPress={() => push({ name: 'subdl' })}
            />
          )}
          {service.trakt && (
            <Setting
              onArrowPress={columnArrow('trakt')}
              focusKey="settings-trakt"
              label={t('settings.trakt')}
              onPress={() => push({ name: 'trakt' })}
            />
          )}
          {service.tmdb && (
            <Setting
              onArrowPress={columnArrow('tmdb')}
              focusKey="settings-tmdb"
              checked={prefs.tmdb}
              label={t('settings.tmdb', { value: t(prefs.tmdb ? 'common.on' : 'common.off') })}
              onPress={() => setPreference('tmdb', !prefs.tmdb)}
            />
          )}
          {showUpdates && <HomebrewUpdates onArrowPress={columnArrow('homebrew')} />}
        </div>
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
            ...(service.tmdb && prefs.tmdb ? [{ value: 'credit', label: 'TMDB attribution' }] : []),
          ]}
          onSelect={(v) => {
            if (v === 'credit') {
              setOpen('credit');
              return;
            }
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
      {open === 'credit' && (
        <Overlay
          focusKey="settings-credit"
          label="TMDB attribution"
          defaultFocusKey="settings-credit-done"
          returnFocusKey="settings-metadata"
          onClose={() => setOpen('metadata')}
          placement="center"
        >
          <h2>TMDB attribution</h2>
          <p className={settings.credit}>{t('settings.tmdbCredit')}</p>
          <Button
            focusKey="settings-credit-done"
            label={t('common.done')}
            onPress={() => setOpen('metadata')}
          />
        </Overlay>
      )}
      {open === 'about' && (
        <Menu
          cover={{ rows: 7, category: 'Settings & support' }}
          focusKey="settings-version"
          title="About & updates"
          selected={undefined}
          returnFocusKey="settings-about"
          options={[
            {
              value: 'version',
              label: 'App version',
              detail: appinfo.title + ' · ' + appinfo.version,
            },
            { value: 'id', label: 'Application ID', detail: appinfo.id },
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
      <div className={settings.heading}>
        <p className={styles.muted}>
          {t('settings.about', { title: appinfo.title, version: appinfo.version, id: appinfo.id })}
        </p>
        {service.tmdb && prefs.tmdb && <p className={styles.muted}>{t('settings.tmdbCredit')}</p>}
      </div>
      {open === 'sharing' && (
        <HouseholdMenu
          returnFocusKey="settings-recommendations"
          onClose={() => setOpen((old) => (old === 'sharing' ? null : old))}
        />
      )}
      {open === 'streamChoice' && (
        <Menu
          cover={{ rows: 6, category: 'Settings & support' }}
          focusKey="settings-stream-choice-menu"
          title="Playback preferences"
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
          title="Test stream links"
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
