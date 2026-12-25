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
import { activeProfile, activeProfileId, isKidsProfile } from '../data/profiles';
import { subdlKey } from '../data/subdl';
import { accountSection, checkAccountSection } from '../data/sync';
import { SubtitleStylePanel } from './player/SubtitleStylePanel';
import { HomebrewUpdates } from './settings/HomebrewUpdates';
import { subdlSettingsValue } from './settings/subdl-status';
import styles from './Screen.module.css';
import settings from './SettingsScreen.module.css';

// Keep the full translated label (including the current value) for the remote
// and screen readers. The indicator is just a second, visual cue.
function Setting({ checked, ...button }: ComponentProps<typeof Button> & { checked?: boolean }) {
  return (
    <Button block {...button}>
      <span className={settings.setting}>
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

type Open = 'streamChoice' | 'probing' | 'style' | 'sharing' | null;

/** A kids profile's Settings: only how subtitles look. */
function KidsSettings() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useScreenFocus('settings-subtitle-style');
  return (
    <div className={styles.screen}>
      <h1 className={styles.title}>{t('rail.settings')}</h1>
      <p className={styles.lead}>{t('settings.kidsLead')}</p>
      <div className={styles.column}>
        <Setting
          focusKey="settings-subtitle-style"
          label={t('player.style')}
          onPress={() => setOpen(true)}
        />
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
  const compact = showUpdates && service.trakt && service.tmdb;
  useEffect(() => {
    if (isMain) checkAccountSection();
  }, [isMain]);

  return (
    <div className={styles.screen}>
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
      <div className={`${styles.column} ${settings.right}${compact ? ` ${settings.compact}` : ''}`}>
        <h2 className={settings.heading}>{t('settings.people')}</h2>
        <Setting
          focusKey="settings-profiles"
          label={t('profiles.title')}
          onPress={() => push({ name: 'profiles' })}
        />
        <Setting
          focusKey="settings-home-rows"
          label={t('homeRows.title')}
          onPress={() => push({ name: 'home-rows' })}
        />
        {isMain && section.shown && (
          <Setting
            focusKey="settings-account"
            label={t('settings.account')}
            onPress={() => push({ name: 'account' })}
          />
        )}
        <h2 className={`${settings.heading} ${settings.later}`}>{t('settings.services')}</h2>
        <Setting
          focusKey="settings-subdl"
          label={t('settings.subdl', {
            value: t(subdlValue === 'refused' ? 'settings.subdlRefused' : `common.${subdlValue}`),
          })}
          onPress={() => push({ name: 'subdl' })}
        />
        {service.trakt && (
          <Setting
            focusKey="settings-trakt"
            label={t('settings.trakt')}
            onPress={() => push({ name: 'trakt' })}
          />
        )}
        {service.tmdb && (
          <Setting
            focusKey="settings-tmdb"
            checked={prefs.tmdb}
            label={t('settings.tmdb', { value: t(prefs.tmdb ? 'common.on' : 'common.off') })}
            onPress={() => setPreference('tmdb', !prefs.tmdb)}
          />
        )}
        {/* The app's own updates have their line in this part too, on the same TVs. */}
        {showUpdates && <HomebrewUpdates />}
        <Setting
          focusKey="settings-phone-watch"
          label={t('phoneWatch.receive')}
          onPress={() => push({ name: 'phone-watch' })}
        />
      </div>
      <div className={settings.about}>
        <p className={styles.muted}>
          {t('settings.about', { title: appinfo.title, version: appinfo.version, id: appinfo.id })}
        </p>
        {service.tmdb && prefs.tmdb && <p className={styles.muted}>{t('settings.tmdbCredit')}</p>}
      </div>
      {open === 'sharing' && (
        <Menu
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
          focusKey="settings-stream-choice-menu"
          title={t('settings.streamChoiceTitle')}
          options={STREAM_CHOICES.map((value) => ({
            value,
            label: t(`settings.streamChoiceValue.${value}`),
          }))}
          selected={prefs.streamChoice}
          returnFocusKey="settings-stream-choice"
          onSelect={(value) => {
            setPreference('streamChoice', value as Preferences['streamChoice']);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'probing' && (
        <Menu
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
