import { ease, motion, phone } from '@brand/tokens/design';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName, OutlineIcon } from '../ui/icons';
import { colors, space, touch, type } from '../ui/theme';
import { drawsPanelBody } from './panel-body';

/** How far the panel travels as it slides in from the right edge. */
const SLIDE_FROM = 48;

/**
 * The player's sheet, held sideways: a panel that slides in from the right over the dimmed
 * video, as the design's audio and subtitles sheet. Tapping the video side or Back closes it.
 * The slide runs on the native driver, so a busy JavaScript thread cannot make it stutter.
 */
export function SidePanel({
  visible,
  title,
  full = false,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  /**
   * Over the whole screen, dark and see-through, for lists side by side: audio, subtitles and
   * their settings, as the TV's sheet has them.
   */
  full?: boolean;
  onClose: () => void;
  /**
   * Builds the panel's body. It is called only while the panel can be seen, so the player's
   * renders (two a second with the clock) do not build the rows of every closed panel.
   */
  children: () => ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [slide] = useState(() => new Animated.Value(0));
  // One interpolation for the panel's life, not a new native node on every render.
  const [slideX] = useState(() =>
    slide.interpolate({ inputRange: [0, 1], outputRange: [SLIDE_FROM, 0] }),
  );
  // The body is kept from opening until a closing Modal has faded it out (iOS and the web).
  const [kept, setKept] = useState(visible);
  if (visible && !kept) setKept(true);
  const gone = useCallback(() => setKept(false), []);
  const drawn = drawsPanelBody(visible, kept, Platform.OS);
  useEffect(() => {
    if (!visible) return;
    slide.setValue(0);
    const animation = Animated.timing(slide, {
      toValue: 1,
      duration: motion.slide,
      easing: Easing.bezier(...ease.decelerate),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [visible, slide]);

  const panelWidth = full
    ? width
    : Math.min((width >= 700 ? 455 : phone.sideSheetW) + insets.right, Math.round(width * 0.62));
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      onDismiss={gone}
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['landscape', 'portrait']}
    >
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('phone.close')}
        />
        <Animated.View
          style={[
            styles.panel,
            full && styles.full,
            {
              width: panelWidth,
              ...(full ? { paddingLeft: Math.max(insets.left, space.xl) } : {}),
              paddingRight: Math.max(insets.right, space.xl),
              paddingTop: Math.max(insets.top, 10),
              paddingBottom: Math.max(insets.bottom, 10),
              opacity: slide,
              transform: [{ translateX: slideX }],
            },
          ]}
          accessibilityViewIsModal
        >
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('phone.close')}
              style={styles.close}
            >
              <OutlineIcon name="close" size={20} />
            </Pressable>
          </View>
          <View style={styles.body}>{drawn ? children() : null}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** A column in a panel, under small capitals: Audio, Subtitles. */
export function PanelColumn({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.column}>
      {title ? <Text style={styles.columnTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

/**
 * One choice in a panel: the chosen one sits on a raised fill with a tick. A dimmed one (a
 * subtitle file that couldn't be read) can still be tapped, to try it again. With `wrap`, a
 * long name or detail goes onto more lines instead of losing its end, as large text needs.
 */
export function PanelOption({
  label,
  detail,
  icon,
  selected = false,
  onPress,
  disabled = false,
  dim = false,
  wrap = false,
  accessibilityLabel,
}: {
  label: string;
  detail?: string;
  icon?: IconName;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
  dim?: boolean;
  wrap?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      {...(accessibilityLabel ? { accessibilityLabel } : {})}
      style={({ pressed }) => [
        styles.option,
        selected && styles.optionSelected,
        pressed && !selected && styles.optionPressed,
        (disabled || dim) && styles.optionDisabled,
      ]}
    >
      {icon ? <Icon name={icon} size={18} color={colors.prismTop} /> : null}
      <View style={styles.optionText}>
        <Text
          style={[styles.optionLabel, selected && styles.optionLabelSelected]}
          numberOfLines={wrap ? undefined : 1}
        >
          {label}
        </Text>
        {detail ? (
          <Text style={styles.optionDetail} numberOfLines={wrap ? undefined : 1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? (
        <OutlineIcon name="check" size={16} color={colors.prismTop} weight={2.8} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  full: {
    backgroundColor: 'rgba(5, 3, 10, 0.94)',
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(5, 3, 10, 0.55)' },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(18,16,30,0.975)',
    borderTopLeftRadius: phone.sideSheetRadius,
    borderBottomLeftRadius: phone.sideSheetRadius,
    paddingLeft: space.l,
    gap: 8,
    borderLeftWidth: 1,
    borderColor: colors.line,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 0,
  },
  title: { ...type.heading, fontWeight: '800', color: colors.text, flexShrink: 1 },
  close: {
    width: touch.min,
    height: touch.min,
    marginRight: -space.s,
    backgroundColor: colors.surface2,
    borderRadius: touch.min / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1 },
  column: { flex: 1, gap: space.xs },
  columnTitle: { ...type.overline, color: colors.accent, marginBottom: space.xs },
  option: {
    minHeight: touch.min,
    paddingHorizontal: space.m,
    backgroundColor: 'rgba(255,255,255,.06)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  optionSelected: { backgroundColor: colors.selected, borderColor: colors.prismTop },
  optionPressed: { backgroundColor: colors.surface2 },
  optionDisabled: { opacity: 0.45 },
  optionText: { flex: 1, paddingVertical: space.xs },
  optionLabel: { ...type.label, fontWeight: '600', color: colors.text },
  optionLabelSelected: { fontWeight: '700', color: colors.prismTop },
  optionDetail: { ...type.small, color: colors.textMuted },
});
