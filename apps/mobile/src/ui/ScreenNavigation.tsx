import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSportsShown } from '../screens/sports/use-sports';
import { OutlineIcon, type OutlineName } from './icons';
import { colors, font } from './theme';

// Standalone catalogues and Add-ons open above the tabs. Use the same
// destinations and child-profile visibility policy as the root navigator.
export function ScreenNavigation({ settings = false }: { settings?: boolean }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const sports = useSportsShown();
  const links: ['/' | '/search' | '/sports' | '/library' | '/settings', OutlineName, string][] = [
    ['/', 'home', t('phone.tabs.home')],
    ['/search', 'search', t('phone.tabs.search')],
    ['/sports', 'sports', t('phone.tabs.sports')],
    ['/library', 'library', t('rail.library')],
    ['/settings', 'settings', t('phone.tabs.settings')],
  ];
  return (
    <View
      testID="screen-navigation"
      accessibilityRole="tablist"
      style={[
        styles.bar,
        { height: Math.max(81, 68 + insets.bottom), paddingBottom: insets.bottom },
      ]}
    >
      {links.map(([to, icon, name]) => {
        if (!sports && to === '/sports') return null;
        const selected = settings ? to === '/settings' : to === '/';
        const color = selected ? colors.prismTop : colors.textMuted;
        return (
          <Pressable
            key={to}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={to === '/library' ? t('phone.tabs.library') : name}
            onPress={() => router.navigate(to)}
            style={styles.link}
          >
            <OutlineIcon name={icon} color={color} size={24} />
            <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[styles.label, { color }]}>
              {name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderTopColor: colors.line,
    borderTopWidth: 1,
    paddingTop: 6,
  },
  link: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5 },
  label: { fontFamily: font, fontWeight: '700', fontSize: 12 },
});
