import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import type { MetaPreview } from '@bannertv/protocol';
import { memo, useCallback, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { push } from '../../app/router';
import { useScreenActive } from '../../app/screen-slot';
import { Row } from '../../components/Row';
import { useSimilarTitles } from '../../data/use-similar-titles';
import { focusedKey } from '../../navigation/spatial';

export const MORE_FOCUS_KEY = 'details-more';

/** The row only requests its catalogs once the viewer moves down to it. */
export const MoreLikeThis = memo(function MoreLikeThis({
  item,
  type,
  visible,
  onArrowPress,
  onFocus,
}: {
  item: MetaPreview;
  type: string;
  /** Posters that show whole beside the episodes; the whole page's when undefined. */
  visible?: number;
  /** Focus came into the row: the page slides up to show it. */
  onArrowPress?: (direction: string) => boolean;
  onFocus: (element: HTMLElement) => void;
}) {
  const { t } = useTranslation();
  const active = useScreenActive();
  const [wanted, setWanted] = useState(false);
  const { available, items, browse, failed, retry } = useSimilarTitles(item, active && wanted);
  const hidden = !available || (!failed && items?.length === 0);
  const restoreFocus = active && hidden && focusedKey().startsWith(`${MORE_FOCUS_KEY}-tile-`);
  useLayoutEffect(() => {
    if (restoreFocus) void setFocus('details-info');
  }, [restoreFocus]);
  const onItemFocus = useCallback(
    (_: MetaPreview | undefined, element: HTMLElement) => {
      setWanted(true);
      onFocus(element);
    },
    [onFocus],
  );
  const onItemPress = useCallback(
    (other: MetaPreview) =>
      push({ name: 'details', type: other.type, id: other.id, preview: other }),
    [],
  );
  const onSeeAll = useCallback(() => {
    if (!browse) return;
    push({
      name: 'catalog',
      transportUrl: browse.addon.transportUrl,
      type,
      catalogId: browse.catalog.id,
      genre: browse.genre,
    });
  }, [browse, type]);
  if (hidden) return null;
  return (
    <Row
      onArrowPress={onArrowPress}
      focusKey={MORE_FOCUS_KEY}
      title={t('browsing.similarTitles')}
      tag={item.genres.slice(0, 2).join(' · ')}
      shape="poster"
      items={items}
      onItemFocus={onItemFocus}
      onItemPress={onItemPress}
      {...(browse ? { onSeeAll } : {})}
      {...(failed ? { error: t('browsing.similarUnavailable'), onRetry: retry } : {})}
      visible={visible}
    />
  );
});
