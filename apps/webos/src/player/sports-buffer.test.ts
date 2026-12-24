import { describe, expect, it, vi } from 'vitest';
import { createSportsHistory } from '../data/sports-stability';
import { labStream } from '../lab/player';
import { createSportsBuffer, sportsStart, secondsAhead } from './sports-buffer';

function fixture(saved?: number) {
  const buffer = createSportsBuffer(saved);
  let end = 0;
  const video = {
    currentTime: 0,
    buffered: { length: 1, start: () => 0, end: () => end },
  } as unknown as HTMLVideoElement;
  const rates = { current: 8e6, levels: [8e6, 2e6, 4e6, 4e6], estimate: 16e6 };
  function tick(ahead: number, eligible = true, waiting = false) {
    video.currentTime++;
    end = video.currentTime + ahead;
    return buffer.sample(video, rates, waiting, eligible);
  }
  return { tick, rates, video };
}

describe('sports stability', () => {
  it('only delays within a safe rewind window and never catches a viewer up', () => {
    const long = { start: 50, live: 100, slack: 6 };
    expect(sportsStart(long, 100)).toBe(80);
    expect(sportsStart(long, 100, 115)).toBe(90);
    expect(sportsStart(long, 100, 130)).toBeUndefined();
    expect(sportsStart({ ...long, start: 75 }, 100)).toBeUndefined();
    expect(sportsStart(long, 70)).toBeUndefined();
    expect(sportsStart(null, 100)).toBeUndefined();
  });

  it('measures the current range without counting later disconnected segments', () => {
    const video = {
      currentTime: 12,
      buffered: { length: 2, start: (i: number) => [5, 25][i], end: (i: number) => [16, 35][i] },
    } as unknown as HTMLVideoElement;
    expect(secondsAhead(video)).toBe(4);
    video.currentTime = 20;
    expect(secondsAhead(video)).toBe(0);
  });

  it('lowers one level before running out, and waits for headroom before releasing it', () => {
    const { tick, rates } = fixture();
    for (let i = 0; i < 13; i++) expect(tick(6).change).toBe(false);
    for (const n of [5, 4, 3]) expect(tick(n).change).toBe(false);
    expect(tick(2)).toMatchObject({
      change: true,
      cap: 4e6,
      risk: false,
      health: { buffer: 2, condition: 'low', bitrate: 8, bandwidth: 16 },
    });
    rates.estimate = 5e6;
    for (let i = 0; i < 62; i++) expect(tick(10).change).toBe(false);
    rates.estimate = 16e6;
    expect(tick(10)).toMatchObject({ change: true, cap: undefined });
  });

  it('uses a lower rendition during an abrupt outage, without chasing every waiting event', () => {
    const { tick } = fixture();
    expect(tick(0, true, true).change).toBe(false);
    expect(tick(0, true, true)).toMatchObject({ change: true, cap: 4e6 });
    expect(tick(0, true, true).change).toBe(false);
    tick(8);
    tick(0, true, true);
    expect(tick(0, true, true).change).toBe(false);
  });

  it('applies a learned cap and resets the recovery clock across stalls and pauses', () => {
    const { tick } = fixture(3e6);
    expect(tick(8)).toMatchObject({ change: true, cap: 2e6 });
    for (let i = 0; i < 50; i++) tick(10);
    expect(tick(1, false, true).health.condition).toBe('waiting');
    tick(8, false);
    for (let i = 0; i < 60; i++) expect(tick(10).change).toBe(false);
    expect(tick(10)).toMatchObject({ change: true, cap: 4e6 });
    expect(tick(10).change).toBe(false);
  });

  it('ignores brief dips on fixed feeds but flags sustained drainage', () => {
    const { tick, rates } = fixture();
    rates.levels = [8e6];
    for (let i = 0; i < 15; i++) expect(tick(i % 2 ? 1 : 6).risk).toBe(false);
    for (const n of [5, 4, 3, 2]) expect(tick(n).risk).toBe(false);
    expect(tick(1).risk).toBe(true);
  });

  it('remembers providers and channels privately and expires old observations', () => {
    const entry = labStream({ label: 'Channel A', url: 'https://tv.example.com/secret.m3u8' }, 0)!;
    const channel = { ...entry, stream: { ...entry.stream, name: 'Channel A' } };
    const other = { ...entry, stream: { ...entry.stream, name: 'Channel B' } };
    let stored = '';
    const history = createSportsHistory('broken', (text) => {
      stored = text;
    });
    history.observe(channel, false, 8e6);
    expect(stored).not.toMatch(/Channel|secret|https/);
    const saved = createSportsHistory(stored, () => {});
    expect(saved.preference(channel)).toEqual({ penalty: 6, ceiling: 6e6 });
    expect(saved.preference(other).penalty).toBe(2);
    expect(saved.preference({ ...channel, addonId: 'other' }).ceiling).toBeUndefined();
    const time = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86400000);
    try {
      expect(saved.preference(channel).ceiling).toBeUndefined();
    } finally {
      time.mockRestore();
    }
  });
});
