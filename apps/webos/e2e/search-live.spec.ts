import { expect, test, type Page } from '@playwright/test';
import { API_SERVICE } from '../src/data/api-service';
import { FIRST_ROW, mockAddons } from './addons';
import { mockServices } from './services';
import { mockPlayback, seedStreamAddon } from './play';
import { APP_URL, expectFocus, openSection, press, pressBack, watchErrors } from './tv';

const key = (page: Page, id: string) => page.locator('[data-focus-key="search-' + id + '"]');
async function open(page: Page, first = FIRST_ROW + '-tile-0') {
  await page.goto(APP_URL);
  await expectFocus(page, first);
  await openSection(page, 'search');
  await expectFocus(page, 'search-field');
}
async function type(page: Page, term: string) {
  await page.keyboard.press('Enter');
  await page.keyboard.type(term);
  await expect(key(page, 'summary')).toBeVisible();
  await page.keyboard.press('Escape');
  await expectFocus(page, 'search-field');
}

test('Search updates after two remote letters, holds focus and returns from the first poster to the exact key', async ({
  page,
}) => {
  const errors = watchErrors(page);
  const requests = await mockAddons(page);
  await open(page);
  await press(page, 'ArrowDown', 'search-key-A');
  for (const letter of 'BCDEF') await press(page, 'ArrowRight', 'search-key-' + letter);
  await press(page, 'Enter', 'search-key-F');
  await page.waitForTimeout(500);
  expect(requests.catalogs.some((path) => path.includes('search='))).toBe(false);
  await press(page, 'ArrowLeft', 'search-key-E');
  await press(page, 'Enter', 'search-key-E');
  const movie = 'search-res-0-movie-top-tile-0';
  await expect(page.locator('[data-focus-key="' + movie + '"]')).toHaveAccessibleName(/Coffee Run/);
  await expectFocus(page, 'search-key-E');
  await press(page, 'ArrowRight', 'search-key-F');
  await press(page, 'ArrowRight', movie);
  await press(page, 'ArrowLeft', 'search-key-F');
  await press(page, 'ArrowRight', movie);
  await pressBack(page);
  await expectFocus(page, 'search-key-F');
  const rightmost = await page
    .locator('[data-search-suggestions] [data-focus-key]')
    .last()
    .getAttribute('data-focus-key');
  expect(rightmost).toBeTruthy();
  await press(page, 'ArrowUp', rightmost!);
  await press(page, 'ArrowDown', 'search-key-F');
  await press(page, 'ArrowUp', rightmost!);
  await press(page, 'ArrowUp', 'search-field');
  await press(page, 'ArrowRight', 'search-filter-all');
  await press(page, 'ArrowDown', 'search-play');
  await press(page, 'ArrowDown', movie);
  await press(page, 'ArrowUp', 'search-play');
  await press(page, 'ArrowUp', 'search-filter-all');
  await press(page, 'ArrowLeft', 'search-key-F');
  for (const letter of ['L', 'R', 'X', '4', '0', 'submit'])
    await press(page, 'ArrowDown', 'search-key-' + letter);
  await press(page, 'ArrowLeft', 'search-key-clearText');
  await press(page, 'ArrowUp', 'search-key-9');
  await press(page, 'ArrowDown', 'search-key-clearText');
  await press(page, 'Enter', 'search-key-clearText');
  await expect(key(page, 'browse-movie-0')).toBeVisible();
  await expect(key(page, 'summary')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Search can narrow to movies or series, select a person and return from their credits', async ({
  page,
}) => {
  await mockAddons(page);
  await mockServices(page, { tmdb: true, search: true });
  await open(page);
  await type(page, 'en');
  await press(page, 'ArrowRight', 'search-filter-all');
  await press(page, 'ArrowRight', 'search-filter-movie');
  await press(page, 'Enter', 'search-filter-movie');
  await expect(key(page, 'res-0-movie-top-tile-0')).toBeVisible();
  await expect(key(page, 'res-0-series-top-tile-0')).toHaveCount(0);
  await press(page, 'ArrowRight', 'search-filter-series');
  await press(page, 'Enter', 'search-filter-series');
  await expect(key(page, 'res-0-series-top-tile-0')).toBeVisible();
  await expect(key(page, 'res-0-movie-top-tile-0')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Search' }).fill('tom h');
  await expect(key(page, 'suggest-tomhank')).toBeVisible();
  await page.keyboard.press('Escape');
  await key(page, 'filter-people').click();
  await expectFocus(page, 'search-filter-people');
  await press(page, 'ArrowDown', 'search-person-31');
  await press(page, 'ArrowRight', 'search-person-2524');
  await press(page, 'Enter', 'search-person-2524');
  await expect(page.getByText(/No titles found for Tom Hardy/)).toBeVisible();
  await press(page, 'ArrowLeft', 'search-person-31');
  await press(page, 'Enter', 'search-person-31');
  await press(page, 'ArrowDown', 'search-res-person-31-tile-0');
  await press(page, 'ArrowRight', 'search-res-person-31-tile-1');
  await press(page, 'ArrowUp', 'search-person-31');
  await press(page, 'ArrowUp', 'search-filter-people');
  for (const id of ['series', 'movie', 'all'])
    await press(page, 'ArrowLeft', 'search-filter-' + id);
  await press(page, 'Enter', 'search-filter-all');
  await expect(key(page, 'suggest-tomhank')).toBeVisible();
});

test('Search Episodes opens the saved episode, and Resume uses its exact video ID', async ({
  page,
}) => {
  const metaId = 'tt8000001',
    videoId = metaId + ':1:2',
    typeName = 'series';
  await mockAddons(page);
  await seedStreamAddon(page, {
    progress: [{ metaId, type: typeName, videoId, position: 600, duration: 1500 }],
    played: [{ metaId, type: typeName, videoId, name: 'Morevna Project', season: 1, episode: 2 }],
  });
  const playback = await mockPlayback(page);
  await open(page, 'home-continue-tile-0');
  await type(page, 'morevna');
  await expect(key(page, 'play')).toHaveAccessibleName(/Resume/);
  await press(page, 'ArrowRight', 'search-filter-all');
  await press(page, 'ArrowDown', 'search-play');
  await press(page, 'ArrowRight', 'search-episodes');
  await press(page, 'Enter', 'details-episodes-1');
  await pressBack(page);
  await expectFocus(page, 'search-episodes');
  await press(page, 'ArrowLeft', 'search-play');
  await press(page, 'Enter', 'player-surface');
  await expect.poll(() => playback.streams).toContain('series/' + videoId);
});

test('Search services apply together, retry partial responses and clear without losing the query', async ({
  page,
}) => {
  await mockAddons(page);
  await mockServices(page, { tmdb: true, search: true });
  const headers = { 'Access-Control-Allow-Origin': '*' };
  await page.route(API_SERVICE + '/status', (route) =>
    route.fulfill({
      headers,
      json: { tmdb: true, search: true, availability: true, releases: true },
    }),
  );
  let calls = 0;
  await page.route(API_SERVICE + '/search/availability**', async (route) => {
    const url = new URL(route.request().url());
    const titles = url.searchParams.get('titles')!.split(',');
    expect(titles).toEqual(['movie.tt1727587']);
    expect(url.searchParams.get('country')).toMatch(/^[A-Z]{2}$/);
    calls++;
    await route.fulfill({
      headers,
      json:
        calls === 1
          ? { partial: true, offers: {} }
          : { partial: false, offers: { 'movie.tt1727587': ['prime'] } },
    });
  });
  await open(page);
  await type(page, 'sintel');
  expect(calls).toBe(0);
  await key(page, 'providers').click();
  await expectFocus(page, 'search-providers-menu-0');
  await press(page, 'ArrowDown', 'search-providers-menu-1');
  await press(page, 'Enter', 'search-providers-menu-1');
  await press(page, 'ArrowDown', 'search-providers-menu-2');
  await press(page, 'Enter', 'search-providers-menu-2');
  for (let i = 3; i <= 7; i++) await press(page, 'ArrowDown', 'search-providers-menu-' + i);
  await press(page, 'Enter', 'search-providers');
  await expect(key(page, 'check')).toHaveAccessibleName('Retry unavailable sources');
  await press(page, 'ArrowDown', 'search-check');
  await press(page, 'Enter', 'search-providers');
  await expect(key(page, 'res-services-tile-0')).toHaveAccessibleName(/Sintel.*Prime Video/);
  expect(calls).toBe(2);
  await press(page, 'Enter', 'search-providers-menu-0');
  await press(page, 'Enter', 'search-providers');
  await expect(key(page, 'res-0-movie-top-tile-0')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search' })).toHaveValue('sintel');
});

test('Search keeps exact matches ahead of partial ones, ignores stale responses, and cancels Play on blur', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const headers = { 'Access-Control-Allow-Origin': '*' };
  const requests = await mockAddons(page, {
    catalogs: {
      'movie/top/search=si': async (route) => {
        await gate;
        await route.fulfill({
          headers,
          json: { metas: [{ id: 'tt8000100', type: 'movie', name: 'Old result' }] },
        });
      },
      'movie/top/search=sintel': (route) =>
        route.fulfill({
          headers,
          json: {
            metas: [
              { id: 'tt8000101', type: 'movie', name: 'Sintel Again' },
              { id: 'tt1727587', type: 'movie', name: 'Sintel' },
            ],
          },
        }),
    },
  });
  await seedStreamAddon(page, {});
  const player = await mockPlayback(page);
  await open(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('si');
  await expect.poll(() => requests.catalogs.includes('movie/top/search=si')).toBe(true);
  await page.keyboard.type('ntel');
  await expect(key(page, 'res-0-movie-top-tile-0')).toHaveAccessibleName('Sintel');
  release();
  await page.keyboard.press('Escape');
  await press(page, 'ArrowDown', 'search-suggest-sintelagain');
  await press(page, 'ArrowDown', 'search-res-0-movie-top-tile-0');
  await press(page, 'ArrowLeft', 'search-key-F');
  await press(page, 'ArrowRight', 'search-res-0-movie-top-tile-0');
  await press(page, 'ArrowUp', 'search-play');
  let allow!: () => void;
  const wait = new Promise<void>((resolve) => {
    allow = resolve;
  });
  await page.route('**/meta/movie/tt1727587.json', async (route) => {
    await wait;
    await route.fulfill({
      headers,
      json: {
        meta: {
          id: 'tt1727587',
          type: 'movie',
          name: 'Sintel',
          behaviorHints: { defaultVideoId: 'tt1727587-alt' },
        },
      },
    });
  });
  await press(page, 'Enter', 'search-play');
  await expect(key(page, 'play')).toHaveAccessibleName('Starting');
  await press(page, 'ArrowRight', 'search-details');
  const loaded = page.waitForResponse('**/meta/movie/tt1727587.json');
  allow();
  await loaded;
  await press(page, 'ArrowLeft', 'search-play');
  expect(player.streams).toEqual([]);
  await press(page, 'Enter', 'player-surface');
  await expect.poll(() => player.streams).toContain('movie/tt1727587-alt');
});

test('Cinematic title search keeps the four posters in place and the suggestions above the keypad', async ({
  page,
}) => {
  const results = [
    ['tt1160419', 'Dune', '2021', 'movie'],
    ['tt15239678', 'Dune: Part Two', '2024', 'movie'],
    ['tt10466872', 'Dune: Prophecy', '2024', 'series'],
    ['tt0087182', 'Dune', '1984', 'movie'],
    ['tt0142032', 'Frank Herbert’s Dune', '2000', 'series'],
    ['tt0287839', 'Children of Dune', '2003', 'series'],
  ].map(([id, name, releaseInfo, type]) => ({
    id,
    name,
    releaseInfo,
    type,
    genres: ['Sci-Fi'],
    background: 'https://images.metahub.space/background/medium/' + id + '/img',
    poster: 'https://images.metahub.space/poster/medium/' + id + '/img',
  }));
  const headers = { 'Access-Control-Allow-Origin': '*' };
  await mockAddons(page, {
    catalogs: {
      'movie/top/search=dune': (route) =>
        route.fulfill({ headers, json: { metas: results.filter((m) => m.type === 'movie') } }),
      'series/top/search=dune': (route) =>
        route.fulfill({ headers, json: { metas: results.filter((m) => m.type === 'series') } }),
    },
  });
  await open(page);
  await type(page, 'dune');
  const top = 'search-res-top-tile-',
    movie = 'search-res-0-movie-top-tile-0',
    series = 'search-res-0-series-top-tile-0';
  const first = key(page, 'res-top-tile-0');
  await expect(page.locator('[data-search-line=actions] img')).toBeVisible();
  await expect(page.locator('[data-row-key=search-res-top] h2')).toContainText('6 titles');
  await expect(first.locator('small')).toHaveText('2021 · Movie');
  await expect(key(page, 'more-suggestions')).toHaveText('+2');
  await expect(key(page, 'key-A')).toHaveCSS('height', '69px');
  await page.evaluate(() => document.fonts.ready);
  const box = await first.boundingBox();
  expect(box).toEqual({ x: 840, y: 524, width: 220, height: 330 });
  expect((await key(page, 'key-A').boundingBox())?.y).toBe(430);
  const shortcut = page.locator('[data-search-suggestions] [data-focus-key]').first();
  expect((await shortcut.boundingBox())?.y).toBeCloseTo(350.5, 0);
  await press(page, 'ArrowRight', 'search-filter-all');
  await press(page, 'ArrowDown', 'search-play');
  await press(page, 'ArrowDown', top + '0');
  for (let i = 1; i < 6; i++) {
    await press(page, 'ArrowRight', top + i);
    const tile = key(page, 'res-top-tile-' + i);
    await expect.poll(async () => (await tile.boundingBox())?.x).toBe(840 + 245 * Math.min(i, 3));
  }
  await press(page, 'ArrowRight', top + '5');
  await press(page, 'ArrowDown', movie);
  await press(page, 'ArrowDown', series);
  await press(page, 'ArrowDown', series);
  await press(page, 'ArrowUp', movie);
  await press(page, 'ArrowUp', top + '5');
  await press(page, 'ArrowUp', 'search-play');
  await press(page, 'ArrowUp', 'search-filter-all');
  await press(page, 'ArrowLeft', 'search-field');
  await press(page, 'ArrowDown', 'search-suggest-duneparttwo');
  await press(page, 'ArrowRight', 'search-suggest-duneprophecy');
  await press(page, 'ArrowRight', 'search-more-suggestions');
  await press(page, 'ArrowRight', 'search-play');
  await press(page, 'ArrowLeft', 'search-more-suggestions');
  await press(page, 'Enter', 'search-options-0');
  await press(page, 'ArrowDown', 'search-options-1');
  await press(page, 'Enter', 'search-field');
  await expect(page.locator('input[aria-label="Search"]')).toHaveValue('Children of Dune');
});

test('a mixed catalogue excludes fixtures from regular Search and keeps sports films', async ({
  page,
}) => {
  const headers = { 'Access-Control-Allow-Origin': '*' };
  await mockAddons(page, {
    catalogs: {
      'movie/top/search=match': (route) =>
        route.fulfill({
          headers,
          json: {
            metas: [
              {
                id: 'tt8100400',
                name: 'Match',
                type: 'movie',
                homeTeam: 'Home',
                awayTeam: 'Away',
                eventStart: '2026-10-28T20:00:00Z',
              },
              {
                id: 'tt8100401',
                name: 'Match Day',
                type: 'movie',
                genres: ['Sport'],
                releaseInfo: '2026',
              },
            ],
          },
        }),
    },
  });
  await open(page);
  await type(page, 'match');
  await expect(key(page, 'res-0-movie-top-tile-0')).toHaveAccessibleName('Match Day, 2026');
  await expect(key(page, 'res-0-movie-top-tile-1')).toHaveCount(0);
  await expect(key(page, 'sports-addons')).toHaveCount(0);
  await expect(page.locator('[data-search-line=actions] h2')).toHaveText('Match Day');
});
