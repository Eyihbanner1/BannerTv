import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '../nav/routes';
import { OutlineIcon } from './icons';
import { PageGlow } from './PageGlow';
import { colors, space, touch, type } from './theme';

/** A pushed screen's top bar: Back and the title. */
export function ScreenHeader({
  title,
  right,
  onBack = goBack,
}: {
  title: string;
  right?: ReactNode;
  onBack?: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + space.s }]}>
      <PageGlow />
      <Pressable
        onPress={onBack}
        style={styles.back}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
      >
        <OutlineIcon name="back" size={22} />
      </Pressable>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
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
