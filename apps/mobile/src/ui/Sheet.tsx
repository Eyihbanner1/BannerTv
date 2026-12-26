import { createContext, useContext, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Artwork } from './Artwork';
import { OutlineIcon } from './icons';
import { PrismMark } from './PrismMark';
import { colors, gutter, space, type } from './theme';

const PageKind = createContext<'cover' | 'sections' | null>(null);

/** A panel that slides up from the bottom; tapping outside or Back closes it. */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  page,
  scroll = true,
}: {
  visible: boolean;
  title?: string;
  onClose: () => void;
  children: ReactNode;
  page?: { category?: string; src?: string; brand?: boolean; onProfile?: () => void };
  scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
    >
      {page ? (
        <View
          testID={page.onProfile ? 'menu-frame' : 'page-frame'}
          style={[
            styles.page,
            {
              paddingTop: Math.max(page.onProfile ? 47 : 37, insets.top + 8),
              paddingBottom: insets.bottom,
            },
          ]}
        >
          <LinearGradient
            style={StyleSheet.absoluteFill}
            colors={['#241b37', '#0a0812', '#0a0812']}
          />
          <View style={[styles.bar, page.onProfile && styles.menuBar]}>
            {page.brand ? (
              <View style={styles.logo}>
                <PrismMark size={26} />
                <Text style={styles.heading}>
                  Banner<Text style={styles.violet}>TV</Text>
                </Text>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.back}
              onPress={onClose}
            >
              {page.brand ? (
                <Text style={styles.heading}>×</Text>
              ) : (
                <OutlineIcon name="back" size={21} />
              )}
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pageBody}>
            <PageKind.Provider value={page.onProfile ? 'sections' : page.category ? 'cover' : null}>
              {page.category ? (
                <View testID="page-cover" style={styles.cover}>
                  {page.src ? (
                    <Artwork
                      src={page.src}
                      seed={title ?? 'BannerTV'}
                      style={StyleSheet.absoluteFill}
                    />
                  ) : null}
                  <LinearGradient
                    colors={['transparent', 'rgba(10,8,18,.96)']}
                    style={StyleSheet.absoluteFill}
                  />
                  <Text style={styles.category}>{page.category}</Text>
                  <Text accessibilityRole="header" style={styles.pageTitle}>
                    {title}
                  </Text>
                </View>
              ) : page.onProfile ? (
                <Pressable
                  testID="menu-profile"
                  accessibilityRole="button"
                  onPress={page.onProfile}
                  style={styles.profileRow}
                >
                  <View style={styles.avatar}>
                    <Text style={styles.heading}>{title?.slice(0, 1)}</Text>
                  </View>
                  <Text style={styles.optionLabel}>{title}</Text>
                  <Text style={styles.violet}>›</Text>
                </Pressable>
              ) : (
                <Text accessibilityRole="header" style={styles.title}>
                  {title}
                </Text>
              )}
              {children}
            </PageKind.Provider>
          </ScrollView>
        </View>
      ) : (
        <>
          <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
          <View style={[styles.panel, { paddingBottom: insets.bottom + space.l }]}>
            <View style={styles.handle} />
            {title ? <Text style={styles.title}>{title}</Text> : null}
            {scroll ? <ScrollView style={styles.scroll}>{children}</ScrollView> : children}
          </View>
        </>
      )}
    </Modal>
  );
}

/** One choice in a sheet. */
export function SheetOption({
  label,
  detail,
  inlineDetail = false,
  selected = false,
  onPress,
  disabled = false,
}: {
  label: string;
  detail?: string;
  inlineDetail?: boolean;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const kind = useContext(PageKind);
  return (
    <Pressable
      testID={kind ? 'page-option' : undefined}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.option,
        kind === 'cover' && styles.coverRow,
        inlineDetail && styles.inlineRow,
        kind === 'sections' && styles.menuRow,
        selected && kind !== 'sections' && styles.optionSelected,
        pressed && styles.optionPressed,
        disabled && styles.optionDisabled,
      ]}
    >
      <Text
        style={[
          styles.optionLabel,
          inlineDetail && styles.inlineLabel,
          selected && styles.optionLabelSelected,
        ]}
      >
        {label}
      </Text>
      {detail ? (
        <Text style={[styles.optionDetail, inlineDetail && styles.inlineDetail]}>{detail}</Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  pageBody: { paddingBottom: 36 },
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: gutter,
    marginBottom: 17,
  },
  logo: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  heading: { ...type.title, fontSize: 22, color: colors.text },
  violet: { color: colors.prismTop },
  back: {
    width: 44,
    height: 44,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
  },
  cover: {
    justifyContent: 'flex-end',
    minHeight: 187,
    marginHorizontal: 17,
    backgroundColor: colors.surface3,
    borderRadius: 18,
    padding: 20,
    overflow: 'hidden',
    marginBottom: 17,
  },
  menuBar: { paddingHorizontal: 22, marginBottom: 20 },
  menuRow: {
    backgroundColor: 'transparent',
    minHeight: 50,
    marginHorizontal: 22,
    marginBottom: 2,
    paddingVertical: 8,
    paddingLeft: 50,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 22,
    marginBottom: 12,
    minHeight: 50,
    paddingHorizontal: 15,
    backgroundColor: colors.surface2,
    borderRadius: 10,
  },
  avatar: {
    height: 34,
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: colors.selected,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  inlineLabel: { flexShrink: 1 },
  inlineDetail: { flexShrink: 1, textAlign: 'right', maxWidth: '58%' },
  coverRow: { marginHorizontal: 17, minHeight: 54, marginBottom: 7, paddingVertical: 7 },
  pageTitle: { ...type.title, color: colors.text, fontSize: 28, letterSpacing: -0.65 },
  category: {
    ...type.small,
    color: colors.prismTop,
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    marginBottom: 8,
    fontWeight: '700',
  },
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  panel: {
    maxHeight: '80%',
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    paddingTop: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.textSubtle,
    marginBottom: 16,
  },
  title: {
    ...type.heading,
    color: colors.text,
    paddingHorizontal: space.l,
    paddingBottom: 14,
    fontWeight: '800',
  },
  scroll: { flexGrow: 0 },
  option: {
    paddingHorizontal: 12,
    paddingVertical: space.m,
    gap: 2,
    marginHorizontal: gutter,
    marginBottom: space.s,
    backgroundColor: 'rgba(255,255,255,.06)',
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 10,
    minHeight: 48,
    justifyContent: 'center',
  },
  optionSelected: { backgroundColor: colors.selected, borderColor: colors.prismTop },
  optionPressed: { opacity: 0.7 },
  optionDisabled: { opacity: 0.45 },
  optionLabel: { ...type.body, color: colors.text },
  optionLabelSelected: { color: colors.prismTop, fontWeight: '700' },
  optionDetail: { ...type.small, color: colors.textMuted },
});
