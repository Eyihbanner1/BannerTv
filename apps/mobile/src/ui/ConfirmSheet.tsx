import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, ListRow, PageActions } from './Button';
import { Sheet } from './Sheet';
import { colors, space, type } from './theme';

/** A question with two answers, as the TV's ConfirmDialog: the sure one first. */
export function ConfirmSheet({
  visible,
  recovery = false,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  visible: boolean;
  recovery?: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  /** For a step that deletes something. */
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const actions = (
    <View style={recovery ? styles.recovery : styles.box}>
      {recovery && (
        <>
          <ListRow title="Forgot PIN" value="Main profile" />
          <ListRow title="Verify main profile" value="For other profiles" />
          <ListRow title="Use account code" value="No code available" />
          <Text accessibilityRole="header" style={styles.recoveryTitle}>
            {title}
          </Text>
        </>
      )}
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {children}
      <Button
        label={confirmLabel}
        kind={danger ? 'danger' : 'primary'}
        busy={busy}
        onPress={onConfirm}
      />
      <Button label={cancelLabel} kind="quiet" onPress={onCancel} />
    </View>
  );
  return recovery ? (
    <Sheet
      visible={visible}
      page={{ category: 'Profiles & setup' }}
      title="PIN recovery"
      onClose={onCancel}
    >
      <PageActions>{actions}</PageActions>
    </Sheet>
  ) : (
    <Sheet visible={visible} title={title} onClose={onCancel}>
      {actions}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  recovery: { gap: 7, paddingHorizontal: 17 },
  recoveryTitle: { ...type.heading, color: colors.text },
  box: { gap: space.m, padding: space.l },
  message: { ...type.body, color: colors.textSoft },
});
