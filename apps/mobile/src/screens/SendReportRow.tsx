import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shareReport } from '../runtime/crash-catcher';
import { SheetOption } from '../ui/Sheet';
import { ListRow } from '../ui/Button';

/**
 * Settings > Send a report: Android's share sheet with the report of recent problems as plain
 * text (runtime/crash-catcher.ts). Under This app, so for grown-ups only, as the TV keeps
 * reports from kids. With nothing gone wrong it still sends the app's version and screens.
 */
export function SendReportRow({
  preview,
  asOption = false,
}: {
  preview?: string;
  asOption?: boolean;
}) {
  const { t } = useTranslation();
  const [sharing, setSharing] = useState(false);
  const [notShared, setNotShared] = useState(false);
  const send = () => {
    setSharing(true);
    void shareReport(t('phone.reportTitle'), preview).then((shared) => {
      setSharing(false);
      setNotShared(!shared);
    });
  };
  if (asOption)
    return (
      <SheetOption
        label="Share report"
        {...(notShared ? { detail: t('phone.reportNotSharedShort') } : {})}
        disabled={sharing}
        onPress={send}
      />
    );
  return (
    <ListRow
      title={t('phone.sendReport')}
      detail={t('phone.sendReportDetail')}
      {...(notShared ? { value: t('phone.reportNotSharedShort') } : {})}
      disabled={sharing}
      onPress={send}
    />
  );
}
