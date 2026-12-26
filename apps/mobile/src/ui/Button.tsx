import { createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Icon, type IconName, OutlineIcon } from './icons';
import { colors, space, touch, type } from './theme';

/** `play` is the light fill the design keeps for Play and Resume; `primary` is the brand violet. */
type Kind = 'play' | 'primary' | 'secondary' | 'quiet' | 'danger';

// Opt in only inside a cover's action column. Preserve native semantics,
// disabled/busy state and all original handlers, including secondary controls.
const InPageActions = createContext(false);
export const usePageActions = () => useContext(InPageActions);
export function PageActions({ children }: { children: ReactNode }) {
  return <InPageActions.Provider value={true}>{children}</InPageActions.Provider>;
}
export function Button({
  label,
  onPress,
  kind = 'secondary',
  info = false,
  icon,
  disabled = false,
  busy = false,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  kind?: Kind;
  icon?: IconName;
  info?: boolean;
  disabled?: boolean;
  busy?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const page = usePageActions();
  const textColour =
    kind === 'danger' ? colors.danger : kind === 'play' && !page ? colors.onPlay : colors.text;
  return (
    <Pressable
      testID={page ? 'cover-action' : undefined}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        styles.base,
        kind === 'play' && styles.play,
        kind === 'primary' && styles.primary,
        kind === 'secondary' && styles.secondary,
        kind === 'quiet' && styles.quiet,
        kind === 'danger' && styles.secondary,
        pressed &&
          (kind === 'primary'
            ? styles.primaryPressed
            : kind === 'play'
              ? styles.playPressed
              : styles.pressed),
        (disabled || busy) && styles.disabled,
        style,
        page && styles.coverRow,
        page && kind === 'primary' && styles.chosen,
        page && pressed && styles.rowPressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={textColour} size="small" />
      ) : info ? (
        <OutlineIcon name="info" size={18} color={textColour} />
      ) : icon ? (
        <Icon name={icon} size={20} color={textColour} />
      ) : null}
      <Text style={[styles.label, { color: textColour }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A full-width row in a settings-style list: the title, a line under it, or a value on the right. */
export function ListRow({
  title,
  detail,
  value,
  onPress,
  icon,
  right,
  disabled = false,
}: {
  title: string;
  detail?: string;
  /** A short current value shown before the chevron, as "English ›". */
  value?: string;
  onPress?: () => void;
  icon?: IconName;
  right?: ReactNode;
  disabled?: boolean;
}) {
  const page = usePageActions();
  return (
    <Pressable
      testID={page ? 'cover-action' : undefined}
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        styles.row,
        page && styles.coverRow,
        pressed && styles.rowPressed,
        disabled && styles.disabled,
      ]}
    >
      {icon ? <Icon name={icon} size={22} color={colors.accent} /> : null}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {value ? (
        <Text style={styles.rowValue} numberOfLines={2}>
          {value}
        </Text>
      ) : null}
      {right ?? (onPress ? <Icon name="chevron" size={20} color={colors.textMuted} /> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touch.min,
    paddingHorizontal: space.l,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
  },
  play: { backgroundColor: colors.playFill },
  playPressed: { backgroundColor: colors.textSoft },
  primary: { backgroundColor: colors.action },
  primaryPressed: { backgroundColor: colors.actionPressed },
  secondary: { backgroundColor: 'rgba(255,255,255,.14)', borderColor: colors.line, borderWidth: 1 },
  quiet: { backgroundColor: 'transparent' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.45 },
  label: { ...type.label, fontSize: 16 },
  row: {
    minHeight: touch.row,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    backgroundColor: colors.sheet,
  },
  coverRow: {
    borderRadius: 10,
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderWidth: 0,
    backgroundColor: 'rgba(255,255,255,.05)',
    justifyContent: 'flex-start',
  },
  chosen: { backgroundColor: '#37294c' },
  rowPressed: { backgroundColor: colors.selected },
  // The title keeps close to half the row, and a long value ("As high as the phone shows")
  // takes two lines beside it: with large text it squeezed the title to a letter a line.
  rowText: { flex: 1, minWidth: '45%', gap: 2 },
  rowTitle: { ...type.body, fontWeight: '600', color: colors.text },
  rowDetail: { ...type.meta, color: colors.textMuted },
  rowValue: {
    ...type.label,
    fontWeight: '500',
    color: colors.prismTop,
    flexShrink: 1,
    maxWidth: '50%',
    textAlign: 'right',
  },
});
