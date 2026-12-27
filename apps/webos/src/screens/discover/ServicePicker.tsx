import { useState } from 'react';
import { Menu } from '../../components/Menu';
import { Pressable } from '../../components/Pressable';
import picker from '../../components/Picker.module.css';
import { keys, platforms, type Platform } from '../../data/releases';

export function ServicePicker({
  focusKey = 'discover-providers',
  services,
  onApply,
  onArrowPress,
}: {
  focusKey?: string;
  services: Platform[];
  onApply: (selected: Platform[]) => void;
  onArrowPress: (direction: string) => boolean;
}) {
  const [draft, setDraft] = useState<Platform[]>();
  const title =
    services.length === 1
      ? platforms[services[0]!]
      : services.length
        ? services.length + ' services'
        : 'All services';
  const apply = (value: Platform[]) => {
    setDraft(undefined);
    if (keys.some((k) => services.includes(k) !== value.includes(k))) onApply(value);
  };
  return (
    <>
      <Pressable
        focusKey={focusKey}
        label={'Services: ' + title}
        className={picker.chip}
        focusedClassName={picker.focused}
        onArrowPress={onArrowPress}
        onPress={() => setDraft(services)}
      >
        <span className={picker.value}>{title}</span>
      </Pressable>
      {draft && (
        <Menu
          title="Streaming services"
          focusKey={focusKey + '-menu'}
          returnFocusKey={focusKey}
          selected={draft.length ? undefined : 'all'}
          options={[
            { value: 'all', label: 'All services', detail: 'Clear services' },
            ...keys.map((value) => ({
              value,
              label: platforms[value],
              detail: draft.includes(value) ? '✓ Selected' : '',
            })),
            {
              value: 'apply',
              label: 'Apply',
              detail: draft.length ? draft.length + ' selected' : 'All services',
            },
          ]}
          onClose={() => setDraft(undefined)}
          onSelect={(value) => {
            if (value === 'all') return apply([]);
            if (value === 'apply') return apply(draft);
            const service = keys.find((k) => k === value);
            if (service)
              setDraft(
                draft.includes(service) ? draft.filter((k) => k !== service) : [...draft, service],
              );
          }}
        />
      )}
    </>
  );
}
