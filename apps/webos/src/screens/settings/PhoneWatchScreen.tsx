import { handoffMatches, type WatchHandoff } from '@bannertv/protocol';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { back, push, topRoute } from '../../app/router';
import { useScreenActive } from '../../app/screen-slot';
import { useScreenFocus } from '../../app/use-screen-focus';
import { Button } from '../../components/Button';
import { addonClient } from '../../data/addons';
import { createPairing, PAIR_SERVICE } from '../../data/pairing';
import { isKidsProfile } from '../../data/profiles';
import { useQuery } from '../../data/use-query';
import { formatTime } from '../../player/media';
import screen from '../Screen.module.css';

/** The receiver is open only while its owner is looking at this page. */
export function PhoneWatchScreen() {
  const { t } = useTranslation();
  const active = useScreenActive() && !isKidsProfile();
  const [pairing] = useState(() => createPairing({ service: PAIR_SERVICE, kind: 'watch' }));
  const state = useSyncExternalStore(pairing.subscribe, pairing.get);
  const [received, setReceived] = useState<{ offer: WatchHandoff; at: number } | null>(null);
  const offer = received?.offer;
  useEffect(() => {
    if (!active || offer) return;
    const remove = pairing.onWatch((offer) => setReceived({ offer, at: Date.now() }));
    pairing.start();
    return () => {
      remove();
      pairing.stop();
    };
  }, [active, offer, pairing]);
  const query = useMemo(() => (offer ? addonClient.meta(offer.type, offer.metaId) : null), [offer]);
  const result = useQuery(query, active);
  const title = result.data;
  const matched = received && title && handoffMatches(received.offer, title, received.at);
  const episode =
    offer?.type === 'series' ? title?.videos.find((v) => v.id === offer.videoId) : undefined;
  // Back remains a reliable default while the code is opening or the title is being checked.
  useScreenFocus('phone-watch-back');
  const play = () => {
    if (!offer || !title || !matched || isKidsProfile() || topRoute().name !== 'phone-watch')
      return;
    push({
      name: 'player',
      type: offer.type,
      metaId: offer.metaId,
      videoId: offer.videoId,
      startAt: offer.startAt,
      preview: title,
    });
  };
  return (
    <div data-choices="5" className={[screen.screen, screen.gallery].filter(Boolean).join(' ')}>
      <h1 className={screen.pageCover}>
        {<small>Add-ons & accounts</small>}
        {t('phoneWatch.receive')}
      </h1>
      {!offer && (
        <div className={screen.slot} data-testid="receive-title">
          {t('phoneWatch.receive')}
        </div>
      )}
      <div aria-live="polite">
        {offer ? (
          matched && title ? (
            <>
              <p className={screen.lead}>
                {[
                  title.name,
                  episode?.title ||
                    (episode?.episode !== undefined
                      ? t('details.untitledEpisode', { number: episode.episode })
                      : ''),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <div className={screen.column}>
                <Button
                  block
                  variant="primary"
                  focusKey="phone-watch-play"
                  label={
                    offer.startAt
                      ? t('details.resumeFrom', { time: formatTime(offer.startAt) })
                      : t('details.watch')
                  }
                  onPress={play}
                />
              </div>
            </>
          ) : (
            <p className={screen.lead}>
              {t(result.status === 'error' || title ? 'phoneWatch.missing' : 'phoneWatch.checking')}
            </p>
          )
        ) : state.status === 'waiting' ? (
          <>
            <h2 data-testid="receive-code" className={screen.slot}>
              {state.session.code.slice(0, 3)} {state.session.code.slice(3)}
            </h2>
          </>
        ) : (
          <p className={screen.slot} role="status">
            {t(
              state.status === 'opening'
                ? 'phoneWatch.opening'
                : state.status === 'expired'
                  ? 'phoneWatch.expired'
                  : 'phoneWatch.unavailable',
            )}
          </p>
        )}
      </div>
      {state.status === 'waiting' && !offer && (
        <p className={screen.lead}>{t('phoneWatch.receiveHelp')}</p>
      )}
      <div className={screen.column}>
        {offer || state.status === 'unavailable' || state.status === 'expired' ? (
          <Button
            block
            focusKey="phone-watch-new"
            label={t('phoneWatch.newCode')}
            onPress={() => (offer ? setReceived(null) : pairing.start())}
          />
        ) : null}
        <Button block focusKey="phone-watch-back" label={t('common.back')} onPress={() => back()} />
      </div>
    </div>
  );
}
