import type { MetaPreview } from '@bannertv/protocol';
import { useTranslation } from 'react-i18next';
import { push } from '../../app/router';
import { useScreenActive } from '../../app/screen-slot';
import { Artwork } from '../../components/Artwork';
import { artworkUrl } from '../../components/artwork-size';
import { Button } from '../../components/Button';
import { isKidsProfile } from '../../data/profiles';
import { recentSearches } from '../../data/search';
import { useHomePlay } from '../../data/use-home-play';
import { useContinueItems } from '../home/ContinueRow';
import styles from './SearchScreen.module.css';

export function posterInfo(item: MetaPreview): string {
  const type = item.type === 'series' ? 'Series' : item.type === 'movie' ? 'Movie' : item.type;
  return [item.releaseInfo, type].filter(Boolean).join('  ·  ');
}

export function BestMatch({
  item,
  term,
  badge,
  onFocus,
}: {
  item: MetaPreview;
  term: string;
  badge?: string;
  onFocus: () => void;
}) {
  const { t } = useTranslation();
  const active = useScreenActive();
  const saved = useContinueItems()?.find(
    ({ preview }) => preview.type === item.type && preview.id === item.id,
  );
  const { play, starting, cancel } = useHomePlay(active ? item : null, saved, (video) =>
    push({ name: 'player', ...video }),
  );
  const series = item.type === 'series';
  const art = artworkUrl(item.background, 'backdrop');
  const poster = artworkUrl(item.poster, 'posterTile');
  const open = (episodes = false) => {
    cancel();
    recentSearches.add(term);
    push({ name: 'details', type: item.type, id: item.id, preview: item, episodes });
  };
  return (
    <div className={styles.match} data-search-line="actions" onBlur={cancel}>
      <div className={styles.backdrop} aria-hidden="true">
        <Artwork
          key={art}
          src={art}
          retrySrc={item.background}
          className={styles.scene}
          fallback={
            <Artwork key={poster} src={poster} retrySrc={item.poster} className={styles.scene} />
          }
        />
      </div>
      <div className={styles.matchText}>
        <small>
          {['Best match', series ? 'Series' : 'Movie', item.releaseInfo, badge]
            .filter(Boolean)
            .join('  ·  ')}
        </small>
        <h2>{item.name}</h2>
      </div>
      {play && !isKidsProfile() && (
        <Button
          focusKey="search-play"
          onFocus={onFocus}
          label={t(starting ? 'player.starting' : saved?.startAt ? 'home.resume' : 'player.play')}
          onPress={() => {
            recentSearches.add(term);
            play();
          }}
        />
      )}
      {series && (
        <Button
          focusKey="search-episodes"
          label={t('details.episodes')}
          onFocus={onFocus}
          onPress={() => open(true)}
        />
      )}
      <Button
        focusKey="search-details"
        label={t('home.details')}
        onFocus={onFocus}
        onPress={() => open()}
      />
    </div>
  );
}
