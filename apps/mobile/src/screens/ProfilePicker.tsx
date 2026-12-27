import { router } from 'expo-router';
import { unlockForEdit } from './profiles/unlocked';
import { PageGlow } from '../ui/PageGlow';
import type { Profile } from '@bannertv/core';
import {
  activeProfileId,
  canAddProfile,
  isKidsProfile,
  chooseProfile,
  hiddenProfiles,
  pinGuard,
  profiles,
  profileSwitcher,
} from '@tv/data/profiles';
import { refreshAccount } from '@tv/data/sync';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useWindowDimensions,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '../nav/routes';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Icon, OutlineIcon } from '../ui/icons';
import { PinPad } from '../ui/PinPad';
import { colors, space, type } from '../ui/theme';
import { ForgotPin } from './profiles/ForgotPin';
import { useAccountRefresh } from './profiles/refresh';

/**
 * "Who's watching?": at launch (mode 'launch') or from the avatar on Home ('switch'). Picking
 * another profile starts the app again on it, as the TV does.
 */
export function ProfilePicker({ mode }: { mode: 'launch' | 'switch' }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { profiles: list } = useSyncExternalStore(profiles.subscribe, profiles.get);
  const current = useSyncExternalStore(activeProfileId.subscribe, activeProfileId.get);
  const viewer = list.find((item) => item.id === current);
  const adult = mode === 'switch' && !!current && !isKidsProfile();
  const edit = (id?: string) => {
    if (!adult || isKidsProfile() || (!id && !canAddProfile())) return;
    unlockForEdit(null);
    router.replace(id ? { pathname: '/profile-edit', params: { id } } : '/profile-edit');
  };
  const hidden = useSyncExternalStore(hiddenProfiles.subscribe, hiddenProfiles.get);
  const [asking, setAsking] = useState<Profile | null>(null);
  const [message, setMessage] = useState<string | undefined>();
  const [forgetting, setForgetting] = useState<Profile | null>(null);
  const { refreshing, onRefresh } = useAccountRefresh();

  // While the picker is open, an account join waits to start the app again.
  useEffect(() => {
    if (mode !== 'switch') return;
    profileSwitcher.set(true);
    return () => profileSwitcher.set(false);
  }, [mode]);
  // Switching shows the account's profiles now, not as of the last sync (item A8). At launch
  // the account only starts once a profile is chosen, so the list is the last sync's.
  useEffect(() => {
    if (mode === 'switch') void refreshAccount();
  }, [mode]);

  const lockedMessage = (id: string) =>
    t('pin.locked', { seconds: Math.ceil(pinGuard.waitMs(id) / 1000) });
  const open = (profile: Profile) => {
    if (profile.id === current) {
      if (mode === 'switch') goBack();
      return;
    }
    if (!profile.pin) {
      chooseProfile(profile.id);
      return;
    }
    setMessage(pinGuard.waitMs(profile.id) > 0 ? lockedMessage(profile.id) : undefined);
    setAsking(profile);
  };
  const tryPin = (profile: Profile, digits: string) => {
    const result = pinGuard.attempt(profile, digits);
    if (result === 'ok') {
      setAsking(null);
      chooseProfile(profile.id);
    } else {
      setMessage(result === 'locked' ? lockedMessage(profile.id) : t('pin.wrong'));
    }
  };

  return (
    <View
      style={[
        styles.screen,
        { paddingTop: Math.max(insets.top + 24, Math.min(179, height - 440)) },
      ]}
    >
      <PageGlow />
      {mode === 'switch' && height >= 645 && (
        <View style={[styles.top, { top: Math.max(35, insets.top + 4) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            style={styles.back}
            onPress={goBack}
          >
            <OutlineIcon name="back" size={20} />
          </Pressable>
          <View style={styles.actions}>
            {adult && (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/manage-profiles')}
                style={styles.manage}
              >
                <OutlineIcon name="rows" size={15} />
                <Text style={styles.tag}>Manage</Text>
              </Pressable>
            )}
            {viewer && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('phone.tabs.search')}
                  hitSlop={5}
                  style={styles.action}
                  onPress={() => router.replace('/search')}
                >
                  <OutlineIcon name="search" size={21} />
                </Pressable>
                <Avatar profile={viewer} size={33} round />
              </>
            )}
          </View>
        </View>
      )}
      <Text style={styles.title} accessibilityRole="header">
        {t('phone.whoIsWatching')}
      </Text>
      <ScrollView
        contentContainerStyle={styles.grid}
        {...(mode === 'switch'
          ? {
              refreshControl: (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.accent}
                  colors={[colors.action]}
                />
              ),
            }
          : {})}
      >
        {list.map((profile) => {
          const label = [
            profile.name,
            profile.kids ? t('profiles.kids') : '',
            profile.pin ? t('profiles.locked') : '',
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <Pressable
              key={profile.id}
              onPress={() => open(profile)}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: profile.id === current }}
              style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
            >
              <View>
                {profile.id === current && <View pointerEvents="none" style={styles.selected} />}
                <Avatar profile={profile} size={100} />
              </View>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {profile.name}
                </Text>
                {profile.pin ? <Icon name="lock" size={16} color={colors.textMuted} /> : null}
              </View>
              {profile.kids ? <Text style={styles.kids}>{t('profiles.kids')}</Text> : null}
            </Pressable>
          );
        })}
        {adult && canAddProfile() && (
          <Pressable
            accessibilityLabel={t('profiles.add')}
            accessibilityRole="button"
            onPress={() => edit()}
            style={styles.tile}
          >
            <View style={styles.add}>
              <Icon name="plus" size={30} />
            </View>
            <Text style={styles.name}>Add profile</Text>
          </Pressable>
        )}
        {adult && current && (
          <View style={styles.edit}>
            <Button label="Edit profile" onPress={() => edit(current)} />
          </View>
        )}
      </ScrollView>
      {hidden > 0 ? (
        <Text style={styles.note}>{t('profiles.hidden', { count: hidden })}</Text>
      ) : null}
      {mode === 'switch' ? (
        <Button label={t('common.cancel')} kind="quiet" onPress={goBack} style={styles.cancel} />
      ) : null}
      <PinPad
        key={asking?.id ?? 'closed'}
        profile={asking ?? undefined}
        visible={asking !== null}
        title={asking ? t('phone.pinFor', { name: asking.name }) : ''}
        {...(message ? { message } : {})}
        onPin={(digits) => asking && tryPin(asking, digits)}
        onCancel={() => setAsking(null)}
        onForgot={() => {
          setForgetting(asking);
          setAsking(null);
        }}
      />
      {forgetting ? (
        <ForgotPin
          profile={forgetting}
          onCleared={() => {
            setForgetting(null);
            chooseProfile(forgetting.id);
          }}
          onClose={() => setForgetting(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  selected: {
    position: 'absolute',
    left: -8,
    top: -8,
    width: 116,
    height: 116,
    borderRadius: 35,
    borderWidth: 3,
    borderColor: colors.prismTop,
  },
  top: {
    position: 'absolute',
    left: 19,
    right: 19,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  actions: { flexDirection: 'row', gap: 11, alignItems: 'center' },
  action: { width: 36, height: 38, alignItems: 'center', justifyContent: 'center' },
  manage: {
    minHeight: 38,
    paddingHorizontal: 13,
    backgroundColor: colors.surface2,
    borderRadius: 20,
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  tag: { ...type.meta, color: colors.text },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  add: {
    height: 100,
    width: 100,
    backgroundColor: colors.surface2,
    borderColor: colors.line,
    borderWidth: 3,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  edit: { width: '100%', alignItems: 'center', marginTop: 20 },
  screen: { flex: 1, backgroundColor: colors.bg },
  title: {
    ...type.display,
    color: colors.text,
    textAlign: 'center',
    lineHeight: 35,
    marginBottom: 36,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    paddingTop: 8,
    rowGap: 34,
    columnGap: 43,
    paddingHorizontal: space.l,
  },
  tile: {
    width: 110,
    minHeight: 136,
    alignItems: 'center',
    gap: space.s,
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    borderWidth: 1,
    borderRadius: 24,
    paddingVertical: 0,
  },
  pressed: { opacity: 0.7 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  name: { ...type.label, fontSize: 17, lineHeight: 22, color: colors.text, maxWidth: 100 },
  kids: { ...type.small, color: colors.prismTop, fontWeight: '700' },
  note: { ...type.small, color: colors.textMuted, textAlign: 'center', padding: space.l },
  cancel: { alignSelf: 'center', marginBottom: space.xxl },
});
