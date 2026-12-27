import { useState } from 'react';
import { Keyboard } from 'react-native';
import { keys, platforms, type Platform } from '@tv/data/releases';
import { Sheet, SheetOption } from '../ui/Sheet';
import { Chip } from '../ui/Chip';

/** Changes stay local until Apply. Back and dismissal leave the current list in place. */
export function ServicePicker({
  services,
  onApply,
}: {
  services: Platform[];
  onApply: (value: Platform[]) => void;
}) {
  const [draft, setDraft] = useState<Platform[]>();
  const apply = (value: Platform[]) => {
    setDraft(undefined);
    if (keys.some((k) => services.includes(k) !== value.includes(k))) onApply(value);
  };
  const label =
    services.length === 1
      ? platforms[services[0]!]
      : services.length
        ? services.length + ' services'
        : 'All services';
  return (
    <>
      <Chip
        label={label}
        on={services.length > 0}
        onPress={() => {
          Keyboard.dismiss();
          setDraft(services);
        }}
      />
      {draft && (
        <Sheet visible title="Streaming services" onClose={() => setDraft(undefined)}>
          <SheetOption label="All services" selected={!draft.length} onPress={() => apply([])} />
          {keys.map((k) => (
            <SheetOption
              key={k}
              label={platforms[k]}
              detail={draft.includes(k) ? '✓ Selected' : undefined}
              inlineDetail
              selected={draft.includes(k)}
              onPress={() =>
                setDraft(draft.includes(k) ? draft.filter((s) => s !== k) : [...draft, k])
              }
            />
          ))}
          <SheetOption
            label="Apply"
            detail={draft.length ? draft.length + ' selected' : 'All services'}
            inlineDetail
            onPress={() => apply(draft)}
          />
        </Sheet>
      )}
    </>
  );
}
