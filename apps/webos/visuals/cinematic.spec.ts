import { expect, test, type Page } from '@playwright/test';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { seedProfiles, main, lockedWith, GUEST_ID, KIDS_ID } from '../e2e/profiles';
import { seedSports, mockSports, SPORTS_NOW } from '../e2e/sports';
import { fakeSync, mockSync, shownCode, typeInto } from '../e2e/sync';
import { mockAddons } from '../e2e/addons';
import { LIVE_HLS_PATH, mockPlayback, seedStreamAddon } from '../e2e/play';
import { pressBack, APP_URL } from '../e2e/tv';

import { layoutReport } from './layout-report';
import { stateChecks, stateData } from './states';
import { checkDirections } from './directions';
import { measure } from './geometry';

const reference = process.env.CINEMATIC_REFERENCE;
if (!reference)
  throw Error('Set CINEMATIC_REFERENCE to the local bannertv-comparison.html mockup.');
const html = readFileSync(reference, 'utf8');
const out = resolve('out/cinematic-review');
const web = resolve('../mobile/dist/web');
const url = 'http://localhost:8765';
const art = new Map(
  Array.from(html.matchAll(/--([^:; ]+):url\("data:image\/webp;base64,([^"]+)"\)/g), (m) => [
    m[1]!,
    Buffer.from(m[2]!, 'base64'),
  ]),
);
const posters = [
  'dp',
  'wild',
  'wick',
  'spidey',
  'int',
  'sin',
  'f1',
  'sev',
  'con',
  'bear',
  'sho',
  'fall',
  'ted',
  'sand',
];
const names = [
  'Dune: Part Two',
  'The Wild Robot',
  'John Wick',
  'Spider-Man',
  'Interstellar',
  'Sinners',
  'F1',
  'Severance',
  'Conclave',
  'The Bear',
  'Shogun',
  'Fallout',
  'Ted Lasso',
  'The Sandman',
];
const metas = names.map((name, i) => ({
  logo: 'https://sample.invalid/logo',
  type: 'movie',
  id: 'tt' + (8800000 + i),
  name,
  poster: 'https://sample.invalid/' + posters[i],
  background: 'https://sample.invalid/paul',
  releaseInfo: '2024',
  genres:
    i === 1
      ? ['Animation', 'Family']
      : i === 2
        ? ['Action', 'Thriller']
        : i === 3
          ? ['Adventure']
          : ['Sci-Fi', 'Adventure'],
  runtime: '2h 46m',
  imdbRating: '8.4',
  description:
    'Paul Atreides joins forces with Chani and the Fremen on his way to confront the conspirators who destroyed his family.',
  trailers: [],
}));
const phone = { width: 390, height: 844 },
  wide = { width: 844, height: 390 },
  tv = { width: 1920, height: 1080 };
type Device = 'tv' | 'mob';
export async function prepare(
  page: Page,
  device: Device,
  firstRun = false,
  sports = false,
  continued = false,
  hasSpeed = false,
  variant = '',
) {
  page.setDefaultTimeout(8000);
  await page.setViewportSize(device === 'tv' ? tv : phone);
  if (variant === 'still') await page.clock.install({ time: new Date('2026-12-26T12:00:00Z') });
  await page.route(/^https?:/, (r) => r.abort());
  const { phone: relay } = await mockAddons(page, {
    firstRun,
    catalogs: { 'movie/top': (r) => r.fulfill({ json: { metas } }) },
  });
  await page.route('**/catalog/movie/top/*.json', (r) =>
    r.fulfill({
      json: { metas: /skip=[1-9]/.test(decodeURIComponent(r.request().url())) ? [] : metas },
    }),
  );
  if (sports) {
    await page.clock.install({ time: SPORTS_NOW });
    await seedSports(page);
    await mockSports(page);
  } else if (!firstRun) {
    const story = { metaId: 'tt8000001', type: 'series' as const, videoId: 'tt8000001:1:2' };
    await seedStreamAddon(
      page,
      continued
        ? {
            progress: [{ ...story, position: 600, duration: 1500 }],
            played: [
              {
                ...story,
                name: 'Morevna Project',
                season: 1,
                episode: 2,
                background: 'https://sample.invalid/office',
                poster: 'https://sample.invalid/sev',
              },
            ],
          }
        : hasSpeed
          ? {
              kv: {
                'playback-speed': {
                  version: 1,
                  results: { 'native-file': { rates: [0.75, 1.25, 1.5], testedAt: 1000 } },
                },
              },
            }
          : { kv: stateData(variant) },
    );
  }
  await mockPlayback(page, {
    broken: variant === 'retry' ? ['/long-1080p.webm', '/movie-720p.webm'] : [],
    ...(variant === 'retry' ? { subtitles: false } : {}),
    skips: variant === 'skip' ? { 'tt8000001:1:1': { intro: [2, 35], recap: [40, 60] } } : {},
    subtitleList: [
      { id: 'en1', lang: 'eng', label: 'Open.Movie.1080p.WEB-DL.x264' },
      { id: 'en2', lang: 'eng' },
      { id: 'fr1', lang: 'fre' },
    ],
    streams: {
      tt8800001: [
        { name: 'Family 1080p', description: 'Open movie 1080p', path: '/long-1080p.webm' },
      ],
      'tt8000001:1:1': [
        {
          name: 'Test Streams\n1080p',
          description: 'Open Movie 1080p WEB-DL x264',
          path: '/long-episode-1080p.webm',
        },
      ],
      [metas[0]!.id]:
        variant === 'live' && device === 'tv'
          ? [{ name: 'Test Streams\nLive', description: 'Live broadcast', path: LIVE_HLS_PATH }]
          : [
              {
                name: 'Cinema\n1080p',
                description: 'Open Movie 1080p WEB-DL x264',
                path: '/long-1080p.webm',
              },
              {
                name: 'Cinema\n720p',
                description: 'Open Movie 720p WEB-DL x264',
                path: '/movie-720p.webm',
              },
              ...(variant === 'sources'
                ? [2160, 1080, 480].map((h) => ({
                    name: 'Alternate ' + h + 'p',
                    description: 'Open Movie ' + h + 'p WEB-DL x264',
                    path: '/long-source-' + h + 'p.webm',
                  }))
                : []),
            ],
    },
  });
  const headers = { 'access-control-allow-origin': '*' };
  // Use the reference's embedded artwork only in the isolated test catalogue.
  const people = [
    ['Timothée Chalamet', 'Paul Atreides', 'tim'],
    ['Zendaya', 'Chani', 'zen'],
    ['Rebecca Ferguson', 'Lady Jessica', 'reb'],
    ['Javier Bardem', 'Stilgar', 'jav'],
  ];
  await page.route('**/tmdb/find/tt8800000**', (r) =>
    r.fulfill({ headers, json: { movie_results: [{ id: 8800000 }], tv_results: [] } }),
  );
  await page.route('**/tmdb/movie/8800000**', (r) =>
    r.fulfill({
      headers,
      json: {
        id: 8800000,
        credits: {
          cast: people.map(([name, character, key], order) => ({
            name,
            character,
            order,
            profile_path: '/' + key + '.jpg',
          })),
        },
        release_dates: {
          results: [{ iso_3166_1: 'GB', release_dates: [{ certification: '12A', type: 3 }] }],
        },
      },
    }),
  );
  await page.route('https://image.tmdb.org/**', (r) =>
    r.fulfill({
      headers,
      contentType: 'image/webp',
      body: art.get(r.request().url().split('/').pop()!.split('.')[0]!) ?? art.get('face'),
    }),
  );
  await page.route('https://images.metahub.space/**', (r) => {
    const path = r.request().url();
    if (path.includes('/logo/')) return r.abort();
    return r.fulfill({
      headers,
      contentType: 'image/webp',
      body: art.get(
        path.includes('/background/')
          ? 'office'
          : (posters[Number(path.split('/')[5]?.slice(-1)) % posters.length] ?? 'sev'),
      ),
    });
  });
  await page.route('https://episodes.metahub.space/**', (r) =>
    r.fulfill({
      headers,
      contentType: 'image/webp',
      body: art.get(
        ['office', 'face', 'hall'][Number(r.request().url().split('/')[5]) % 3] ?? 'hall',
      ),
    }),
  );
  if (variant === 'retry' && device === 'mob')
    await page.route('**/stream/movie/' + metas[0]!.id + '.json', (r) =>
      r.fulfill({ json: { streams: [] }, headers }),
    );
  await page.route('**/status', (r) =>
    r.fulfill({
      headers,
      json: { tmdb: true, search: true, releases: true, streamingDates: true },
    }),
  );
  await page.route('**/releases?**', (r) =>
    r.fulfill({
      headers,
      json: {
        items: metas.map((item, i) => ({
          ...item,
          background: i === 0 ? item.background : item.poster,
          platforms: ['netflix'],
          released: '2030-04-' + String(10 + i),
        })),
        more: false,
      },
    }),
  );
  await page.route('**/meta/movie/' + metas[0]!.id + '.json', (r) =>
    r.fulfill({
      json: {
        meta: {
          ...metas[0],
          cast: [
            'Timothée Chalamet',
            'Zendaya',
            'Rebecca Ferguson',
            'Javier Bardem',
            'Josh Brolin',
          ],
        },
      },
    }),
  );
  await page.route('https://sample.invalid/**', (r) => {
    const k = r.request().url().split('/').pop()!;
    if (k === 'logo')
      return r.fulfill({
        contentType: 'image/svg+xml',
        body: html
          .match(/<svg class=.bt-dune[\s\S]*?<\/svg>/)![0]
          .replaceAll('currentColor', '#fff8ef')
          .replace('<svg ', '<svg width="560" height="148" '),
      });
    return r.fulfill({ contentType: 'image/webp', body: art.get(k) || art.get('paul') });
  });
  if (device === 'mob')
    await page.route(url + '/**', (r) => {
      const path = decodeURIComponent(new URL(r.request().url()).pathname);
      const file = resolve(web, '.' + path);
      return r.fulfill({
        path:
          file.startsWith(web) && existsSync(file) && path !== '/'
            ? file
            : resolve(web, 'index.html'),
      });
    });
  return relay;
}
const wait = (page: Page, ms = 560) => page.waitForTimeout(ms);
const captured = new Set<string>();
export async function shot(page: Page, device: Device, key: string) {
  await page.evaluate(() => document.fonts.ready);
  await wait(page);
  if (!(await page.locator('body').innerText())) throw Error('No visible content on ' + key);
  await page.screenshot({
    path: resolve(out, device + '-' + key + '.png'),
    scale: 'css',
    animations: 'disabled',
  });
  writeFileSync(
    resolve(out, device + '-' + key + '.json'),
    JSON.stringify(await page.evaluate(measure, false)),
  );
  captured.add(device + '-' + key);
  if (device === 'tv' && process.env.CINEMATIC_DPAD === '1') await checkDirections(page, key, out);
}
test('Compare the production UIs with the supplied Cinematic states', async ({ browser }) => {
  test.setTimeout(1800000);
  mkdirSync(out, { recursive: true });
  const gaps: string[] = [];
  // Controls and access vary with active profile, device and the capabilities of a stream.
  const strict = process.env.CINEMATIC_STRICT === '1';
  // A scoped rerun is useful when only a few screens changed. Require a
  // complete prior run and retain the evidence for untouched pairs.
  const scopes = (process.env.CINEMATIC_REFRESH ?? '').split(',').filter(Boolean);
  if (strict && scopes.length) throw Error('Strict checks need a fresh run of all screens.');
  const requested = new Set(scopes);
  const kept = scopes.length
    ? (JSON.parse(readFileSync(resolve(out, 'coverage.json'), 'utf8')) as {
        comparisons: { name: string; change: number }[];
        gaps: string[];
      })
    : undefined;
  // Retain a failed scope until it has been explicitly rerun.
  if (kept) gaps.push(...kept.gaps.filter((g) => !requested.has(g.split(' ')[0]!)));
  const scenario = async (d: Device, key: string, run: (p: Page) => Promise<void>) => {
    if (scopes.length && !requested.delete(d + '-' + key)) return;
    const p = await browser.newPage({ timezoneId: 'Europe/London' });
    try {
      await prepare(
        p,
        d,
        key === 'welcome',
        key === 'sports' || key === 'fixtures' || key === 'config',
        key === 'continue' || (d === 'tv' && key === 'sections'),
        key === 'speed',
        key,
      );
      if (d === 'mob' && key === 'live')
        await p.addInitScript(() => {
          const real = Object.getOwnPropertyDescriptor(
            HTMLMediaElement.prototype,
            'duration',
          )!.get!;
          Object.defineProperty(HTMLVideoElement.prototype, 'duration', {
            get() {
              return Number.isFinite(real.call(this)) ? Infinity : NaN;
            },
          });
        });
      if (key === 'account' || key === 'sync') await mockSync(p, fakeSync());
      if (key === 'trakt')
        await p.route('**/status', (r) =>
          r.fulfill({
            headers: { 'access-control-allow-origin': '*' },
            json: { trakt: true, tmdb: true },
          }),
        );
      if (key === 'lock')
        await seedProfiles(p, {
          profiles: [main(lockedWith('2468')), { id: GUEST_ID, name: 'Guest', colour: 2 }],
          lastId: 'main',
          askAtLaunch: true,
        });
      if (key === 'kids')
        await seedProfiles(p, {
          profiles: [main(), { id: KIDS_ID, name: 'Robin', colour: 3, kids: 'PG' }],
          lastId: KIDS_ID,
          askAtLaunch: false,
        });
      await p.goto(d === 'tv' ? APP_URL : url);
      await wait(p, 1100);
      await run(p);
    } catch (err) {
      gaps.push(d + '-' + key + ' ' + String(err).slice(0, 180));
      console.warn(
        d,
        key,
        String(err).slice(0, 240),
        (
          await p
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-335),
      );
    } finally {
      await p.close();
    }
  };
  const click = async (p: Page, k: string) => {
    const el = p.locator('[data-focus-key="' + k + '"]:visible').first();
    await el.click({ timeout: 3400 });
    await wait(p, 380);
  };
  const tap = async (p: Page, name: string | RegExp) => {
    await p
      .getByRole('button', { name, exact: typeof name === 'string' })
      .first()
      .click();
    await wait(p, 460);
  };
  const back = async (p: Page) => {
    await pressBack(p);
    await wait(p, 400);
  };
  if (process.env.CINEMATIC_STATES)
    return stateChecks(browser, { prepare, shot, url, tap, click }, process.env.CINEMATIC_STATES);
  const snap = (p: Page, k: string) => shot(p, 'tv', k);
  const mob = (p: Page, k: string) => shot(p, 'mob', k);
  for (const d of ['tv', 'mob'] as const)
    await scenario(d, 'welcome', async (p) => {
      if (d === 'tv') await p.waitForSelector('[data-focus-key="welcome-start"]');
      else await expect(p.getByText('Start browsing', { exact: true })).toBeVisible();
      await shot(p, d, 'welcome');
    });
  await scenario('tv', 'menu', async (p) => {
    await p.keyboard.press('ArrowLeft');
    await p.waitForSelector('[data-focus-key="rail-home"][data-focused="true"]');
    await snap(p, 'menu');
  });
  await scenario('tv', 'speed', async (p) => {
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-focus-key="details-watch"]');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() =>
      Array.from(document.querySelectorAll('video')).some((v) => v.currentTime > 1),
    );
    await p.keyboard.press('Enter');
    await click(p, 'player-info-button');
    await click(p, 'player-info-tab-speed');
    await snap(p, 'speed');
  });
  await scenario('tv', 'report', async (p) => {
    await click(p, 'rail-settings');
    await click(p, 'settings-diagnostics');
    await click(p, 'diagnostics-health');
    await click(p, 'diagnostics-page');
    await snap(p, 'report');
  });
  await scenario('mob', 'results', async (p) => {
    await p.getByRole('tab', { name: 'Search' }).click();
    await p.getByPlaceholder('Search for a film or series').fill('comedy');
    await expect(p.getByText('Comedy films', { exact: true })).toBeVisible();
    await mob(p, 'results');
    await tap(p, 'See all');
    await expect(p.getByRole('heading', { name: 'Comedy films' })).toBeVisible();
    await mob(p, 'catalog');
  });
  for (const d of ['tv', 'mob'] as const) {
    await scenario(d, 'account', async (p) => {
      if (d === 'tv') {
        await click(p, 'rail-settings');
        await click(p, 'settings-account');
        await p.waitForSelector('[data-focus-key="account-join"]');
        await snap(p, 'account');
        await click(p, 'account-join');
        await p.waitForSelector('[data-focus-key="account-code-field"]');
        await snap(p, 'join');
      } else {
        await p.goto(url + '/account');
        await expect(p.getByRole('button', { name: 'Join with an account code' })).toBeVisible();
        await mob(p, 'account');
        await tap(p, 'Join with an account code');
        await mob(p, 'join');
      }
    });
    await scenario(d, 'trakt', async (p) => {
      if (d === 'tv') {
        await click(p, 'rail-settings');
        await click(p, 'settings-trakt');
        await p.waitForSelector('[data-focus-key="trakt-sign-in"]');
      } else {
        await p.goto(url + '/trakt');
        await expect(p.getByText(/Trakt/i).first()).toBeVisible();
      }
      await shot(p, d, 'trakt');
    });
  }
  await scenario('tv', 'sections', async (p) => {
    await snap(p, 'home');
    await tap(p, /Add .+ to My List/);
    for (const name of ['search', 'library', 'addons', 'settings', 'discover']) {
      await click(p, 'rail-' + name);
      await snap(p, name);
      if (name === 'addons') {
        await click(p, 'addons-add');
        await snap(p, 'install');
        await back(p);
      }
      if (name === 'library') {
        await click(p, 'library-controls');
        await expect(p.locator('[data-focused="true"]')).toHaveAttribute(
          'data-focus-key',
          /^library-control-menu-/,
        );
        await snap(p, 'libFilter');
        await back(p);
        await click(p, 'library-next');
        await snap(p, 'watchNext');
        await click(p, 'library-next');
        await click(p, 'library-tab-history');
        await snap(p, 'history');
        await click(p, 'library-tab-calendar');
        await snap(p, 'calendar');
      }
    }
    await click(p, 'discover-services');
    await p.waitForSelector('[data-focus-key="release-card-0"]');
    await snap(p, 'services');
    await click(p, 'release-country');
    await snap(p, 'region');
    await back(p);
    await click(p, 'release-providers');
    await snap(p, 'serviceFilter');
    await back(p);
    await click(p, 'release-filters');
    await snap(p, 'sorting');
    await back(p);
    await click(p, 'release-service-netflix');
    await click(p, 'release-mode-network');
    await snap(p, 'network');
    await click(p, 'rail-upcoming');
    await p.waitForSelector('[data-focus-key="release-card-0"]');
    await snap(p, 'new');
    await click(p, 'release-card-0');
    await snap(p, 'releaseActions');
    await back(p);
    await click(p, 'release-mode-mine');
    await snap(p, 'mine');
  });
  await scenario('tv', 'settings', async (p) => {
    await click(p, 'rail-settings');
    await snap(p, 'settings');
    for (const [k, name] of Object.entries({
      'stream-choice': 'autoChoice',
      probing: 'probing',
      'subtitle-style': 'styleSet',
      languages: 'languages',
      'stream-helper': 'helper',
      'home-rows': 'rows',
      diagnostics: 'health',
      lab: 'lab',
      profiles: 'manage',
      subdl: 'subdl',
      'phone-watch': 'handoff',
      recommendations: 'sharing',
    })) {
      const id = 'settings-' + k;
      if (!(await p.locator('[data-focus-key="' + id + '"]:visible').count())) continue;
      await click(p, id);
      await snap(p, name);
      if (k === 'diagnostics') {
        await click(p, 'diagnostics-page');
        await snap(p, 'plays');
        await click(p, 'diagnostics-page');
        await click(p, 'diagnostics-health');
        await snap(p, 'dependencies');
        await click(p, 'diagnostics-health');
      }
      if (k === 'profiles') {
        await click(p, 'profiles-main');
        await snap(p, 'edit');
        await back(p);
      }
      await back(p);
    }
  });
  // Drive the same controls as a viewer. Only the clock and media originate in test fixtures.
  for (const d of ['tv', 'mob'] as const) {
    for (const key of ['skip', 'next', 'still', 'retry', 'live']) {
      await scenario(d, key, async (p) => {
        const episode = key !== 'retry' && key !== 'live';
        if (d === 'tv') {
          if (episode) {
            await p.keyboard.press('ArrowDown');
            await wait(p, 320);
          }
          await p.keyboard.press('Enter');
          await p.waitForSelector(
            '[data-focus-key="' +
              (episode ? 'details-episodes-0' : 'details-watch') +
              '"][data-focused="true"]',
          );
          await p.keyboard.press('Enter');
        } else {
          if (episode) {
            await p.goto(url + '/title?type=series&id=tt8000001');
            await tap(p, /^1\. Season 1 episode 1,/);
          } else {
            await p
              .getByLabel(/^Dune: Part Two/)
              .first()
              .click();
            await tap(p, 'Watch');
          }
          await p.setViewportSize(wide);
          if (key !== 'retry') {
            await p.getByLabel('Pause', { exact: true }).first().click();
            await p.getByLabel('Play', { exact: true }).first().click();
          }
        }
        if (key === 'retry') {
          await expect(
            p
              .getByText(
                /No stream could play|Couldn.t play|Could not play|Playback stopped|Unable to play|No streams|No playable|No links|No results/i,
              )
              .first(),
          ).toBeVisible({ timeout: 16000 });
        } else {
          await p.waitForFunction(() =>
            Array.from(document.querySelectorAll('video')).some(
              (v) => !v.paused && v.currentTime > 0.2,
            ),
          );
          if (key === 'skip') {
            await expect(p.getByText('Skip intro', { exact: true }).last()).toBeVisible();
          } else if (key === 'live') {
            if (d === 'tv') await p.keyboard.press('ArrowUp');
            else if (!(await p.getByLabel('Pause', { exact: true }).first().isVisible()))
              await p.mouse.click(132, 142);
            await expect(p.getByText('LIVE', { exact: true }).first()).toBeVisible();
          } else {
            if (key === 'still') await p.clock.fastForward(91 * 60 * 1000);
            await p.evaluate((end) => {
              const v = Array.from(document.querySelectorAll('video')).find((v) => !v.paused)!;
              v.currentTime = v.duration - (end ? 0.4 : 18);
            }, key === 'still');
            if (key === 'next')
              await expect(p.getByText(/^(Next episode in|Up next)/i).first()).toBeVisible({
                timeout: 12000,
              });
            else
              await expect(p.getByText('Still watching?', { exact: true })).toBeVisible({
                timeout: 12000,
              });
          }
        }
        if (
          d === 'mob' &&
          key === 'next' &&
          (await p
            .getByText(/^Next episode in/)
            .first()
            .isVisible())
        )
          await p.mouse.click(132, 142);
        if (d === 'mob' && (key === 'skip' || key === 'next')) {
          await expect(
            p.getByTestId(key === 'skip' ? 'player-drawer' : 'playback-prompt').last(),
          ).toBeVisible({ timeout: 10000 });
        }
        await shot(p, d, key);
      });
    }
  }
  await scenario('mob', 'picture', async (p) => {
    await p
      .getByLabel(/^Dune: Part Two/)
      .first()
      .click();
    await tap(p, 'Watch');
    await p.setViewportSize(wide);
    await tap(p, 'Pause');
    const bar = p.getByRole('slider').first();
    const rect = await bar.boundingBox({ timeout: 3000 });
    if (!rect) throw Error('No seek bar');
    await p.mouse.move(rect.x + rect.width * 0.5, rect.y + rect.height / 2);
    await p.mouse.down();
    await p.mouse.move(rect.x + rect.width * 0.64, rect.y + rect.height / 2, { steps: 3 });
    await expect(p.getByText(/^[+−-]\d+:/).first()).toBeVisible({ timeout: 2000 });
    await mob(p, 'seek');
    await p.mouse.up();
    await tap(p, 'More options');
    await tap(p, 'Picture controls');
    await expect(p.getByText('Fit to screen')).toBeVisible();
    await mob(p, 'picture');
  });
  for (const d of ['tv', 'mob'] as const) {
    await scenario(d, 'sync', async (p) => {
      const label = 'Last four characters of the code';
      if (d === 'tv') {
        await click(p, 'rail-settings');
        await click(p, 'settings-account');
        await click(p, 'account-create');
        const code = await shownCode(p);
        await click(p, 'account-code-saved');
        await typeInto(p, label, code.slice(-4));
        await p.keyboard.press('Enter');
        await p.waitForSelector('[data-focus-key="account-sync"]');
      } else {
        await p.goto(url + '/account');
        await tap(p, 'Create an account');
        const code = (await p.getByTestId('account-code').innerText()).replace(/\s+/g, '');
        await tap(p, "I've written it down");
        await p.getByLabel(label).fill(code.slice(-4));
        await tap(p, 'Check');
        await expect(p.getByRole('button', { name: 'Sync now' })).toBeVisible();
      }
      await expect(p.getByText('This screen is in your account.')).toBeVisible();
      await shot(p, d, 'sync');
    });
  }
  await scenario('mob', 'handoff', async (p) => {
    await p
      .getByLabel(/^Dune: Part Two/)
      .first()
      .click();
    await tap(p, /^Play on my TV|^Watch on TV/);
    await expect(p.getByText(/code on|TV code|on your TV|code shown/i).first()).toBeVisible();
    await mob(p, 'handoff');
  });
  await scenario('mob', 'crash', async (p) => {
    await p.evaluate(() => {
      Intl.PluralRules.prototype.select = () => {
        throw new Error('Injected rendering failure');
      };
    });
    await p.getByRole('tab', { name: 'Settings' }).click();
    await expect(p.getByText('Something went wrong')).toBeVisible();
    await expect(p.getByRole('button', { name: 'Start again' })).toBeVisible();
    await mob(p, 'crash');
  });
  await scenario('tv', 'profileOptions', async (p) => {
    await click(p, 'rail-settings');
    await click(p, 'settings-profiles');
    await click(p, 'profiles-main');
    await click(p, 'profile-options');
    await expect(p.getByRole('dialog', { name: 'Profile options' })).toBeVisible();
    await snap(p, 'profileOptions');
  });
  await scenario('mob', 'fixtures', async (p) => {
    await p.getByRole('tab', { name: 'Sports' }).click();
    await p.getByText('Tomorrow', { exact: true }).first().click();
    await mob(p, 'fixtures');
  });
  await scenario('tv', 'catalog', async (p) => {
    await click(p, 'rail-discover');
    await p
      .locator('[data-focus-key^="discover-"][aria-label*="genre" i]')
      .first()
      .click({ timeout: 2000 });
    await click(p, 'discover-genre-menu-1');
    await snap(p, 'catalog');
  });
  for (const d of ['tv', 'mob'] as const) {
    await scenario(d, 'config', async (p) => {
      if (d === 'tv') {
        await click(p, 'rail-addons');
        await p
          .getByRole('button', { name: /^Manage Test Sports/ })
          .first()
          .click();
      } else {
        await p.goto(url + '/addons');
        await tap(p, /^Manage Test Sports/);
      }
      await expect(p.getByText('Add-on settings', { exact: true }).last()).toBeVisible();
      await expect(p.getByText('Sports source', { exact: true }).last()).toBeVisible();
      await shot(p, d, 'config');
    });
  }
  await scenario('tv', 'about', async (p) => {
    await click(p, 'rail-settings');
    await click(p, 'settings-metadata');
    await expect(p.getByRole('dialog', { name: 'Metadata & services' })).toBeVisible();
    await snap(p, 'servicesSet');
    await back(p);
    await click(p, 'settings-about');
    await expect(p.getByRole('dialog', { name: 'About & updates' })).toBeVisible();
    await snap(p, 'updates');
  });
  for (const d of ['tv', 'mob'] as const) {
    await scenario(d, 'modes', async (p) => {
      if (d === 'tv') {
        await click(p, 'rail-upcoming');
        await click(p, 'release-sections');
      } else {
        await tap(p, 'Discover');
        await tap(p, 'New & Upcoming');
        await tap(p, 'Release sections');
      }
      await expect(p.getByText('Leaving soon', { exact: true }).last()).toBeVisible();
      await shot(p, d, 'releaseModes');
      await expect(p.getByText('Streaming dates', { exact: true }).last()).toBeVisible();
    });
    await scenario(d, 'titleTools', async (p) => {
      if (d === 'tv') {
        await p.keyboard.press('Enter');
        await wait(p, 900);
        await click(p, 'details-tools');
      } else {
        await p
          .getByLabel(/^Dune: Part Two/)
          .first()
          .click();
        await tap(p, 'Title actions');
      }
      await expect(p.getByText('Start over', { exact: true }).last()).toBeVisible();
      await shot(p, d, 'titleTools');
    });
    await scenario(d, 'tonight', async (p) => {
      if (d === 'tv') {
        await click(p, 'home-tonight');
        await p.waitForSelector('[data-focus-key="picks-details"]');
        await snap(p, 'tonight');
        await click(p, 'picks-mode');
      } else {
        await tap(p, 'All sections');
        await mob(p, 'menu');
        await tap(p, 'Tonight’s picks');
        await expect(p.getByText('Shuffle', { exact: true })).toBeVisible();
        await mob(p, 'tonight');
        await tap(p, 'For you');
      }
      const options = d === 'tv' ? p.getByRole('dialog', { name: 'For you' }) : p;
      await expect(options.getByText('Under 2h', { exact: true })).toBeVisible();
      await shot(p, d, 'recommend');
      if (d === 'tv') await click(p, 'picks-filters-2');
      else await tap(p, 'Feel-good');
      if (d === 'tv')
        await expect(
          p
            .getByRole('dialog', { name: 'Tonight’s picks' })
            .getByRole('heading', { name: 'The Wild Robot' }),
        ).toBeVisible();
      else await expect(p.getByText('The Wild Robot', { exact: true }).last()).toBeVisible();
    });
  }
  await scenario('mob', 'episodes', async (p) => {
    await p.goto(url + '/title?type=series&id=tt8000001');
    await tap(p, 'All episodes');
    await expect(p.getByText(/^Episodes · Morevna/)).toBeVisible();
    await mob(p, 'episodes');
  });
  await scenario('tv', 'series', async (p) => {
    await p.keyboard.press('ArrowDown');
    await wait(p);
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-focus-key="details-episodes-0"]');
    await snap(p, 'series');
    await p.keyboard.down('Enter');
    await wait(p, 850);
    await p.keyboard.up('Enter');
    await expect(p.getByRole('dialog').last()).toBeVisible();
    await snap(p, 'mark');
    await back(p);
    await click(p, 'details-grid');
    await snap(p, 'episodes');
  });
  await scenario('tv', 'episodePlayer', async (p) => {
    await p.keyboard.press('ArrowDown');
    await wait(p);
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-focus-key="details-episodes-0"][data-focused="true"]');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() =>
      Array.from(document.querySelectorAll('video')).some((v) => !v.paused),
    );
    await p.keyboard.press('Enter');
    await click(p, 'player-episodes-button');
    await snap(p, 'episodePlayer');
  });
  await scenario('tv', 'movie', async (p) => {
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-focus-key="details-watch"]');
    await snap(p, 'movie');
    await click(p, 'details-rate');
    await snap(p, 'rating');
    await back(p);
    await click(p, 'details-streams');
    await snap(p, 'sources');
    await click(p, 'streams-filter');
    await snap(p, 'filter');
    await back(p);
    await click(p, 'streams-sort');
    await snap(p, 'order');
  });
  await scenario('tv', 'player', async (p) => {
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-focus-key="details-watch"]');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() =>
      Array.from(document.querySelectorAll('video')).some((v) => !v.paused),
    );
    await p.waitForFunction(() =>
      Array.from(document.querySelectorAll('video')).some((v) => v.currentTime > 1),
    );
    await p.keyboard.press('Enter');
    await snap(p, 'player');
    const seek = p.locator('[data-focus-key="player-seek"]');
    await p.mouse.move(250, 700);
    await seek.hover();
    await seek.hover({ position: { x: 780, y: 22 } });
    await expect(seek.locator('img, canvas').first()).toBeVisible();
    await snap(p, 'seek');
    await tap(p, 'More');
    await snap(p, 'tools');
    await back(p);
    for (const [k, name] of Object.entries({
      quality: 'quality',
      streams: 'switcher',
      tracks: 'audio',
      info: 'info',
    })) {
      await click(p, 'player-' + k + '-button');
      await expect(p.getByRole('dialog').last()).toBeVisible();
      await snap(p, name);
      if (k === 'tracks') {
        await click(p, 'player-tracks-lang-en');
        await p.waitForSelector('[data-focus-key="player-tracks-versions"]');
        for (const panel of ['versions', 'timing', 'style']) {
          const key = 'player-tracks-' + panel;
          if (await p.locator('[data-focus-key="' + key + '"]:visible').count()) {
            await click(p, key);
            await snap(p, panel);
            await back(p);
          }
        }
      }
      if (k === 'info') {
        await click(p, 'player-info-tab-sleep');
        await snap(p, 'sleep');
      }
      await back(p);
    }
  });
  await scenario('mob', 'phone', async (p) => {
    await mob(p, 'home');
    await tap(p, /Add Dune: Part Two to My List/);
    for (const [path, k] of Object.entries({
      search: 'search',
      library: 'library',
      settings: 'settings',
      addons: 'addons',
      'manage-profiles': 'manage',
      profiles: 'profiles',
      'home-rows': 'rows',
      subdl: 'subdl',
      'title?type=series&id=tt8000001': 'series',
    })) {
      await p.goto(url + '/' + path);
      await wait(p);
      await mob(p, k);
      if (k === 'library') {
        for (const [label, key] of Object.entries({
          'What to watch next': 'watchNext',
          History: 'history',
          Calendar: 'calendar',
        })) {
          await tap(p, label);
          await mob(p, key);
        }
      }
    }
  });
  await scenario('mob', 'helper', async (p) => {
    // Android's optional helper has no web implementation. Supply its idle read only in this page.
    await p.evaluate(() => {
      const bridge = (window as unknown as { BannerAndroid?: object }).BannerAndroid;
      if (!bridge) throw new Error('Mobile bridge missing');
      Object.assign(bridge, { helperState: () => JSON.stringify({ on: false, paired: 0 }) });
    });
    await p.getByRole('tab', { name: 'Settings' }).click();
    await p
      .getByRole('button', { name: /stream helper/i })
      .first()
      .click();
    await expect(p.getByRole('switch').first()).toBeVisible();
    await mob(p, 'helper');
  });
  await scenario('mob', 'releases', async (p) => {
    await tap(p, 'Discover');
    await mob(p, 'discover');
    await tap(p, 'Streaming');
    await mob(p, 'services');
    await tap(p, /^(GB|US)$/);
    await mob(p, 'region');
    await p.keyboard.press('Escape');
    await tap(p, 'Popularity');
    await mob(p, 'sorting');
    await p.keyboard.press('Escape');
    await wait(p, 450);
    await tap(p, 'All genres');
    await mob(p, 'serviceFilter');
    await p.keyboard.press('Escape');
    await tap(p, 'Netflix');
    await tap(p, 'Original networks');
    await mob(p, 'network');
    await tap(p, 'New & Upcoming');
    await mob(p, 'new');
    await tap(p, 'Options');
    await mob(p, 'releaseActions');
    await p.keyboard.press('Escape');
    await tap(p, 'My upcoming');
    await mob(p, 'mine');
  });
  await scenario('mob', 'movie', async (p) => {
    await p
      .getByLabel(/^Dune: Part Two/)
      .first()
      .click();
    await tap(p, 'Rate');
    await mob(p, 'rating');
    await p.keyboard.press('Escape');
    await tap(p, /All streams/);
    await mob(p, 'sources');
    await tap(p, 'Quality');
    await mob(p, 'filter');
    await p.keyboard.press('Escape');
    await tap(p, /^Sort:/);
    await mob(p, 'order');
  });
  await scenario('mob', 'player', async (p) => {
    await p
      .getByLabel(/^Dune: Part Two/)
      .first()
      .click();
    await mob(p, 'movie');
    await tap(p, 'Watch');
    await p.setViewportSize(wide);
    await tap(p, 'Pause');
    await mob(p, 'player');
    await tap(p, 'More options');
    await mob(p, 'tools');
    await p.keyboard.press('Escape');
    for (const [name, key] of [
      ['Speed, Normal', 'speed'],
      ['Info', 'info'],
      ['Sleep timer, Off', 'sleep'],
    ] as const) {
      await tap(p, 'More options');
      await p.getByRole('dialog').getByRole('button', { name, exact: true }).click();
      await mob(p, key);
      await p.keyboard.press('Escape');
    }
    await tap(p, /^Quality, 1080p/);
    await mob(p, 'quality');
    await p.keyboard.press('Escape');
    await tap(p, 'Streams');
    await mob(p, 'switcher');
    await p.keyboard.press('Escape');
    await tap(p, 'Audio and subtitles');
    await mob(p, 'audio');
    await tap(p, 'English, 2 versions');
    await tap(p, /^Version, /);
    await mob(p, 'versions');
    await tap(p, /^Back, /);
    await tap(p, /^Timing, /);
    await mob(p, 'timing');
    await tap(p, /^Back, /);
    if (
      await p
        .getByRole('button', { name: /^Style, / })
        .first()
        .isVisible()
    ) {
      await tap(p, /^Style, /);
      await mob(p, 'style');
    }
  });
  for (const d of ['tv', 'mob'] as const) {
    await scenario(d, 'sports', async (p) => {
      if (d === 'tv') {
        await click(p, 'rail-sports');
        await snap(p, 'sports');
        await click(p, 'sports-fixtures');
        await click(p, 'sports-day-0');
        await snap(p, 'fixtures');
        await p.locator('[data-focus-key^="sports-row-"][aria-label^="Arsenal"]').first().click();
      } else {
        await p.getByRole('tab', { name: 'Sports' }).click();
        await mob(p, 'sports');
        await p
          .getByLabel(/^Arsenal v Brighton/)
          .last()
          .click();
      }
      await expect(p.getByText('Listed by Test Sports')).toBeVisible();
      await shot(p, d, 'event');
    });
    await scenario(d, 'kids', async (p) => {
      if (d === 'tv') {
        await expect(p.locator('[data-focus-key="rail-home"]')).toBeAttached();
        await expect(p.locator('[data-focus-key="rail-upcoming"]')).toHaveCount(0);
      } else await expect(p.getByRole('tab', { name: 'Home' })).toBeVisible();
      await shot(p, d, 'kids');
      if (d === 'tv') await click(p, 'rail-settings');
      else await p.getByRole('tab', { name: 'Settings' }).click();
      await shot(p, d, 'kidSettings');
    });
    await scenario(d, 'lock', async (p) => {
      if (d === 'tv') {
        await snap(p, 'profiles');
        await click(p, 'profile-main');
      } else await p.getByText('Main', { exact: true }).first().click();
      await p.waitForSelector('text=/PIN/i');
      await shot(p, d, 'lock');
      if (d === 'tv') await click(p, 'picker-pin-forgot');
      else await tap(p, 'Forgot PIN?');
      await shot(p, d, 'pinHelp');
    });
  }
  for (const d of ['tv', 'mob'] as const)
    await scenario(d, 'continue', async (p) => {
      if (d === 'tv') {
        await p.waitForSelector('[data-focus-key="home-continue-tile-0"][data-focused="true"]');
        await click(p, 'home-continue-tile-1');
        await p.waitForSelector('[data-focus-key="home-continue-grid-0"]');
        await snap(p, 'continue');
        await back(p);
        if (
          !(await p.locator('[data-focus-key="home-continue-tile-0"][data-focused="true"]').count())
        )
          await p.keyboard.press('ArrowLeft');
        await p.waitForSelector('[data-focus-key="home-continue-tile-0"][data-focused="true"]');
        await p.keyboard.down('Enter');
        await wait(p, 820);
        await p.keyboard.up('Enter');
      } else {
        const tile = p.getByRole('button', { name: 'Morevna Project, S1:E2' });
        await expect(tile).toBeVisible();
        await tap(p, 'See all');
        await mob(p, 'continue');
        await p.keyboard.press('Escape');
        await wait(p, 500);
        await tile.click({ delay: 900 });
      }
      await expect(
        p.getByText('Remove from Continue Watching', { exact: true }).first(),
      ).toBeVisible();
      await shot(p, d, 'continueActions');
    });
  await scenario('mob', 'preferences', async (p) => {
    await p.goto(url + '/settings');
    await p.getByText('Auto-play picks', { exact: true }).first().click();
    await mob(p, 'autoChoice');
    await p.keyboard.press('Escape');
    await tap(p, /^Subtitle style/);
    await mob(p, 'styleSet');
    await p.keyboard.press('Escape');
    for (const [label, key] of [
      ['Languages & picture', 'languages'],
      ['Metadata & services', 'servicesSet'],
      ['Notifications', 'alerts'],
      ['About & updates', 'updates'],
    ] as const) {
      const target = p.getByRole('button').filter({ hasText: label }).first();
      await target.click();
      await expect(p.getByTestId('page-cover').last()).toContainText(label);
      await wait(p, 420);
      await mob(p, key);
      await p.keyboard.press('Escape');
      await expect(p.getByTestId('page-cover')).toHaveCount(0);
    }
  });
  await scenario('mob', 'diagnostics', async (p) => {
    await p.goto(url + '/settings');
    await tap(p, /^Diagnostics/);
    await expect(p.getByText(/Last 14 days/)).toBeVisible();
    await mob(p, 'health');
    await tap(p, /^Preview report/);
    await expect(p.getByText(/Recent problems/)).toBeVisible();
    await mob(p, 'phoneReport');
    await tap(p, 'Preview report');
    await expect(p.getByText(/BannerTV phone report/).first()).toBeVisible();
  });
  await scenario('mob', 'libraryControls', async (p) => {
    await p.goto(url + '/library');
    await tap(p, 'Filters');
    await expect(p.getByText('Library controls', { exact: true })).toBeVisible();
    await mob(p, 'libFilter');
    await p.getByText('Type', { exact: true }).last().click();
    await p.getByText('Series', { exact: true }).last().click();
    await p.getByText('Type', { exact: true }).last().click();
    await p.getByText('Films and series', { exact: true }).last().click();
    await tap(p, 'Done');
    await expect(p.getByText('Library controls', { exact: true })).toHaveCount(0);
  });
  await scenario('mob', 'install', async (p) => {
    await p.goto(url + '/addons');
    await p.getByRole('button', { name: 'Add an addon' }).last().click();
    await mob(p, 'install');
  });
  await scenario('mob', 'edit', async (p) => {
    await p.goto(url + '/manage-profiles');
    await tap(p, /^Main/);
    await expect(p.getByRole('button', { name: /^Save/ }).first()).toBeVisible();
    await mob(p, 'edit');
    await p.goto(url + '/manage-profiles');
    await tap(p, 'Add a profile');
    await tap(p, /^Kids profile/);
    await mob(p, 'profileOptions');
  });
  await scenario('tv', 'results', async (p) => {
    await click(p, 'rail-search');
    await p.keyboard.press('Enter');
    await p.keyboard.type('sintel');
    await p.waitForSelector('[data-row-key="search-res-0-movie-top"]');
    await click(p, 'search-summary');
    await snap(p, 'results');
  });
  await scenario('mob', 'mark', async (p) => {
    await p.goto(url + '/title?type=series&id=tt8000001');
    const episode = p.getByRole('button', { name: /^1\. Season 1 episode 1,/ });
    await episode.click({ delay: 900 });
    await mob(p, 'mark');
    await p.keyboard.press('Escape');
    await episode.click();
    await p.setViewportSize(wide);
    await tap(p, 'Pause');
    await tap(p, 'More options');
    await tap(p, 'Episodes');
    await mob(p, 'episodePlayer');
  });
  expect([...requested]).toEqual([]);
  // Successful pairs stay available even when another scenario fails.
  const ref = await browser.newPage({ viewport: tv });
  await ref.route(/^https?:/, (r) => r.abort());
  await ref.setContent('<meta charset="utf-8">' + html);
  await ref.evaluate(() => document.fonts.ready);
  const keys = await ref
    .locator('#btcompare select')
    .first()
    .evaluate((el: HTMLSelectElement) => Array.from(el.options, (o) => o.value));
  const comparisons: { name: string; change: number }[] = [];
  for (const name of captured) {
    const [device, key] = name.split('-');
    if (!keys.includes(key!)) {
      gaps.push('Unknown reference ' + name);
      continue;
    }
    const size = await ref.evaluate(
      ({ device, key }) => {
        const root = document.querySelector('#btcompare')!;
        const select = root.querySelector('select')!;
        select.value = key!;
        select.dispatchEvent(new Event('change'));
        const view = root.querySelector<HTMLElement>(
          '.displayrow .ui.cursor-interaction.' + device,
        )!;
        const w = view.offsetWidth,
          h = view.offsetHeight;
        const copy = view.cloneNode(true) as HTMLElement;
        root.querySelector('#fixed')?.remove();
        copy.id = 'fixed';
        copy.style.cssText =
          'z-index:999999;position:fixed;top:0;left:0;transform-origin:top left;display:block;transform:scale(' +
          (device === 'tv' ? 1.2 : 1) +
          ');width:' +
          w +
          'px;height:' +
          h +
          'px;--zoom:1;';
        root.append(copy);
        return [w, h];
      },
      { device, key },
    );
    const target = resolve(out, 'ref-' + name + '.png');
    await ref.locator('#fixed').screenshot({ path: target, animations: 'disabled', scale: 'css' });
    writeFileSync(
      resolve(out, 'ref-' + name + '.json'),
      JSON.stringify(await ref.evaluate(measure, true)),
    );
    const change = await ref.evaluate(
      async ({ pair, threshold }) => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const pictures = await Promise.all(
          pair.map(async (bytes) => {
            const pic = new Image();
            pic.src = 'data:image/png;base64,' + bytes;
            await pic.decode();
            return pic;
          }),
        );
        const w = (canvas.width = pictures[0]!.width),
          h = (canvas.height = pictures[0]!.height);
        const data = pictures.map((img) => {
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return ctx.getImageData(0, 0, w, h).data;
        });
        let diff = 0;
        for (let i = 0; i < w * h * 4; i += 4)
          if ([0, 1, 2].some((c) => Math.abs(data[0]![i + c]! - data[1]![i + c]!) > threshold))
            diff++;
        return diff ? Math.max(0.1, Math.round((1000 * diff) / (w * h)) / 10) : 0;
      },
      {
        threshold: strict ? 0 : 16,
        pair: [target, resolve(out, name + '.png')].map((f) => readFileSync(f).toString('base64')),
      },
    );
    comparisons.push({ name, change });
    console.log(name, size, change);
  }
  const states = keys.flatMap((k) => [
    ...('picture alerts phoneReport crash'.split(' ').includes(k) ? [] : ['tv-' + k]),
    ...('probing sharing plays dependencies report lab'.split(' ').includes(k) ? [] : ['mob-' + k]),
  ]);
  const refreshed = Array.from(captured);
  for (const pair of kept?.comparisons ?? []) {
    if (captured.has(pair.name) || !states.includes(pair.name)) continue;
    if (
      !existsSync(resolve(out, pair.name + '.png')) ||
      !existsSync(resolve(out, 'ref-' + pair.name + '.png'))
    )
      continue;
    comparisons.push(pair);
    captured.add(pair.name);
  }
  comparisons.sort((a, b) => states.indexOf(a.name) - states.indexOf(b.name));
  const pending = states.filter((name) => !captured.has(name));
  const notes: Record<string, string> = {
    'tv-config':
      'The sports add-on has a source preference. Settings links are conditional. No add-on was removed or reconfigured.',
    'mob-config':
      'Management controls reflect the installed add-on. The replacement-link control requires a configurable add-on.',
    'tv-updates':
      'The web build shows its version. Installation and restart actions require a supported TV shell.',
    'mob-health':
      'The local aggregate report counts replies. It does not contact providers to fill empty rows.',
    'mob-phoneReport': 'The preview uses isolated test data. No report was shared.',
    'mob-crash': 'A test-only render error triggers the actual recovery screen.',
    'mob-retry':
      'The local catalogue returned no streams, exercising the empty-stream recovery screen.',
    'mob-live':
      'The test media supplies an unbounded duration to the web player. This verifies the broadcast UI only. Real HLS delivery on an Android device remains unverified.',
    'tv-player':
      'The centre cluster keeps the restart shortcut. The current test stream has no 4K or HDR metadata.',
    'tv-quality':
      'Available encodes and source details determine the list. The two-quality test fixture has no adaptive Auto stream.',
    'tv-episodePlayer':
      'Season selection is above the episode list. The selector retains direct access to each season.',
    'tv-seek':
      'The preview uses recent playback frames or falls back to the title artwork. It does not seek the playing stream.',
    'tv-settings':
      'The remote has direct shortcuts for playback settings and uses Right to reach Profiles. Grouping them into the mockup’s Playback entry would change those shortcuts. Version and service credits are also visible here.',
    'tv-movie':
      'The build exposes more title actions in one row and keeps similar titles below the cast.',
    'tv-series':
      'Season controls are above the episode cards. The test catalogue has different series artwork and episode metadata.',
    'mob-movie':
      'The build keeps playback status and TV handoff on this screen. The cast section and title actions use different spacing.',
    'mob-new':
      'The Services button expands the filters. Returning series stays accessible in the horizontally scrolling row.',
    'mob-home':
      'This profile has no saved history or sports provider. Continue watching and Sports are conditional.',
    'mob-settings':
      'The grid reflects available services. More playback controls follow the active profile.',
  };
  const report =
    '<!doctype html><html lang="en"><meta charset=utf-8><title>BannerTV • Cinematic review</title><style>body{margin:4vw;color:#faf9ff;background:#0a0812;font:16px system-ui}h1{font-size:36px}h2{margin:3em 0 .5em}p,small{color:#c8b9df;line-height:1.6}section{display:grid;gap:1vw;grid-template-columns:1fr 1fr}figure{margin:0;background:#171324;padding:.7vw;border-radius:14px;text-align:center}img{display:block;max-width:100%;max-height:80vh;margin:10px auto 0}nav{display:flex;flex-wrap:wrap;gap:8px}a{color:#ceb2ff;text-decoration:none}nav a{padding:7px 12px;background:#241e38;border-radius:8px}a:hover{text-decoration:underline}footer{margin:4em 0;line-height:1.8}</style><h1>BannerTV · Cinematic review</h1><p>' +
    comparisons.length +
    ' captured states out of ' +
    states.length +
    ' reference states. ' +
    comparisons.filter((pair) => pair.change > 0).length +
    ' show measurable pixel differences. TV 1920 × 1080. Mobile 390 × 844 or 844 × 390. Select an image for full size.</p><p>The percentage counts pixels with a difference above ' +
    (strict ? 0 : 16) +
    ' in any RGB channel after scaling to the reference frame. The test catalogue, video, profile, time and conditional settings can differ from the artwork. A difference does not identify its cause.</p><p><a href="layout.html">Layout only, overlay and measured coordinates</a></p><p>Review the <a href="#tv-player">TV player</a>, <a href="#mob-player">mobile player</a>, <a href="#tv-settings">Settings</a> or <a href="#pending">unverified states</a>.</p><nav>' +
    (kept
      ? '<p>Refreshed ' + refreshed.join(' · ') + '. The other pairs are from the previous run.</p>'
      : '') +
    comparisons.map(({ name }) => '<a href="#' + name + '">' + name + '</a>').join('') +
    '</nav>' +
    comparisons
      .map(
        ({ name, change }) =>
          '<h2 id="' +
          name +
          '">' +
          name +
          ' <small> · ' +
          change +
          '% different</small></h2>' +
          (notes[name] ? '<p>' + notes[name] + '</p>' : '') +
          '<section>' +
          ['ref-', '']
            .map(
              (prefix) =>
                '<figure>' +
                (prefix ? 'Cinematic reference' : 'Local build') +
                '<a href="' +
                prefix +
                name +
                '.png"><img alt="' +
                name +
                '" loading="lazy" src="' +
                prefix +
                name +
                '.png"></a></figure>',
            )
            .join('') +
          '</section>',
      )
      .join('') +
    '<footer id="pending"><h2>Unverified states</h2>' +
    pending.join(' · ') +
    '</footer></html>';
  writeFileSync(resolve(out, 'index.html'), report);
  writeFileSync(
    resolve(out, 'coverage.json'),
    JSON.stringify({ comparisons, pending, gaps, refreshed }, null, 2),
  );
  layoutReport(out);
  await ref.close();
  expect(gaps).toEqual([]);
  // Exact matching requires identical content, including the paused video frame.
  if (strict) {
    expect(pending).toEqual([]);
    expect(comparisons.filter((pair) => pair.change > 0)).toEqual([]);
  }
});
