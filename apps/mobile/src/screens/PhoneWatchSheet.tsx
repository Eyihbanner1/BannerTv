import type { WatchHandoff } from '@bannertv/protocol';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View, StyleSheet, Text, TextInput } from 'react-native';
import { readTvCode, type SendResult, sendTvPayload } from '../data/helper-pairing';
import { reportTyping } from '../runtime/whereabouts';
import { Button, PageActions } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { colors, radius, space, type } from '../ui/theme';

const messages: Record<SendResult, string> = {
  sent: 'phoneWatch.sent',
  'bad-code': 'phoneWatch.invalid',
  gone: 'phoneWatch.invalid',
  used: 'phoneWatch.used',
  offline: 'phoneWatch.offline',
};

export function PhoneWatchSheet({ offer, onClose }: { offer: WatchHandoff; onClose: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const send = async () => {
    if (busy || result === 'sent' || !readTvCode(typed)) return;
    setBusy(true);
    const sent = await sendTvPayload(typed, { watch: offer });
    setResult(sent);
    setBusy(false);
  };
  return (
    <Sheet
      visible
      page={{ category: 'Add-ons & accounts' }}
      title={t('phoneWatch.send')}
      onClose={onClose}
    >
      <View style={{ paddingHorizontal: 17, gap: 7 }}>
        <PageActions>
          {result !== 'sent' && (
            <>
              <View style={styles.action} testID="handoff-title">
                <Text style={styles.copy}>{t('phoneWatch.send')}</Text>
              </View>
              <TextInput
                style={styles.input}
                testID="tv-code"
                value={typed}
                editable={!busy}
                onChangeText={(next) => {
                  setTyped(next);
                  setResult(null);
                }}
                placeholder={t('phoneWatch.code')}
                accessibilityLabel={t('phoneWatch.code')}
                placeholderTextColor={colors.textSubtle}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={8}
                returnKeyType="send"
                onFocus={() => reportTyping(true)}
                onBlur={() => reportTyping(false)}
                onSubmitEditing={() => void send()}
              />
              <Button
                label={t('phoneWatch.submit')}
                disabled={!readTvCode(typed)}
                busy={busy}
                onPress={() => void send()}
              />
            </>
          )}
          {result && (
            <Text style={styles.copy} accessibilityLiveRegion="polite">
              {t(messages[result])}
            </Text>
          )}
          {result === 'sent' && <Button label={t('common.done')} onPress={onClose} />}
        </PageActions>
        {result !== 'sent' && <Text style={styles.copy}>{t('phoneWatch.phoneHelp')}</Text>}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  action: {
    backgroundColor: '#37294c',
    minHeight: 54,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  copy: { ...type.body, color: colors.textMuted, marginVertical: space.m },
  input: {
    ...type.body,
    color: colors.text,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: radius.l,
    padding: space.m,
    marginBottom: 0,
    backgroundColor: colors.control,
    minHeight: 54,
  },
});
