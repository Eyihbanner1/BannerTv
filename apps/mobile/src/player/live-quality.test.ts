import { describe, expect, it } from 'vitest';
import { automatic, changeLimit, liveSizes } from './live-quality';

const track = (width: number, height: number, isSupported = true) => ({
  size: { width, height },
  isSupported,
});

describe('live quality on the phone', () => {
  it('shows only supported renditions of the loaded source, once per height', () => {
    expect(
      liveSizes([
        track(960, 720),
        track(1920, 1080),
        track(1280, 720),
        track(3840, 2160, false),
        track(0, 0),
        track(-1, 480),
      ]),
    ).toEqual([
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 },
    ]);
    expect(liveSizes([])).toEqual([]);
  });
  it('changes only the native cap on a paused broadcast, then restores automatic quality', () => {
    const target = { maxResolution: null, paused: true, uri: 'original', time: 123 };
    const sizes = liveSizes([track(1280, 720), track(1920, 1080)]);
    let state = changeLimit(target, { ...automatic, sizes }, sizes[1]!);
    expect(target).toEqual({
      maxResolution: { width: 1280, height: 720 },
      paused: true,
      uri: 'original',
      time: 123,
    });
    state = changeLimit(target, state, sizes[0]!);
    expect(target.maxResolution).toEqual({ width: 1920, height: 1080 });
    expect(changeLimit(target, state, null).limit).toBeNull();
    expect(target.maxResolution).toBeNull();
  });
  it('ignores a stale choice after changing streams even when the new feed has the same size', () => {
    const target = { maxResolution: null };
    const next = { ...automatic, sizes: liveSizes([track(1280, 720)]) };
    expect(changeLimit(target, next, track(1280, 720).size)).toBe(next);
    expect(target.maxResolution).toBeNull();
  });
});
