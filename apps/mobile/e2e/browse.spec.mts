import { expect, type Locator, test, type Page } from '@playwright/test';
import { mockAddons } from '../../webos/e2e/addons.ts';
import { mockPlayback, readKv, seedStreamAddon } from '../../webos/e2e/play.ts';

/*
 * Browse, Continue Watching's held menu and episode marks on the phone, against the TV
 * journeys' fake addons.
 */

/** Morevna Project, whose first season has eight episodes. */
const SERIES = 'tt8000001';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/**
 * A long press, once the last sheet has gone and the page has settled: the title's buttons
 * change with the marks, and a row that moves under the finger is not held.
 */
async function hold(page: Page, target: Locator): Promise<void> {
  await expect(page.getByRole('button', { name: /^Mark / })).toHaveCount(0);
  await page.waitForTimeout(500);
  await target.click({ delay: 900 });
}

async function openApp(page: Page): Promise<void> {
  await page.route(/^http:\/\/localhost:8765\//, (route) => route.continue());
  await page.goto('/');
}

test('Home lets a phone save the featured film, open its row settings and play it on request', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await mockAddons(page);
  await seedStreamAddon(page);
  const mock = await mockPlayback(page);
  await openApp(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Add Elephants Dream to My List').click();
  await button('Remove Elephants Dream from My List').click();
  await expect(button('Add Elephants Dream to My List')).toBeVisible();
  await button('Home rows').click();
  await expect(page.getByRole('heading', { name: 'Home rows' })).toBeVisible();
  await page.getByLabel('Back').first().click();
  await expect(button('Play Elephants Dream')).toBeVisible();
  expect(mock.streams).toEqual([]);
  await button('Play Elephants Dream').click();
  await expect.poll(() => mock.streams).toContain('movie/tt0807840');
  expect(errors).toEqual([]);
});

test('Browse picks a type, a catalog and a genre, and keeps them for next time', async ({
  page,
}) => {
  const errors = watchErrors(page);
  const requests = await mockAddons(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Discover' }).click();
  await expect(page.getByRole('button', { name: 'Movies' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All genres' })).toBeVisible();

  await page.getByRole('button', { name: 'Series' }).click();
  await page.getByRole('button', { name: 'Featured' }).click();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await expect.poll(() => requests.catalogs).toContain('series/imdbRating/genre=Animation');
  // A catalog that needs a genre starts on its first.
  await page.getByRole('button', { name: 'New' }).click();
  await expect
    .poll(() => requests.catalogs.some((c) => c.startsWith('series/year/genre=')))
    .toBe(true);
  await expect(page.getByRole('button', { name: 'All genres' })).toHaveCount(0);

  await page.getByLabel('Back').first().click();
  await page.getByRole('button', { name: 'Discover' }).click();
  // Back on New, which needs a genre, so there is no All genres.
  await expect(page.getByRole('button', { name: 'Featured' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All genres' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a long press on Continue Watching takes the title off the row', async ({ page }) => {
  const errors = watchErrors(page);
  await mockAddons(page);
  await seedStreamAddon(page, {
    progress: [
      { metaId: SERIES, type: 'series', videoId: `${SERIES}:1:2`, position: 600, duration: 1500 },
    ],
    played: [
      {
        videoId: `${SERIES}:1:2`,
        metaId: SERIES,
        type: 'series',
        name: 'Morevna Project',
        season: 1,
        episode: 2,
      },
    ],
  });
  await mockPlayback(page);
  await openApp(page);
  await expect(page.getByText('Continue watching')).toBeVisible();
  await page.getByRole('button', { name: 'See all', exact: true }).first().click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Morevna Project, S1:E2' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Morevna Project, S1:E2' }).click({ delay: 900 });
  await page.getByRole('button', { name: 'Remove from Continue Watching' }).click();
  await expect(page.getByText('Continue watching')).toHaveCount(0);
  await expect
    .poll(async () => {
      const saved = (await readKv(page, 'progress')) as { continueRow?: false }[] | undefined;
      return saved?.[0]?.continueRow;
    })
    .toBe(false);
  expect(errors).toEqual([]);
});

test('a long press on an episode marks it watched, and its season', async ({ page }) => {
  const errors = watchErrors(page);
  await mockAddons(page);
  await seedStreamAddon(page);
  await mockPlayback(page);
  await openApp(page);
  await page
    .getByLabel(/^Morevna Project/)
    .first()
    .click();
  const first = page.getByRole('button', { name: /^1\. Season 1 episode 1,/ });
  await first.click({ delay: 900 });
  await page.getByRole('button', { name: 'Mark as watched' }).click();
  await expect(first).toHaveAttribute('aria-label', /, watched$/);

  await hold(page, first);
  await page.getByRole('button', { name: 'Mark season 1 as watched' }).click();
  await expect(
    page.getByRole('button', { name: /^3\. Season 1 episode 3,.*, watched$/ }),
  ).toBeVisible();

  await hold(page, first);
  await page.getByRole('button', { name: 'Mark season 1 as unwatched' }).click();
  await expect(first).not.toHaveAttribute('aria-label', /, watched$/);
  expect(errors).toEqual([]);
});

test('a genre on a title opens its catalog on it, and a name in the cast opens Search', async ({
  page,
}) => {
  const errors = watchErrors(page);
  const requests = await mockAddons(page);
  await openApp(page);
  await page
    .getByLabel(/^Elephants Dream/)
    .first()
    .click();
  // Animation is one of Cinemeta's film genres; Short is not.
  await expect(page.getByText('Short', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Browse Animation from Cinemeta' }).click();
  // The catalog's own title: the title's More Animation from Cinemeta row says it too.
  await expect(
    page.getByRole('heading', { name: 'Animation from Cinemeta', exact: true }),
  ).toBeVisible();
  await expect.poll(() => requests.catalogs).toContain('movie/top/genre=Animation');

  await page.locator('[aria-label="Back"]:visible').first().click();
  await page.getByRole('button', { name: 'Emo, search for more with them' }).click();
  // The outgoing title's header button is also labelled Search during the transition.
  const searchField = page.locator('input[aria-label="Search"]:visible');
  await expect(searchField).toHaveValue('Emo');

  // Again from a title opened while Search is open below it: the Search on show takes the name.
  await page.getByRole('tab', { name: 'Home' }).click();
  await page
    .getByLabel(/^Elephants Dream/)
    .first()
    .click();
  await page.getByRole('button', { name: 'Proog, search for more with them' }).click();
  await expect(searchField).toHaveValue('Proog');
  await expect(page.locator('input[aria-label="Search"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Discover filters services and keeps a reminder in My upcoming', async ({ page }) => {
  const errors = watchErrors(page);
  await mockAddons(page);
  const calls: URL[] = [];
  const headers = { 'access-control-allow-origin': '*' };
  await page.route('**/status', (route) =>
    route.fulfill({
      headers,
      json: { tmdb: true, search: true, releases: true, streamingDates: true },
    }),
  );
  await page.route('**/releases?**', (route) => {
    const url = new URL(route.request().url());
    calls.push(url);
    return route.fulfill({
      headers,
      json: {
        items: [
          {
            id: 'tt8888222',
            name: 'Mountain Sky',
            type: 'movie',
            posterShape: 'poster',
            genres: [],
            platforms: ['netflix', 'prime'],
            trailers: [],
            released: '2030-12-14',
          },
        ],
        more: false,
      },
    });
  });
  await openApp(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Discover').click();
  await button('Catalogue').click();
  await expect(button('Movies')).toBeVisible();
  await button('Back').click();
  await button('All services').click();
  await button('Netflix').click();
  await button('Prime Video').click();
  await page.getByRole('button', { name: /^Apply/ }).click();
  await expect(button('Mountain Sky, Netflix +1')).toBeVisible();
  await button('Drama').click();
  await expect
    .poll(() =>
      calls.some(
        (url) =>
          url.searchParams.get('services') === 'netflix,prime' &&
          url.searchParams.get('genre') === 'drama',
      ),
    )
    .toBe(true);
  await button('2 services').click();
  await button('All services').click();
  await expect(button('Mountain Sky, Netflix +1')).toHaveCount(0);
  await button('Streaming').click();
  await button('Netflix').click();
  await expect(button('Original networks')).toBeVisible();
  await button('Original networks').click();
  await expect
    .poll(() =>
      calls.some(
        (url) =>
          url.searchParams.get('mode') === 'network' && url.searchParams.get('type') === 'series',
      ),
    )
    .toBe(true);
  await button('All services').click();
  await expect(button('Original networks')).toHaveCount(0);
  await button('Netflix').click();
  await button('Prime Video').click();
  await expect
    .poll(() => calls.some((url) => url.searchParams.get('services') === 'netflix,prime'))
    .toBe(true);
  await expect(button('Mountain Sky')).toBeVisible();
  await button('New & Upcoming').click();
  await expect(button('Netflix')).toHaveCount(0);
  await button('Services').click();
  await button('Netflix').click();
  await button('Services').click();
  await expect(button('Netflix')).toHaveCount(0);
  await button('Services').click();
  await expect(button('Services')).toContainText('Services · 1');
  await button('Prime Video').click();
  await expect
    .poll(() =>
      calls.some(
        (url) =>
          url.searchParams.get('mode') === 'soon' &&
          url.searchParams.get('services') === 'netflix,prime',
      ),
    )
    .toBe(true);
  await button('Services').click();
  await button('Remind me').click();
  await expect(button('Remove reminder')).toBeVisible();
  await button('My upcoming').click();
  await expect(button('Mountain Sky')).toBeVisible();
  await expect(page.getByText('Mountain Sky', { exact: true })).toHaveCount(1);
  await button('Options for Mountain Sky').click();
  await expect(button('Details')).toBeVisible();
  await button('Remove reminder').click();
  await expect(button('Mountain Sky')).toHaveCount(0);
  expect(errors).toEqual([]);
});
