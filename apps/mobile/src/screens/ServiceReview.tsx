import { useState } from 'react';
import { Text, StyleSheet, View } from 'react-native';
import { dependencies } from '@tv/data/dependencies';
import { SERVICES, type HealthSnapshot } from '@tv/data/health-report';
import { reportNow } from '../runtime/crash-catcher';
import { ListRow } from '../ui/Button';
import { Sheet, SheetOption } from '../ui/Sheet';
import { colors, space, type } from '../ui/theme';
import { SendReportRow } from './SendReportRow';

// The parent's This app section is restricted to grown-up profiles.
// Read the aggregate store only. Never probe a service to populate this list.
export function ServiceReview() {
  const [view, open] = useState<'health' | 'report' | null>(null);
  const [data, set] = useState<HealthSnapshot | null>(null);
  const [error, fail] = useState(false);
  const [preview, show] = useState('');
  const [expanded, expand] = useState(false);
  const read = () => {
    open('health');
    set(null);
    fail(false);
    void dependencies
      .snapshot(14)
      .then(set)
      .catch(() => fail(true));
  };
  const review = () => {
    try {
      expand(false);
      show(reportNow());
      open('report');
    } catch {
      fail(true);
    }
  };
  return (
    <>
      <ListRow title="Diagnostics" detail="Service health and local report" onPress={read} />
      <Sheet
        page={view === 'report' ? { category: 'Settings & support' } : { brand: true }}
        visible={view !== null}
        title={view === 'health' ? 'Diagnostics' : 'Send a report'}
        onClose={() => open(null)}
      >
        {view === 'health' ? (
          <>
            <Text style={s.muted}>Last 14 days · Local activity only</Text>
            {data?.rows.map((r) => (
              <View key={r.service} style={s.line}>
                <Text style={s.label}>{SERVICES[r.service]}</Text>
                <Text style={s.muted}>
                  {r.attempts ? r.answered + ' of ' + r.attempts + ' answered' : 'No samples'}
                </Text>
              </View>
            ))}
            {data && !data.rows.length && <Text style={s.muted}>No samples yet</Text>}
            {error && <Text style={s.muted}>Could not read local diagnostics.</Text>}
            <SheetOption label="Preview report" detail="Review before sharing" onPress={review} />
          </>
        ) : view === 'report' ? (
          <>
            <SheetOption
              label="Recent problems"
              inlineDetail
              detail="Local only"
              onPress={() => expand(!expanded)}
            />
            <SheetOption
              label="Playback links"
              inlineDetail
              detail="Excluded"
              selected
              disabled
              onPress={() => undefined}
            />
            <SheetOption
              label={expanded ? 'Hide preview' : 'Preview report'}
              selected={expanded}
              onPress={() => expand(!expanded)}
            />
            {expanded && (
              <Text selectable style={s.preview}>
                {preview}
              </Text>
            )}
            <SendReportRow preview={preview} asOption />
          </>
        ) : null}
        <SheetOption label="Cancel" onPress={() => open(null)} />
      </Sheet>
    </>
  );
}
const s = StyleSheet.create({
  line: {
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderColor: colors.line,
    gap: space.s,
  },
  label: { ...type.label, color: colors.text, flex: 1 },
  muted: { marginHorizontal: 16, ...type.meta, color: colors.textMuted, paddingVertical: space.s },
  preview: {
    marginHorizontal: 16,
    ...type.meta,
    color: colors.text,
    padding: space.m,
    backgroundColor: colors.bg,
    borderRadius: 12,
  },
});
