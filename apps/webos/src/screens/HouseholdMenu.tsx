import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Menu } from '../components/Menu';
import { shareGenres, signals } from '../data/recommendation-signals';
export function HouseholdMenu({
  returnFocusKey,
  onClose,
}: {
  returnFocusKey: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [shareError, setShareError] = useState(false);
  const { sharing } = useSyncExternalStore(signals.subscribe, signals.get);
  return (
    <Menu
      cover={{
        rows: 3,
        category: 'Settings & support',
        description: t(shareError ? 'recommendations.failed' : 'recommendations.shareTitle'),
        status: t('recommendations.sharing') + ' · ' + t(sharing ? 'common.on' : 'common.off'),
      }}
      focusKey="settings-sharing"
      title={t('recommendations.sharing')}
      options={[
        { value: 'off', label: t('recommendations.off') },
        { value: 'on', label: t('recommendations.on') },
      ]}
      selected={sharing ? 'on' : 'off'}
      returnFocusKey={returnFocusKey}
      onSelect={(value) => {
        void shareGenres(value === 'on').then((saved) => {
          if (saved) onClose();
          else setShareError(true);
        });
      }}
      onClose={onClose}
    />
  );
}
