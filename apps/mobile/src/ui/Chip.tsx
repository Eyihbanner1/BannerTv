import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, radius, space, touch, type } from './theme';

/** A filter pill: light when chosen, as the design's All / Films / Series. */
export function Chip({
  label,
  count,
  on,
  onPress,
  tab = false,
}: {
  label: string;
  count?: number | undefined;
  on: boolean;
  onPress: () => void;
  tab?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      aria-pressed={on}
      accessibilityLabel={label}
      {...(count !== undefined ? { accessibilityValue: { text: String(count) } } : {})}
      // 40 high on screen, 48 to the finger.
      hitSlop={(touch.min - touch.chip) / 2}
      style={({ pressed }) => [
        styles.chip,
        tab && styles.tab,
        on && (tab ? styles.tabOn : styles.on),
        pressed && !on && styles.pressed,
      ]}
    >
      <Text style={[styles.text, on && (tab ? styles.tabText : styles.textOn)]}>
        {label}
        {count !== undefined ? '  ' + count : ''}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: touch.chip,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    backgroundColor: colors.control,
    borderColor: colors.line,
    borderWidth: 1,
  },
  on: { backgroundColor: colors.prismTop, borderColor: colors.prismTop },
  tab: {
    borderWidth: 0,
    borderBottomWidth: 2,
    borderColor: 'transparent',
    borderRadius: 0,
    paddingHorizontal: space.xs,
    backgroundColor: 'transparent',
  },
  tabOn: { borderBottomColor: colors.prismTop },
  tabText: { color: colors.text },
  pressed: { backgroundColor: colors.raised },
  text: { ...type.meta, fontWeight: '700', color: colors.textMuted },
  textOn: { color: colors.onPlay, fontWeight: '800' },
});
