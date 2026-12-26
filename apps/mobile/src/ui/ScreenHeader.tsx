import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { goBack } from '../nav/routes';
import { OutlineIcon } from './icons';
import { Artwork } from './Artwork';
import { PageGlow } from './PageGlow';
import { colors, space, touch, type } from './theme';

/** A pushed screen's top bar: Back and the title. */
export function ScreenHeader({
  title,
  right,
  covered = false,
  onBack = goBack,
}: {
  title: string;
  right?: ReactNode;
  covered?: boolean;
  onBack?: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        {
          paddingTop: covered ? Math.max(35, insets.top + space.s) : insets.top + space.s,
          paddingBottom: covered ? 15 : space.m,
        },
      ]}
    >
      <PageGlow />
      <Pressable
        onPress={onBack}
        style={styles.back}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
      >
        <OutlineIcon name="back" size={22} />
      </Pressable>
      {!covered && (
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
      )}
      {right}
    </View>
  );
}

/** Keep the cover inside the scrolling content, above forms and recovery controls. */
export function PageCover({
  title,
  category = 'Add-ons & accounts',
  src,
}: {
  title: string;
  category?: string;
  src?: string;
}) {
  return (
    <LinearGradient
      testID="page-cover"
      colors={['#493467', '#1b142c', '#100c1b']}
      style={styles.cover}
    >
      {src ? (
        <>
          <Artwork key={src} src={src} seed={title} style={StyleSheet.absoluteFill} />
          <LinearGradient
            colors={['rgba(10,8,18,0.1)', 'rgba(10,8,18,0.87)']}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : null}
      <Text style={styles.category}>{category}</Text>
      <Text accessibilityRole="header" style={styles.coverTitle}>
        {title}
      </Text>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  cover: {
    overflow: 'hidden',
    minHeight: 187,
    padding: 20,
    borderRadius: 18,
    justifyContent: 'flex-end',
  },
  coverTitle: { ...type.title, color: colors.text, fontSize: 28, letterSpacing: -0.65 },
  category: {
    ...type.small,
    color: colors.prismTop,
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    marginBottom: 8,
    fontWeight: '700',
  },
  bar: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingBottom: space.m,
    backgroundColor: colors.bg,
  },
  back: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,.08)',
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: touch.min / 2,
  },
  title: { ...type.title, fontSize: 23, letterSpacing: -0.6, color: colors.text, flex: 1 },
});
