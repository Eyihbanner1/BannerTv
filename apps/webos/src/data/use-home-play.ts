import type { ContinueItem } from '@bannertv/core';
import type { MetaPreview } from '@bannertv/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addonClient } from './addons';
import { isKidsProfile } from './profiles';

interface HomeVideo {
  type: string;
  metaId: string;
  videoId: string;
  preview: MetaPreview;
  startAt?: number;
}

/**
 * Shared by the LG and phone banners. A saved episode has an exact video ID.
 * New series need the episode picker, and kids need the full Details rating
 * check. Only a deliberate Play press asks a movie's addon for its default ID.
 */
export function useHomePlay(
  item: MetaPreview | null,
  resume: ContinueItem | undefined,
  open: (video: HomeVideo) => void,
) {
  const pending = useRef<(() => void) | null>(null);
  const [starting, setStarting] = useState(false);
  const cancel = useCallback(() => {
    if (!pending.current) return;
    pending.current();
    pending.current = null;
    setStarting(false);
  }, []);
  useEffect(() => cancel, [item, cancel]);

  function play() {
    if (!item || isKidsProfile() || pending.current) return;
    const video = { type: item.type, metaId: item.id, preview: item };
    if (resume) {
      open({ ...video, videoId: resume.videoId, startAt: resume.startAt });
      return;
    }
    if (item.type !== 'movie') return;
    const query = addonClient.meta(item.type, item.id);
    function check() {
      const state = query.get();
      if (!pending.current || state.status === 'idle' || state.status === 'loading') return;
      cancel();
      // Same fallback as Watch on Details for a film without metadata.
      if (!isKidsProfile()) {
        open({ ...video, videoId: state.data?.behaviorHints.defaultVideoId ?? video.metaId });
      }
    }
    setStarting(true);
    pending.current = query.subscribe(check);
    query.load();
    check();
  }

  const playable = !!item && !isKidsProfile() && (!!resume || item.type === 'movie');
  return { play: playable ? play : undefined, starting, cancel };
}
