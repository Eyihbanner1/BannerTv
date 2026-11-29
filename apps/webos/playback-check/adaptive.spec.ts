import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockAddons } from '../e2e/addons';
import { mockPlayback, seedStreamAddon } from '../e2e/play';
import { MOVIE, openMovie } from '../e2e/player';
import { press } from '../e2e/tv';

// Opt-in after building the webOS app. From apps/webos, with Chromium and ffmpeg (libvpx)
// installed: pnpm exec playwright test --config=playback-check. No media is stored in git.
test.use({ viewport: { width: 1920, height: 1080 } });

function makePicture(directory: string, width: number, height: number, bitrate: string) {
  mkdirSync(directory);
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=${width}x${height}:rate=8`,
    '-t',
    '96',
    '-c:v',
    'libvpx-vp9',
    '-b:v',
    bitrate,
    '-minrate',
    bitrate,
    '-maxrate',
    bitrate,
    '-deadline',
    'realtime',
    '-cpu-used',
    '8',
    '-g',
    '16',
    '-keyint_min',
    '16',
    '-an',
    '-f',
    'hls',
    '-hls_time',
    '2',
    '-hls_playlist_type',
    'vod',
    '-hls_segment_type',
    'fmp4',
    '-hls_fmp4_init_filename',
    'init.mp4',
    '-hls_segment_filename',
    join(directory, '%03d.m4s'),
    join(directory, 'media.m3u8'),
  ]);
}

const master = [
  '#EXTM3U',
  '#EXT-X-VERSION:7',
  '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="French",LANGUAGE="fr",DEFAULT=NO,AUTOSELECT=NO,URI="text.m3u8"',
  '#EXT-X-STREAM-INF:BANDWIDTH=110000,RESOLUTION=320x180,CODECS="vp09.00.10.08",SUBTITLES="subs"',
  'low/media.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=680000,RESOLUTION=640x360,CODECS="vp09.00.10.08",SUBTITLES="subs"',
  'high/media.m3u8',
].join('\n');

function servePictures(directory: string) {
  let phase: 'fast' | 'slow' | 'restored' = 'fast';
  let highSegments = 0,
    lowSegments = 0;
  return createServer((request, response) => {
    const path = request.url ?? '';
    response.setHeader('Access-Control-Allow-Origin', '*');
    if (path === '/watch' || path === '/text.m3u8') {
      response.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      response.end(
        path === '/watch'
          ? master
          : '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:96\n#EXTINF:96,\nempty.vtt\n#EXT-X-ENDLIST\n',
      );
      return;
    }
    if (path === '/empty.vtt') {
      response.end('WEBVTT\n\n');
      return;
    }
    const file = /^\/(high|low)\/(media\.m3u8|init\.mp4|\d+\.m4s)$/.exec(path);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    const body = readFileSync(join(directory, file[1]!, file[2]!));
    response.setHeader(
      'Content-Type',
      path.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4',
    );
    response.setHeader('Content-Length', body.length);
    if (!path.endsWith('.m4s')) {
      response.end(body);
      return;
    }
    if (phase === 'fast' && file[1] === 'high' && ++highSegments === 5) phase = 'slow';
    if (phase === 'slow' && file[1] === 'low' && ++lowSegments === 5) phase = 'restored';
    // About 216 kbit/s while slow: enough for the lower picture only. Send bytes throughout
    // each transfer so the player measures real throughput, independently of server latency.
    let offset = 0;
    const timer = setInterval(() => {
      const end = offset + (phase === 'slow' ? 1350 : 32000);
      response.write(body.subarray(offset, end));
      offset = end;
      if (offset >= body.length) {
        clearInterval(timer);
        response.end();
      }
    }, 50);
    response.on('close', () => clearInterval(timer));
  });
}

test('the decoded picture follows a fast, slow and recovered connection on the same timeline', async ({
  page,
}) => {
  test.setTimeout(140_000);
  const directory = mkdtempSync(join(tmpdir(), 'bannertv-pictures-'));
  const server = servePictures(directory);
  try {
    makePicture(join(directory, 'low'), 320, 180, '100k');
    makePicture(join(directory, 'high'), 640, 360, '600k');
    await new Promise<void>((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve),
    );
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await mockAddons(page);
    await seedStreamAddon(page);
    await mockPlayback(page, {
      streams: {
        [MOVIE]: [
          {
            name: 'Open test film',
            description: 'Two picture sizes',
            path: origin + '/watch',
            filename: 'master.m3u8',
          },
        ],
      },
    });
    await page.route(origin + '/**', (route) => route.continue());
    await openMovie(page);
    await page.evaluate(() => {
      const samples: { width: number; at: number }[] = [];
      const waits: { at: number; ms: number }[] = [];
      let waitingAt = 0;
      let played = false;
      const measure = (event: Event) => {
        const v = event.target;
        if (!(v instanceof HTMLVideoElement) || v.hasAttribute('aria-hidden')) return;
        if (event.type === 'playing') played = true;
        if (event.type === 'waiting' && played && !waitingAt) waitingAt = performance.now();
        if (event.type === 'playing' && waitingAt) {
          waits.push({ at: v.currentTime, ms: Math.round(performance.now() - waitingAt) });
          waitingAt = 0;
        }
        if (
          (event.type === 'playing' || event.type === 'resize') &&
          v.videoWidth &&
          samples[samples.length - 1]?.width !== v.videoWidth
        )
          samples.push({ width: v.videoWidth, at: v.currentTime });
      };
      for (const event of ['resize', 'waiting', 'playing'])
        document.addEventListener(event, measure, true);
      Object.assign(window, { pictureCheck: { samples, waits } });
    });
    await press(page, 'Enter', 'player-surface');
    const measurements = () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              pictureCheck: {
                samples: { width: number; at: number }[];
                waits: { at: number; ms: number }[];
              };
            }
          ).pictureCheck,
      );
    await expect
      .poll(async () => (await measurements()).samples.map((s) => s.width).join(','), {
        timeout: 90_000,
      })
      .toContain('640,320,640');
    const result = await measurements();
    expect(result.samples.map((s) => s.at)).toEqual(
      result.samples.map((s) => s.at).sort((a, b) => a - b),
    );
    console.log(
      'Decoded picture widths and playback times; mid-play waits:',
      JSON.stringify(result),
    );
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
