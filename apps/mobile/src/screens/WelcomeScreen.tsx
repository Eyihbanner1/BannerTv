import { LinearGradient } from 'expo-linear-gradient';
import { PrismMark } from '../ui/PrismMark';
import { MAIN_PROFILE_ID } from '@bannertv/core';
import { activeProfileId } from '@tv/data/profiles';
import { accountSection, accountState, checkAccountSection, openAccount } from '@tv/data/sync';
import { syncOn } from '@tv/data/sync-clock';
import { finishWelcome } from '@tv/data/welcome';
import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../ui/Button';
import { colors, radius, space, type } from '../ui/theme';

/**
 * The first run: what BannerTV is, the notice about addons, and the BannerTV account beside it,
 * for Main: Create an account opens the account screen, Join with a code opens it on the code.
 * Create shows only while the service takes new accounts.
 */
export function WelcomeScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const section = useSyncExternalStore(accountSection.subscribe, accountSection.get);
  const account = useSyncExternalStore(accountState.subscribe, accountState.get);
  const isMain = activeProfileId.get() === MAIN_PROFILE_ID;

  useEffect(() => {
    if (!isMain) return;
    checkAccountSection();
    openAccount();
  }, [isMain]);

  const offer =
    isMain &&
    section.shown &&
    !syncOn() &&
    account.engine === 'running' &&
    account.status.state === 'off';

  const go = (path: '/addons' | '/account', params: Record<string, string>) => {
    router.push({ pathname: path, params });
    finishWelcome();
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: Math.max(insets.top + space.xxl, Math.min(345, height - 499)),
          paddingBottom: insets.bottom + space.xxl,
        },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={['#f1a65e', '#9a5241', '#29172a', colors.bg]}
        style={styles.sunset}
      />
      <View style={styles.wordmark}>
        <PrismMark size={42} />
        <Text style={styles.logo}>BannerTV</Text>
      </View>
      <Text style={styles.title} accessibilityRole="header">
        {t('welcome.title')}
      </Text>
      <Text style={styles.lead}>{t('welcome.lead')}</Text>
      <View style={styles.buttons}>
        <Button
          label={t('welcome.start')}
          kind="play"
          style={styles.action}
          onPress={finishWelcome}
        />
        <Button
          label={t('welcome.addAddon')}
          style={styles.action}
          onPress={() => go('/addons', { add: '1' })}
        />
      </View>
      <Text style={styles.body}>{t('welcome.ready')}</Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('welcome.noticeTitle')}</Text>
        <Text style={styles.body}>{t('welcome.notice')}</Text>
      </View>

      {offer ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('welcome.accountTitle')}</Text>
          <Text style={styles.body}>
            {section.canCreate ? t('welcome.accountLead') : t('phone.welcomeJoinLead')}
          </Text>
          {section.canCreate ? (
            <Button label={t('account.create')} onPress={() => go('/account', {})} />
          ) : null}
          <Button label={t('welcome.join')} onPress={() => go('/account', { join: '1' })} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 25, gap: 12 },
  sunset: { position: 'absolute', left: 0, right: 0, top: 0, height: 585 },
  wordmark: { flexDirection: 'row', alignItems: 'center', minHeight: 54, marginBottom: 11 },
  logo: { ...type.title, fontSize: 33, color: colors.text },
  title: { ...type.display, fontSize: 39, lineHeight: 43.5, minHeight: 87, color: colors.text },
  lead: {
    ...type.heading,
    fontSize: 15,
    lineHeight: 20.5,
    minHeight: 41,
    maxWidth: 300,
    color: colors.textSoft,
  },
  body: { ...type.body, color: colors.textMuted },
  card: {
    backgroundColor: colors.surface1,
    borderRadius: radius.xl,
    padding: space.l,
    gap: space.s,
    borderColor: colors.line,
    borderWidth: 1,
  },
  cardTitle: { ...type.heading, color: colors.prismTop },
  buttons: { gap: 10, marginTop: 15 },
  action: { minHeight: 50, paddingVertical: 8 },
});
