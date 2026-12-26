import type { ContinueItem } from '@bannertv/core';
import { isKidsProfile } from '@tv/data/profiles';
import type { MetaPreview } from '@bannertv/protocol';
import { metaFacts } from '@tv/data/describe';
import { library } from '@tv/data/library';
import { useHomePlay } from '@tv/data/use-home-play';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openPlayer } from '../nav/routes';
import { Artwork } from './Artwork';
import { Button } from './Button';
import { Icon, OutlineIcon } from './icons';
import { colors, gutter, radius, space, type } from './theme';
import { phoneArt } from './Tile';

/** The top bar floats over this artwork. Keep the title and controls in normal
 * flow so larger text can grow into the artwork without obscuring the rows. */
export function Hero({
  item,
  resume,
  onDetails,
}: {
  item: MetaPreview | null;
  resume?: ContinueItem;
  onDetails: (item: MetaPreview) => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 345;
  const { play, starting, cancel } = useHomePlay(item, resume, openPlayer);
  useFocusEffect(useCallback(() => cancel, [cancel]));
  useSyncExternalStore(library.subscribe, library.version);
  useEffect(() => {
    void library.load().catch(() => undefined);
  }, []);
  const card = [
    styles.card,
    {
      minHeight: Math.max(24, insets.top) + Math.min(424, Math.max(324, width * 0.91 + 40)),
      paddingTop: insets.top + 96,
    },
  ];
  if (!item) {
    return (
      <View style={card}>
        <Text style={styles.loading}>{t('home.heroLoading')}</Text>
      </View>
    );
  }
  const picture = item.background ?? item.poster;
  const facts = [...metaFacts(t, item), ...item.genres.slice(0, 2)].join('  ·  ');
  const saved = library.has(item.id);
  const title = (
    <Text style={styles.name} numberOfLines={2}>
      {item.name}
    </Text>
  );
  const details = () => {
    cancel();
    onDetails(item);
  };
  return (
    <View testID="home-hero" style={card}>
      <Pressable
        onPress={details}
        accessibilityRole="button"
        accessibilityLabel={item.name}
        style={StyleSheet.absoluteFill}
      >
        <Artwork
          key={item.id}
          src={phoneArt(picture)}
          retrySrc={picture}
          seed={item.id}
          style={StyleSheet.absoluteFill}
          transition={200}
        />
        <LinearGradient
          colors={[
            'rgba(11,8,21,0.86)',
            'rgba(11,8,21,0.08)',
            'rgba(11,8,21,0.04)',
            'rgba(11,8,21,0.76)',
            colors.bg,
          ]}
          locations={[0, 0.28, 0.47, 0.77, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Pressable>
      <View pointerEvents="none" style={styles.caption}>
        {item.logo ? (
          <Artwork
            key={item.logo}
            src={phoneArt(item.logo)}
            retrySrc={item.logo}
            seed={item.id}
            contentFit="contain"
            backdrop={false}
            style={styles.logo}
            fallback={title}
          />
        ) : (
          title
        )}
        {facts ? (
          <Text style={styles.facts} numberOfLines={2}>
            {facts}
          </Text>
        ) : null}
      </View>
      <View testID="hero-actions" style={[styles.buttons, isKidsProfile() && styles.familyActions]}>
        {play && (
          <Button
            label={resume?.startAt ? t('home.resume') : t('phone.play')}
            icon="play"
            kind="play"
            accessibilityLabel={`${t('phone.play')} ${item.name}`}
            onPress={play}
            busy={starting}
            style={styles.button}
          />
        )}
        {play && compact ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('home.details')}
            onPress={details}
            style={({ pressed }) => [styles.list, pressed && styles.pressed]}
          >
            <OutlineIcon name="info" size={24} />
          </Pressable>
        ) : (
          <Button
            info
            label={t('home.moreInfo')}
            accessibilityLabel={t('home.details')}
            kind={play ? 'secondary' : 'play'}
            onPress={details}
            style={play ? styles.secondary : styles.button}
          />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            saved
              ? t('library.removeLabel', { name: item.name })
              : t('library.addLabel', { name: item.name })
          }
          onPress={() => {
            cancel();
            void (saved ? library.remove(item.id) : library.add(item));
          }}
          style={({ pressed }) => [styles.list, pressed && styles.pressed]}
        >
          <Icon name={saved ? 'check' : 'plus'} size={24} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: gutter,
    paddingBottom: space.s + 40,
    marginBottom: -40,
    backgroundColor: colors.bg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  loading: { ...type.body, color: colors.textMuted, padding: space.xl },
  caption: { alignItems: 'center', gap: 13, marginBottom: 15, width: '100%' },
  name: { ...type.display, color: colors.text, textAlign: 'center' },
  logo: { width: '72%', maxWidth: 218, height: 61, justifyContent: 'center' },
  facts: { ...type.meta, color: colors.textSoft, textAlign: 'center' },
  familyActions: { marginBottom: 1 },
  buttons: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    maxWidth: 304,
    justifyContent: 'center',
  },
  button: {
    flex: 1,
    maxWidth: 154,
    minHeight: 44,
    borderRadius: radius.m,
    paddingHorizontal: space.s,
  },
  secondary: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.m,
    paddingHorizontal: space.s,
    backgroundColor: 'rgba(255,255,255,.14)',
  },
  list: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.m,
    backgroundColor: 'rgba(255,255,255,.14)',
  },
  pressed: { opacity: 0.65 },
});
