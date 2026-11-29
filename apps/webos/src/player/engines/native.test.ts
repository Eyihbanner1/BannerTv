import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNativeEngine } from './native';
import type { PlaybackError } from './types';

const tv = vi.hoisted(() => ({ webOS: true }));

vi.mock('../../platform/webos', () => ({ isWebOS: () => tv.webOS }));
vi.mock('../../platform/capabilities', () => ({ knownCapabilities: () => ({ uhd: false }) }));

class FakeSource extends EventTarget {
  src = '';
  type = '';
}

/** A video element that keeps its <source> children, and fails when told. */
class FakeVideo extends EventTarget {
  children: FakeSource[] = [];
  src = '';
  currentTime = 0;
  duration = NaN;
  error: { code: number } | null = null;
  seekable = { length: 0, start: () => 0, end: () => 0 };

  get firstChild() {
    return this.children[0] ?? null;
  }
  appendChild(child: FakeSource) {
    this.children.push(child);
  }
  removeChild(child: FakeSource) {
    this.children = this.children.filter((c) => c !== child);
  }
  removeAttribute() {}
  canPlayType = () => '';
  pause() {}
  load() {}
  play = () => Promise.resolve();
}

function open(startAt: number, url = 'https://media.example.com/film.mkv', mime?: string) {
  const video = new FakeVideo();
  const fatal = vi.fn<(error: PlaybackError) => void>();
  const engine = createNativeEngine(
    video as unknown as HTMLVideoElement,
    {
      tracks: () => undefined,
      cues: () => undefined,
      fatal,
    },
    mime,
  );
  void engine.load(url, startAt);
  return { video, fatal, engine };
}

beforeEach(() => {
  tv.webOS = true;
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { createElement: () => new FakeSource() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('hands the LG player an opaque playlist as HLS even on a Full HD TV', () => {
  const url = 'https://media.example.com/watch/token';
  const { video } = open(0, url, 'application/vnd.apple.mpegurl');
  expect(video.children[0]).toMatchObject({ src: url, type: 'application/vnd.apple.mpegurl' });
});

describe('the native engine', () => {
  it('reports a resume link that fails, which only its <source> hears about', () => {
    const { video, fatal } = open(120);
    expect(video.children).toHaveLength(1);
    video.children[0]!.dispatchEvent(new Event('error'));
    expect(fatal).toHaveBeenCalledTimes(1);
    expect(fatal.mock.calls[0]![0].kind).toBe('network');
  });

  it('moves a resumed stream to its place once, unless the viewer moved it first', () => {
    for (const viewerMoved of [false, true]) {
      const { video, engine } = open(2400);
      if (viewerMoved) {
        // Start over on a stream opened paused, before its first picture.
        video.currentTime = 0;
        engine.seeked?.();
      }
      video.dispatchEvent(new Event('playing'));
      video.currentTime = 0.7;
      video.dispatchEvent(new Event('timeupdate'));
      expect(video.currentTime).toBe(viewerMoved ? 0.7 : 2400);
    }

    tv.webOS = false;
    for (const viewerMoved of [false, true]) {
      const { video, engine } = open(2400);
      if (viewerMoved) engine.seeked?.();
      video.dispatchEvent(new Event('loadedmetadata'));
      expect(video.currentTime).toBe(viewerMoved ? 0 : 2400);
    }
  });

  it('counts a link the TV could not open as a network failure, not a format it lacks', () => {
    tv.webOS = false;
    const { video, fatal } = open(0);
    video.error = { code: 4 };
    video.dispatchEvent(new Event('error'));
    expect(fatal.mock.calls[0]![0].kind).toBe('network');
  });

  it('counts a stream with no end as live, but not a Matroska or WebM file missing its length', () => {
    for (const url of [
      'https://media.example.com/live/master.m3u8',
      'https://media.example.com/channel.ts',
    ]) {
      const { video, engine } = open(0, url);
      expect(engine.isLive()).toBe(false);
      video.duration = Infinity;
      expect(engine.isLive()).toBe(true);
    }
    for (const url of [
      'https://media.example.com/film.mkv',
      'https://media.example.com/film.webm',
    ]) {
      const { video, engine } = open(0, url);
      video.duration = Infinity;
      expect(engine.isLive()).toBe(false);
    }
  });

  it('plays live a little back from the newest moment it can seek to, when it keeps any', () => {
    const { video, engine } = open(0, 'https://media.example.com/live/master.m3u8');
    video.duration = Infinity;
    expect(engine.liveWindow()).toBeNull();
    video.seekable = { length: 1, start: () => 100, end: () => 400 };
    expect(engine.liveWindow()).toEqual({ start: 100, live: 390, slack: 10 });
    // Nothing kept to go back through: no live point to show.
    video.seekable = { length: 1, start: () => 400, end: () => 405 };
    expect(engine.liveWindow()).toBeNull();
  });
});
