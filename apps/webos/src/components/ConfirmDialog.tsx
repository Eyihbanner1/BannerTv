import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { Button } from './Button';
import { Overlay } from './Overlay';
import styles from './ConfirmDialog.module.css';

interface ConfirmDialogProps {
  recovery?: boolean;
  focusKey: string;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Where focus goes afterwards. A function is read at closing time, after the choice. */
  returnFocusKey: string | (() => string);
  onConfirm: () => void;
  onCancel: () => void;
}

/** A yes-or-no question. Focus starts on the safe answer. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { focusKey, title, message, confirmLabel, cancelLabel, onConfirm, onCancel } = props;
  // Preserve Left/Right on the stacked recovery page as well as Up/Down.
  const move = (direction: string) => {
    if (!props.recovery || (direction !== 'left' && direction !== 'right')) return true;
    void setFocus(focusKey + (direction === 'left' ? '-confirm' : '-cancel'));
    return false;
  };
  return (
    <Overlay
      focusKey={focusKey}
      label={title}
      defaultFocusKey={`${focusKey}-cancel`}
      returnFocusKey={props.returnFocusKey}
      onClose={onCancel}
      placement={props.recovery ? 'gallery' : 'center'}
    >
      {props.recovery && (
        <div className={styles.pageCover}>
          <small>Profiles &amp; setup</small>PIN recovery
        </div>
      )}
      <div className={props.recovery ? styles.recovery : undefined}>
        {props.recovery && (
          <div className={styles.recoverySteps}>
            <div data-testid="pin-help">
              Forgot PIN <span>Main profile</span>
            </div>
            <div data-testid="pin-main">
              Verify main profile <span>For other profiles</span>
            </div>
            <div data-testid="pin-account">
              Use account code <span>No code available</span>
            </div>
          </div>
        )}
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.message}>{message}</p>
        <div className={styles.actions}>
          <Button
            variant="primary"
            focusKey={`${focusKey}-confirm`}
            label={confirmLabel}
            onArrowPress={move}
            onPress={onConfirm}
          />
          <Button
            focusKey={`${focusKey}-cancel`}
            label={cancelLabel}
            onArrowPress={move}
            onPress={onCancel}
          />
        </div>
      </div>
    </Overlay>
  );
}
