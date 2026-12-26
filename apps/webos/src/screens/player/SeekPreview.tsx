import { useEffect, useRef, useLayoutEffect, useState } from 'react';
import { Artwork } from '../../components/Artwork';
import styles from './PlayerScreen.module.css';

export interface PreviewSource {
  video: { readonly current: HTMLVideoElement | null };
  artwork?: string;
  id: string;
}

// One decoder only. Keep at most 12 small, recent frames in memory. Drawing
// directly between canvases needs no pixel readback or media URL access.
export function SeekPreview({ source, at }: { source: PreviewSource; at: number | null }) {
  const frames = useRef(new Map<number, HTMLCanvasElement>());
  const shown = useRef<HTMLCanvasElement>(null);
  const { video, id, artwork } = source;
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const cache = frames.current;
    const clear = () => cache.clear();
    const sample = () => {
      if (
        el.seeking ||
        el.readyState < 2 ||
        !el.videoWidth ||
        el.mediaKeys ||
        !Number.isFinite(el.currentTime)
      )
        return;
      const slot = Math.floor(el.currentTime / 8);
      if (cache.has(slot)) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 176;
        canvas.height = 99;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(el, 0, 0, 176, 99);
        if (cache.size >= 12) cache.delete(cache.keys().next().value!);
        cache.set(slot, canvas);
      } catch {
        el.removeEventListener('timeupdate', sample);
      }
    };
    el.addEventListener('emptied', clear);
    el.addEventListener('timeupdate', sample);
    return () => {
      el.removeEventListener('timeupdate', sample);
      el.removeEventListener('emptied', clear);
      clear();
    };
  }, [video, id]);
  const [cached, setCached] = useState<HTMLCanvasElement>();
  useLayoutEffect(() => {
    setCached(at === null ? undefined : frames.current.get(Math.floor(at / 8)));
  }, [id, at]);
  useEffect(() => {
    const ctx = shown.current?.getContext('2d');
    if (cached && ctx) ctx.drawImage(cached, 0, 0);
  }, [cached]);
  if (at === null) return null;
  return cached ? (
    <canvas aria-hidden="true" width={176} height={99} ref={shown} className={styles.scene} />
  ) : (
    <Artwork key={artwork} src={artwork} className={styles.scene} />
  );
}
