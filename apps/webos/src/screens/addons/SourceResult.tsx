import {
  assessStream,
  describeStream,
  type InstalledAddon,
  type Query,
  SEVERE_WARNINGS,
  type StreamEntry,
} from '@bannertv/core';
import { boardCatalogs, type MetaPreview, supportsResource } from '@bannertv/protocol';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { openSection, push } from '../../app/router';
import { Button } from '../../components/Button';
import { Overlay } from '../../components/Overlay';
import { addonClient, addonCollection } from '../../data/addons';
import { isKidsProfile } from '../../data/profiles';
import { tvCapabilities } from '../../platform/capabilities';
import { noteRequestHeaders } from '../../player/request-headers';
import { aired, groupSeasons } from '../details/seasons';
import styles from './AddonsScreen.module.css';

interface Example {
  item: MetaPreview;
  videoId: string;
  stream: StreamEntry;
}

/** Reuse the player's cached addon requests. Leaving setup stops listening and starting further requests. */
function read<T>(query: Query<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    function check() {
      const state = query.get();
      if (!signal.aborted && state.status !== 'error' && state.status !== 'success') return;
      stop();
      signal.removeEventListener('abort', check);
      resolve(signal.aborted ? undefined : state.data);
    }
    const stop = query.subscribe(check);
    signal.addEventListener('abort', check);
    query.load();
    check();
  });
}

async function findExample(addon: InstalledAddon, signal: AbortSignal): Promise<Example | null> {
  const tv = await tvCapabilities();
  const enabled = addonCollection.get().addons;
  if (
    signal.aborted ||
    isKidsProfile() ||
    !enabled.some((a) => a.transportUrl === addon.transportUrl)
  )
    return null;
  // Start with the new source's own catalogue. A stream-only addon can supply
  // playback for titles from another catalogue, such as Cinemeta.
  const sources = [addon, ...enabled.filter((a) => a.transportUrl !== addon.transportUrl)];
  const seen = new Set<string>();
  for (const source of sources) {
    const catalog = boardCatalogs(source.manifest).find((c) =>
      supportsResource(addon.manifest, 'stream', c.type),
    );
    if (!catalog) continue;
    const items = await read(addonClient.catalog(source, catalog.type, catalog.id), signal);
    for (const item of items ?? []) {
      if (signal.aborted || isKidsProfile()) return null;
      if (seen.size >= 3) return null;
      const key = item.type + ':' + item.id;
      if (seen.has(key) || !supportsResource(addon.manifest, 'stream', item.type)) continue;
      if (item.type !== 'series' && !supportsResource(addon.manifest, 'stream', item.type, item.id))
        continue;
      seen.add(key);
      let videoId = item.id;
      if (item.type === 'series') {
        const meta = await read(addonClient.meta(item.type, item.id), signal);
        if (!meta) continue;
        const first = groupSeasons(meta.videos)[0]?.videos[0];
        const id =
          meta.behaviorHints.defaultVideoId ??
          (first && aired(first, Date.now()) ? first.id : undefined);
        if (!id) continue;
        videoId = id;
      }
      if (!supportsResource(addon.manifest, 'stream', item.type, videoId)) continue;
      const answers = addonClient.streams(item.type, videoId);
      const addonRank = answers.findIndex(
        (answer) => answer.addon.transportUrl === addon.transportUrl,
      );
      const answer = answers[addonRank];
      if (!answer) continue;
      const streams = await read(answer.query, signal);
      for (const [rank, stream] of (streams ?? []).entries()) {
        const facts = describeStream(stream);
        const assessment = assessStream(stream, facts, tv);
        if (
          assessment.action.kind !== 'play' ||
          facts.sample ||
          assessment.warnings.some((w) => SEVERE_WARNINGS.has(w))
        )
          continue;
        return {
          item,
          videoId,
          stream: { stream, rank, addonRank, addonId: addon.manifest.id, facts, assessment },
        };
      }
    }
    if (signal.aborted) return null;
  }
  return null;
}

interface Props {
  addon: InstalledAddon;
  returnFocusKey: string;
  onClose: () => void;
  onConnect: () => void;
}

export function SourceResult({ addon, returnFocusKey, onClose, onConnect }: Props) {
  const { t } = useTranslation();
  const enabled = useSyncExternalStore(addonCollection.subscribe, addonCollection.get).addons;
  const active = enabled.some((a) => a.transportUrl === addon.transportUrl) && !isKidsProfile();
  const canStream = active && addon.manifest.resources.some((r) => r.name === 'stream');
  const [example, setExample] = useState<Example | null>();
  useEffect(() => {
    if (!canStream) return;
    const controller = new AbortController();
    void findExample(addon, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) setExample(found);
      })
      .catch(() => {
        if (!controller.signal.aborted) setExample(null);
      });
    return () => controller.abort();
  }, [addon, canStream]);

  const provides = ['catalog', 'meta', 'stream', 'subtitles']
    .filter((name) => addon.manifest.resources.some((r) => r.name === name))
    .map((name) => t('addons.resources.' + name))
    .join(t('common.listSeparator'));
  const title = t('welcome.sourceAdded', { name: addon.manifest.name });
  return (
    <Overlay
      focusKey="source-result"
      label={title}
      defaultFocusKey="source-browse"
      returnFocusKey={returnFocusKey}
      onClose={onClose}
      placement="center"
    >
      <h2 className={styles.dialogTitle}>{title}</h2>
      {provides && (
        <p className={styles.dialogLead}>{t('welcome.sourceProvides', { resources: provides })}</p>
      )}
      <p className={styles.status} role="status">
        {!canStream
          ? t('welcome.sourceBrowseOnly')
          : example === undefined
            ? t('welcome.sourceChecking')
            : !example
              ? t('welcome.sourceMiss')
              : ''}
      </p>
      <div className={styles.dialogActions}>
        <Button
          focusKey="source-browse"
          label={t('welcome.browseCatalogue')}
          onPress={() => {
            onClose();
            openSection('home');
          }}
        />
        {canStream && example && (
          <Button
            variant="primary"
            focusKey="source-play"
            label={t('welcome.sourcePlay', { title: example.item.name })}
            onPress={() => {
              if (isKidsProfile()) return;
              noteRequestHeaders(example.stream.stream);
              onClose();
              push(
                {
                  name: 'player',
                  type: example.item.type,
                  metaId: example.item.id,
                  videoId: example.videoId,
                  preview: example.item,
                  stream: example.stream,
                },
                returnFocusKey,
              );
            }}
          />
        )}
        <Button focusKey="source-another" label={t('welcome.sourceAnother')} onPress={onConnect} />
      </div>
    </Overlay>
  );
}
