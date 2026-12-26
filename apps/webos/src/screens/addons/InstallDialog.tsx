import type { InstalledAddon } from '@bannertv/core';
import { support, useSourceCheck } from './use-source-check';
import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Overlay } from '../../components/Overlay';
import { TextField } from '../../components/TextField';
import { allAddons } from '../../data/addons';
import { describeInstallError } from '../../data/describe';
import { PAIR_SERVICE } from '../../data/pairing';
import styles from './AddonsScreen.module.css';
import { PhonePanel } from './PhonePanel';

interface InstallDialogProps {
  returnFocusKey: string;
  /** Where focus goes once the addon is in: usually its card. */
  focusAfterInstall: (addon: InstalledAddon) => string;
  /** `dropped`: another address came from the phone during the install and was not used. */
  onInstalled: (addon: InstalledAddon, updated: boolean, dropped: boolean) => void;
  onClose: () => void;
}

/**
 * Adds an addon from its address: typed or spoken on the TV keyboard, or sent
 * from a phone through the pairing relay once one is deployed.
 */
export function InstallDialog(props: InstallDialogProps) {
  const { returnFocusKey, focusAfterInstall, onInstalled, onClose } = props;
  const { t } = useTranslation();
  const [address, setAddress] = useState('');
  const { check, preview } = useSourceCheck(address);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [received, setReceived] = useState(false);
  const installed = useRef<string | null>(null);
  // Set at once on Add, so an address that comes before the next render sees it.
  const busy = useRef(false);
  // An address that arrives during an install: the relay has already let it go.
  const pending = useRef<string | null>(null);
  const dropped = useRef(false);
  // An install that fails after the dialog has closed has nowhere to put it.
  useEffect(
    () => () => {
      if (pending.current !== null) dropped.current = true;
      pending.current = null;
    },
    [],
  );

  // The address arrives while the user holds a phone: fill it in and wait on Add.
  const fill = (url: string) => {
    setAddress(url);
    setError(null);
    setReceived(true);
    setFocus('install-confirm');
  };

  const install = () => {
    if (busy.current) return;
    busy.current = true;
    const before = allAddons.get().addons.map((a) => a.transportUrl);
    setWorking(true);
    setError(null);
    setReceived(false);
    allAddons.install(address).then(
      (addon) => {
        installed.current = focusAfterInstall(addon);
        const unused = dropped.current || pending.current !== null;
        onInstalled(addon, before.indexOf(addon.transportUrl) !== -1, unused);
      },
      (failure: unknown) => {
        busy.current = false;
        setWorking(false);
        const next = pending.current;
        pending.current = null;
        if (next === null) setError(describeInstallError(t, failure));
        else fill(next);
      },
    );
  };

  const receive = (url: string) => {
    if (busy.current) pending.current = url;
    else fill(url);
  };

  let status = error;
  if (working) status = t('addons.installing');
  else if (received) status = t('addons.phone.received');

  return (
    <Overlay
      focusKey="install"
      label={t('addons.installTitle')}
      defaultFocusKey="install-field"
      returnFocusKey={() => installed.current ?? returnFocusKey}
      onClose={onClose}
      placement="gallery"
    >
      <div className={styles.installCover}>
        <small>Add-ons &amp; accounts</small>
        <h2 className={styles.dialogTitle}>{t('addons.installTitle')}</h2>
        <p className={styles.dialogLead}>{t('addons.installLead')}</p>
      </div>
      <div className={styles.installBody}>
        <div className={styles.installMain}>
          <TextField
            focusKey="install-field"
            type="url"
            onArrowPress={(direction) => {
              if (direction === 'right' && doesFocusableExist('install-phone-retry')) {
                void setFocus('install-phone-retry');
                return false;
              }
              return true;
            }}
            label={t('addons.addressLabel')}
            placeholder={t('addons.addressPlaceholder')}
            value={address}
            onChange={(value) => {
              setAddress(value);
              setReceived(false);
            }}
            onSubmit={install}
          />
          {PAIR_SERVICE && (
            <div className={styles.sourceLine} data-testid="install-phone">
              Add with phone<span>Scan the QR code on the left</span>
            </div>
          )}
          <Button
            block
            focusKey="install-check"
            label={preview?.pending ? 'Checking…' : 'Check source'}
            onPress={() => {
              if (!working) {
                setError(null);
                void check();
              }
            }}
          />
          <div className={styles.sourceLine} data-testid="install-catalogues">
            Catalogues<span>{support(preview?.catalogues)}</span>
          </div>
          <div className={styles.sourceLine}>
            Streams<span>{support(preview?.streams)}</span>
          </div>
          <p className={error && !working ? styles.error : styles.status} role="status">
            {status ?? preview?.issue ?? preview?.name}
          </p>
          <div className={styles.dialogActions}>
            <Button
              variant="primary"
              focusKey="install-confirm"
              label={t('addons.install')}
              onPress={install}
            />
            <Button focusKey="install-cancel" label={t('common.cancel')} onPress={onClose} />
          </div>
        </div>
        {PAIR_SERVICE ? (
          <PhonePanel
            title={t('addons.phone.title')}
            onAddress={receive}
            focusAfterRetry="install-field"
          />
        ) : null}
      </div>
    </Overlay>
  );
}
