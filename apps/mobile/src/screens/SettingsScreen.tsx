import { Icon, type IconName } from '../ui/icons';
import { CoverMasthead, Masthead } from '../ui/Masthead';
import { PageGlow } from '../ui/PageGlow';
import { MAIN_PROFILE_ID } from '@bannertv/core';
import { serviceStatus } from '@tv/data/api';
import { preferences, setPreference } from '@tv/data/preferences';
import { allAddons } from '@tv/data/addons';
import { activeProfile, activeProfileId, isKidsProfile, profiles } from '@tv/data/profiles';
import { accountSection, accountState, checkAccountSection, refreshAccount } from '@tv/data/sync';
import { subdlKey } from '@tv/data/subdl';
import { traktAccount } from '@tv/data/trakt';
import { androidHelperState } from '@tv/platform/android';
import { subdlSettingsValue } from '@tv/screens/settings/subdl-status';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { statusLine } from '../data/account-text';
import { appUpdates, checkForUpdates, offerShown, restartNow } from '../runtime/app-updates';
import type { CheckPhase } from '../runtime/app-updates-plan';
import { useAccountRefresh } from './profiles/refresh';
import { Avatar } from '../ui/Avatar';
import { LanguagesSection } from './LanguagesSection';
import { ServiceReview } from './ServiceReview';
import { SendReportRow } from './SendReportRow';
import { EpisodeAlertsSection } from './EpisodeAlertsSection';
import { ListRow, PageActions } from '../ui/Button';
import { SubtitleStyleChoices, useSubtitleStyle } from '../player/SubtitleStyle';
import { Sheet, SheetOption } from '../ui/Sheet';
import { colors, gutter, radius, space, type } from '../ui/theme';

type Detail = 'playback' | 'languages' | 'alerts' | 'services' | 'app';

function SettingsPage({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet visible page={{ category: 'Settings & support' }} title={title} onClose={onClose}>
      <View style={styles.detailContent}>
        <PageActions>{children}</PageActions>
      </View>
    </Sheet>
  );
}

function Toggle({
  title,
  value,
  onChange,
}: {
  title: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <ListRow
      title={title}
      onPress={() => onChange(!value)}
      right={
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: colors.action, false: colors.surface3 }}
          thumbColor={colors.text}
          accessibilityLabel={title}
        />
      }
    />
  );
}

const CHECK_WORDS: { [P in CheckPhase]?: string } = {
  checking: 'phone.updateChecking',
  downloading: 'phone.updateDownloading',
  none: 'phone.updateNone',
  failed: 'phone.updateFailed',
  ready: 'phone.updateReady',
};

/**
 * What the app runs, the code it was installed with or an over-the-air update, and Check for
 * updates, which checks, downloads and then offers to restart (runtime/app-updates.ts). For
 * grown-ups only: an update the person did not ask for starts by itself at a safe moment.
 */
function ThisAppSection({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const updates = useSyncExternalStore(appUpdates.subscribe, appUpdates.get);
  const { running } = updates;

  // The person's own check has downloaded an update: ask once whether to start it now. Put off,
  // it starts the next time the app is off screen from Home, Settings or the account screen.
  useEffect(() => {
    if (!updates.offer) return;
    offerShown();
    Alert.alert(t('phone.updateReadyTitle'), t('phone.updateReadyMessage'), [
      { text: t('phone.updateLater'), style: 'cancel' },
      { text: t('phone.restartNow'), onPress: restartNow },
    ]);
  }, [updates.offer, t]);

  // A manual download can finish after About closes. Keep listening for the restart offer.
  if (!visible) return null;
  const version = Constants.expoConfig?.version ?? '';
  const detail = !updates.on
    ? t('phone.appVersionNoUpdates', { version })
    : running.kind === 'builtIn'
      ? t('phone.appVersionBuiltInDetail', { version })
      : running.published
        ? t('phone.appVersionUpdateDetail', { version, published: running.published })
        : t('phone.appVersionUpdateUndated', { version });
  const checkWords = CHECK_WORDS[updates.phase];
  const downloading = updates.phase === 'downloading' || updates.phase === 'ready';
  const working = updates.phase === 'checking' || updates.phase === 'downloading';

  return (
    <SettingsPage title={t('phone.aboutShortcut')} onClose={onClose}>
      <ListRow
        title={t('phone.appVersion')}
        {...(updates.on ? {} : { detail })}
        value={
          running.kind === 'builtIn'
            ? t('phone.appVersionBuiltIn')
            : t('phone.appVersionUpdate', { id: running.id })
        }
      />
      {updates.on ? (
        <ListRow
          title={t('phone.checkForUpdates')}
          {...(!downloading && checkWords ? { value: t(checkWords) } : {})}
          onPress={checkForUpdates}
          disabled={working}
        />
      ) : null}
      {updates.on && downloading && (
        <ListRow
          title="Download update"
          value={t(updates.phase === 'ready' ? 'phone.updateReady' : 'phone.updateDownloading')}
        />
      )}
      {updates.on && <Text style={styles.versionNote}>{detail}</Text>}
      <ServiceReview />
      <SendReportRow />
      <Text style={styles.about}>{t('phone.about')}</Text>
    </SettingsPage>
  );
}

function Shortcut({
  title,
  icon,
  value,
  onPress,
}: {
  title: string;
  icon: IconName;
  value?: string | undefined;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? title + ', ' + value : title}
      onPress={onPress}
      style={({ pressed }) => [styles.shortcut, pressed && styles.activeTile]}
    >
      <Icon name={icon} color={colors.prismTop} size={19} />
      <View style={styles.tileText}>
        <Text style={styles.tileTitle}>{title}</Text>
        {value ? <Text style={styles.tileDetail}>{value}</Text> : null}
      </View>
      <Text style={styles.chevron} accessible={false}>
        ›
      </Text>
    </Pressable>
  );
}

/** Settings: who is watching, the account, addons, playback and the build. */
export function SettingsScreen() {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [styling, setStyling] = useState(false);
  const closePage = useCallback(() => {
    setChoosing(false);
    setStyling(false);
    setDetail(null);
  }, []);
  useFocusEffect(useCallback(() => closePage, [closePage]));
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const prefs = useSyncExternalStore(preferences.subscribe, preferences.get);
  const services = useSyncExternalStore(serviceStatus.subscribe, serviceStatus.get);
  const section = useSyncExternalStore(accountSection.subscribe, accountSection.get);
  const account = useSyncExternalStore(accountState.subscribe, accountState.get);
  const list = useSyncExternalStore(profiles.subscribe, profiles.get).profiles;
  // Every install, those switched off too: Addons lists them all.
  const addons = useSyncExternalStore(allAddons.subscribe, allAddons.get);
  const trakt = useSyncExternalStore(traktAccount.subscribe, traktAccount.get);
  const subdlValue = subdlSettingsValue(useSyncExternalStore(subdlKey.subscribe, subdlKey.get));
  const look = useSubtitleStyle();
  const kids = isKidsProfile();
  const isMain = activeProfileId.get() === MAIN_PROFILE_ID;
  const profile = activeProfile();

  const [now, setNow] = useState(() => Date.now());
  const { refreshing, onRefresh } = useAccountRefresh();
  // Each visit, as the TV's Settings mounts on each: a failed check offline tries again later.
  // The profiles shown are the account's now, not as of the last sync (item A8).
  useFocusEffect(
    useCallback(() => {
      if (isMain) checkAccountSection();
      void refreshAccount();
    }, [isMain]),
  );
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // The stream helper, on builds that have it (not the web build). Read on each visit: it is
  // switched on its own screen, or off from its notification.
  const [helper, setHelper] = useState(androidHelperState);
  useFocusEffect(useCallback(() => setHelper(androidHelperState()), []));

  const openService = (path: '/addons' | '/subdl' | '/trakt') => {
    closePage();
    router.push(path);
  };
  const accountDetail =
    account.engine !== 'running'
      ? undefined
      : account.status.state === 'off'
        ? // Signed out: what the account page offers, Join alone while new accounts are closed.
          section.canCreate
          ? t('phone.accountMakeOrJoin')
          : t('account.join')
        : account.status.state === 'setup' || account.status.state === 'gone'
          ? undefined
          : statusLine(t, account.status, now);

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingTop: kids ? 0 : insets.top + space.m }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.action]}
            progressViewOffset={insets.top}
          />
        }
      >
        <PageGlow />
        {kids ? (
          <View style={{ marginHorizontal: -gutter }}>
            <CoverMasthead
              staticProfile={list.length > 1}
              top={insets.top}
              title="Kids settings"
              category="Profiles & setup"
            />
          </View>
        ) : (
          <>
            <Masthead padded={false} />
            <Text style={styles.title} accessibilityRole="header">
              {t('phone.tabs.settings')}
            </Text>
          </>
        )}

        {!kids && (
          <View testID="preferences" style={styles.grid}>
            <Shortcut
              icon="person"
              title={t('profiles.title')}
              value={t('phone.profilesCount', { count: list.length })}
              onPress={() => router.push('/manage-profiles')}
            />
            <Shortcut
              icon="list"
              title={t('homeRows.title')}
              onPress={() => router.push('/home-rows')}
            />
            <Shortcut
              icon="play"
              title={t('phone.playback')}
              onPress={() => setDetail('playback')}
            />
            <Shortcut
              icon="hd"
              title={t('phone.pictureShortcut')}
              onPress={() => setDetail('languages')}
            />
            <Shortcut
              icon="subtitles"
              title={t('phone.subtitleStyle')}
              onPress={() => setStyling(true)}
            />
            {services.trakt ? (
              <Shortcut
                title={t('phone.trakt')}
                icon="check"
                {...(trakt.status === 'signedIn'
                  ? { value: trakt.username ?? t('trakt.signedIn') }
                  : {})}
                onPress={() => router.push('/trakt')}
              />
            ) : null}
            {isMain && section.shown ? (
              <Shortcut
                title={t('phone.account')}
                icon="lock"
                {...(accountDetail ? { value: accountDetail } : {})}
                onPress={() => router.push('/account')}
              />
            ) : null}
            <Shortcut
              icon="layers"
              title={t('phone.addons')}
              value={
                addons.ready ? t('phone.addonsCount', { count: addons.addons.length }) : undefined
              }
              onPress={() => router.push('/addons')}
            />
            <Shortcut
              icon="cloud"
              title={t('phone.metadataShortcut')}
              onPress={() => setDetail('services')}
            />
            {helper && (
              <Shortcut
                icon="movie"
                title={t('settings.streamHelper')}
                value={helper.on ? t('common.on') : t('common.off')}
                onPress={() => router.push('/stream-helper')}
              />
            )}
            <Shortcut
              icon="bell"
              title={t('phone.alertShortcut')}
              onPress={() => setDetail('alerts')}
            />
            <Shortcut
              icon="settings"
              title={t('phone.aboutShortcut')}
              onPress={() => setDetail('app')}
            />
          </View>
        )}

        {profile && !kids ? (
          <View style={styles.profileCard}>
            <Avatar profile={profile} size={52} round />
            <View style={styles.profileText}>
              <Text style={styles.profileName} numberOfLines={1}>
                {profile.name}
              </Text>
              <Text style={styles.profileDetail} numberOfLines={1}>
                {t('phone.profile')}
              </Text>
            </View>
          </View>
        ) : null}

        {kids ? (
          <>
            <View style={{ marginHorizontal: 17 - gutter, gap: 7, marginTop: 1 }}>
              <PageActions>
                <ListRow title={t('phone.subtitleStyle')} onPress={() => setStyling(true)} />
                {list.length > 1 && (
                  <ListRow title="Switch profile" onPress={() => router.push('/profiles')} />
                )}
              </PageActions>
            </View>
            {profile && <Text style={styles.lead}>{profile.name}</Text>}
            <Text style={styles.lead}>{t('settings.kidsLead')}</Text>
          </>
        ) : null}
      </ScrollView>

      {!kids && (
        <>
          {detail === 'playback' && (
            <SettingsPage title={t('phone.playback')} onClose={closePage}>
              <ListRow
                title={t('settings.streamChoiceTitle')}
                value={t(`settings.streamChoiceValue.${prefs.streamChoice}`)}
                onPress={() => setChoosing(true)}
              />
              <Toggle
                title={t('phone.stillWatchingSetting')}
                value={prefs.stillWatching}
                onChange={(next) => setPreference('stillWatching', next)}
              />
              <Toggle
                title={t('phone.nextAtCreditsSetting')}
                value={prefs.nextAtCredits}
                onChange={(next) => setPreference('nextAtCredits', next)}
              />
              <ListRow title={t('phone.pictureShortcut')} onPress={() => setDetail('languages')} />
              <ListRow
                title={t('phone.subtitleStyle')}
                value={t('player.styleSummary', {
                  size: t(`player.styleValue.size.${look.size}`),
                  colour: t(`player.styleColourInline.${look.colour}`),
                })}
                onPress={() => setStyling(true)}
              />
              <Sheet
                page={{ category: 'Settings & support' }}
                visible={choosing}
                title={t('settings.streamChoiceTitle')}
                onClose={() => setChoosing(false)}
              >
                {(['quality', 'fast'] as const).map((value) => (
                  <SheetOption
                    key={value}
                    label={t(`settings.streamChoiceValue.${value}`)}
                    selected={prefs.streamChoice === value}
                    onPress={() => {
                      setPreference('streamChoice', value);
                      setChoosing(false);
                    }}
                  />
                ))}
              </Sheet>
            </SettingsPage>
          )}
          {detail === 'languages' && (
            <SettingsPage title={t('phone.pictureShortcut')} onClose={closePage}>
              <LanguagesSection />
            </SettingsPage>
          )}
          {detail === 'alerts' && (
            <SettingsPage title={t('phone.alertShortcut')} onClose={closePage}>
              <EpisodeAlertsSection />
            </SettingsPage>
          )}
          {detail === 'services' && (
            <SettingsPage title={t('phone.metadataShortcut')} onClose={closePage}>
              {services.tmdb ? (
                <Toggle
                  title={t('settings.tmdb', {
                    value: prefs.tmdb ? t('common.on') : t('common.off'),
                  })}
                  value={prefs.tmdb}
                  onChange={(next) => setPreference('tmdb', next)}
                />
              ) : null}
              {services.trakt ? (
                <ListRow title={t('phone.trakt')} onPress={() => openService('/trakt')} />
              ) : (
                <ListRow title={t('phone.trakt')} detail={t('trakt.failed.unavailable')} />
              )}
              <ListRow
                title={t('settings.subdl', {
                  value: t(
                    subdlValue === 'refused' ? 'settings.subdlRefused' : `common.${subdlValue}`,
                  ),
                })}
                detail={t('phone.subdlDetail')}
                onPress={() => openService('/subdl')}
              />
              <ListRow title={t('phone.addons')} onPress={() => openService('/addons')} />
              {services.tmdb && prefs.tmdb ? (
                <Text style={styles.credit}>{t('settings.tmdbCredit')}</Text>
              ) : null}
            </SettingsPage>
          )}
          <ThisAppSection visible={detail === 'app'} onClose={closePage} />
        </>
      )}

      {styling && (
        <Sheet
          page={{ category: 'Settings & support' }}
          visible
          title={t('phone.subtitleStyle')}
          onClose={() => setStyling(false)}
        >
          <SubtitleStyleChoices embedded />
        </Sheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  versionNote: { ...type.meta, color: colors.textMuted, paddingHorizontal: 14 },
  screen: { flex: 1, backgroundColor: colors.bg },
  detailContent: { paddingHorizontal: 17, gap: 7 },
  content: { paddingHorizontal: gutter, paddingBottom: space.xxl * 2, gap: 16 },
  title: { ...type.display, fontSize: 26, lineHeight: 34, color: colors.text, marginBottom: -1 },
  lead: { ...type.body, color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chevron: { ...type.heading, color: colors.textSubtle },
  shortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,.065)',
    borderRadius: 10,
    minHeight: 68,
    flexBasis: '48%',
    flexGrow: 1,
    maxWidth: '49%',
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    gap: space.s,
  },
  tileText: { flex: 1 },
  tileTitle: { ...type.meta, fontWeight: '600', color: colors.text },
  tileDetail: { ...type.small, color: colors.textMuted, marginTop: 3 },
  activeTile: { backgroundColor: colors.selected },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
  },
  profileText: { flex: 1, gap: 2 },
  profileName: { ...type.heading, fontSize: 19, color: colors.text },
  profileDetail: { ...type.meta, color: colors.textMuted },
  credit: { ...type.small, color: colors.textSubtle, padding: space.m },
  about: { ...type.meta, color: colors.textMuted, textAlign: 'center' },
});
