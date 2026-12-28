import { PageCover } from './ScreenHeader';
import { activeProfile, profiles } from '@tv/data/profiles';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from './Avatar';
import { OutlineIcon } from './icons';
import { PrismMark } from './PrismMark';
import { colors, gutter, touch, type } from './theme';

/** Keep the phone clock and connectivity indicators in the system safe area. */
export function Masthead({
  search = true,
  padded = true,
  staticProfile = false,
  action,
}: {
  search?: boolean;
  padded?: boolean;
  staticProfile?: boolean;
  action?: { label: string; onPress: () => void };
}) {
  const { t } = useTranslation();
  const word = t('phone.appName');
  return (
    <View style={[styles.bar, padded && styles.pad]}>
      <PrismMark size={27} />
      <Text style={styles.brand} numberOfLines={1} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit>
        {word.slice(0, -2)}
        <Text style={styles.suffix}>{word.slice(-2)}</Text>
      </Text>
      {action && (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          style={styles.action}
          hitSlop={6}
        >
          <OutlineIcon name="rows" size={15} />
          <Text style={styles.tag}>{action.label}</Text>
        </Pressable>
      )}
      {search && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('phone.tabs.search')}
          style={styles.target}
          onPress={() => router.navigate('/search')}
        >
          <OutlineIcon name="search" color={colors.text} size={21} />
        </Pressable>
      )}
      <ProfileButton staticProfile={staticProfile} />
    </View>
  );
}

export function ProfileButton({ staticProfile = false }: { staticProfile?: boolean }) {
  const { t } = useTranslation();
  useSyncExternalStore(profiles.subscribe, profiles.get);
  const viewer = activeProfile();
  return viewer && staticProfile ? (
    <Avatar profile={viewer} size={32} round />
  ) : viewer ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('phone.switchProfile')}
      style={styles.target}
      onPress={() => router.push('/profiles')}
    >
      <Avatar profile={viewer} size={32} round />
    </Pressable>
  ) : null;
}
const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: touch.min,
    marginTop: 12,
    marginBottom: 8,
  },
  pad: { paddingHorizontal: gutter },
  brand: {
    ...type.title,
    fontWeight: '700',
    fontSize: 22,
    letterSpacing: -0.8,
    color: colors.text,
    marginLeft: 3,
    flex: 1,
  },
  action: {
    flexDirection: 'row',
    gap: 6,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 20,
    minHeight: 36,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: { ...type.meta, color: colors.text },
  suffix: { color: colors.prismTop },
  target: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
});

/** A cover page keeps the tab's search and profile shortcuts. */
export function CoverMasthead({
  title,
  category,
  src,
  top = 0,
  staticProfile = false,
}: {
  title: string;
  category: string;
  src?: string;
  top?: number;
  staticProfile?: boolean;
}) {
  return (
    <View>
      <View style={{ minHeight: 98, paddingTop: top, justifyContent: 'center' }}>
        <Masthead staticProfile={staticProfile} />
      </View>
      <View style={{ marginHorizontal: 17 }}>
        <PageCover title={title} category={category} src={src} />
      </View>
    </View>
  );
}
