import { useState } from 'react';
import type { MetaPreview } from '@bannertv/protocol';
import { HouseholdMenu } from '../HouseholdMenu';
import { activeProfile, isKidsProfile } from '../../data/profiles';
import { directions, tonight, type Direction } from '../../data/tonight';
import { push } from '../../app/router';
import { Button } from '../../components/Button';
import { Menu } from '../../components/Menu';
import { Overlay } from '../../components/Overlay';
import { Artwork } from '../../components/Artwork';
import s from './Tonight.module.css';
export function Tonight({ pool, close }: { pool: readonly MetaPreview[]; close: () => void }) {
  const [direction, set] = useState<Direction>('For you');
  const [at, move] = useState(0);
  const [preferences, showPreferences] = useState(false);
  const household = !isKidsProfile() && !activeProfile()?.pin;
  const [choosing, choose] = useState(false);
  const picks = tonight(pool, direction);
  const item = picks[at];
  const details = (pick: MetaPreview) => {
    close();
    push({ name: 'details', type: pick.type, id: pick.id, preview: pick });
  };
  return (
    <Overlay
      focusKey="home-picks"
      label="Tonight’s picks"
      defaultFocusKey="picks-mode"
      returnFocusKey="home-tonight"
      onClose={close}
      placement="gallery"
      gallerySection="discover"
    >
      <div className={s.scene}>
        <div className={s.content}>
          <h2>Tonight’s picks</h2>
          <div className={s.row}>
            <Button focusKey="picks-mode" label={direction} onPress={() => choose(true)} />
            {directions
              .slice(1, 4)
              .filter((d) => d !== direction)
              .map((d, i) => (
                <Button
                  key={d}
                  focusKey={'quick-pick-' + i}
                  label={d}
                  onPress={() => {
                    set(d);
                    move(0);
                  }}
                />
              ))}
            {picks.length > 1 && (
              <Button
                focusKey="picks-shuffle"
                label="Surprise me"
                onPress={() =>
                  move((at + 1 + Math.floor(Math.random() * (picks.length - 1))) % picks.length)
                }
              />
            )}
          </div>
          {item ? (
            <>
              <div className={s.feature}>
                <Artwork key={item.id} src={item.background ?? item.poster} className={s.back} />
                <div className={s.gradient}>
                  <p>Picked for {activeProfile()?.name}</p>
                  <h1>{item.name}</h1>
                  <p>
                    {[item.releaseInfo, item.runtime, ...item.genres.slice(0, 2)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <div className={s.row}>
                    {item.type === 'movie' && (
                      <Button
                        focusKey="picks-play"
                        label="Play"
                        variant="primary"
                        onPress={() => {
                          close();
                          push({
                            name: 'player',
                            type: item.type,
                            metaId: item.id,
                            videoId: item.id,
                            preview: item,
                          });
                        }}
                      />
                    )}
                    <Button
                      focusKey="picks-details"
                      label="More info"
                      onPress={() => details(item)}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p>No matches in the loaded Home rows. Try a different filter.</p>
          )}
          {picks.length > 1 && (
            <>
              <h3>More to explore</h3>
              <div className={s.row}>
                {picks
                  .filter((x) => x !== item)
                  .slice(0, 7)
                  .map((other, i) => (
                    <Button
                      key={other.type + other.id}
                      focusKey={'picks-more-' + i}
                      label={other.name}
                      onPress={() => details(other)}
                    >
                      <Artwork src={other.poster ?? other.background} className={s.thumb} />
                    </Button>
                  ))}
              </div>
            </>
          )}
        </div>
      </div>
      {household && preferences && (
        <HouseholdMenu returnFocusKey="picks-mode" onClose={() => showPreferences(false)} />
      )}
      {choosing && (
        <Menu
          cover={{
            rows: household ? 7 : 6,
            category: 'Home & discovery',
            src: item?.poster ?? item?.background,
          }}
          focusKey="picks-filters"
          title="For you"
          options={[
            ...directions.map((d) => ({
              value: d,
              label: d,
              detail:
                d === 'For you'
                  ? activeProfile()?.name
                  : d === 'Quick series'
                    ? 'Up to 35 min'
                    : d === 'Under 2h'
                      ? 'Films'
                      : undefined,
            })),
            ...(household ? [{ value: 'household', label: 'Household preferences' }] : []),
          ]}
          selected={direction}
          returnFocusKey="picks-mode"
          onSelect={(v) => {
            if (v === 'household') {
              choose(false);
              showPreferences(true);
              return;
            }
            set(v as Direction);
            move(0);
            choose(false);
          }}
          onClose={() => choose(false)}
        />
      )}
    </Overlay>
  );
}
