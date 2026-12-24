import { titleKey } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Menu } from '../../components/Menu';
import { rateTitle, signals } from '../../data/recommendation-signals';

export function RatingButton({ item, onFocus }: { item: MetaPreview; onFocus: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const key = titleKey(item);
  const reaction = useSyncExternalStore(signals.subscribe, signals.get).preferences.find(
    (p) => p.key === key,
  )?.reaction;
  return (
    <>
      <Button
        focusKey="details-rate"
        label={t(`recommendations.${reaction ?? 'rate'}`)}
        onFocus={onFocus}
        onPress={() => setOpen(true)}
      />
      {open && (
        <Menu
          focusKey="details-rating"
          title={t('recommendations.rateTitle')}
          options={[
            { value: 'like', label: t('recommendations.positive') },
            { value: 'dislike', label: t('recommendations.negative') },
            ...(reaction ? [{ value: 'clear', label: t('recommendations.clear') }] : []),
          ]}
          selected={reaction}
          returnFocusKey="details-rate"
          onSelect={(value) => {
            rateTitle(item, value === 'like' || value === 'dislike' ? value : undefined);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
