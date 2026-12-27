import { expect, test, type Page } from '@playwright/test';
import { FIRST_ROW, mockAddons } from './addons';
import { seedProfiles, main, KIDS_ID, GUEST_ID } from './profiles';
import { APP_URL, expectFocus, openSection, press, pressBack } from './tv';

const key = (page: Page, k: string) => page.locator('[data-focus-key="' + k + '"]');
const source = 'https://api.bannertv.workers.dev';
async function prepare(page: Page) {
  const calls: URL[] = [];
  await mockAddons(page);
  await page.route(source + '/status', (r) =>
    r.fulfill({
      json: { tmdb: true, search: true, releases: true, streamingDates: true },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.route(source + '/releases?**', async (r) => {
    const path = new URL(r.request().url());
    calls.push(path);
    const p = path.searchParams;
    const mode = p.get('mode');
    // The same title straddles the provider's first and second pages.
    const values = p.get('page') === '2' ? [8, 10, 9] : [1, 0, 2, 3, 4, 5, 8, 6, 7];
    const items = values.map((i) => ({
      type: p.get('type'),
      id: 'tt99990' + i,
      name: 'North Shore ' + i,
      description: 'A small town detective uncovers a long forgotten secret during a storm.',
      posterShape: 'poster',
      rating: 8.2,
      genres: ['Crime', 'Drama'],
      platforms: ['netflix', 'prime'],
      trailers: [],
      released: mode === 'soon' ? '2030-05-' + (16 + i) : '2025-04-12',
      season: mode === 'returning' ? 2 : undefined,
      episode: mode === 'returning' ? 1 : undefined,
      eventPlatform: mode === 'leaving' ? 'max' : undefined,
    }));
    await r.fulfill({
      json: { items, more: p.get('page') === '1' },
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  return calls;
}

// LG sends a synthetic click within 400 ms of a remote OK. Start pointer
// actions outside that suppression interval.
async function pointer(page: Page, id: string) {
  await page.waitForTimeout(450);
  await key(page, id).click();
}
async function start(page: Page) {
  const calls = await prepare(page);
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await expect(key(page, 'rail-upcoming')).toHaveCount(1);
  return calls;
}
test('New & Upcoming works with the remote, remembers a dated title, and pages', async ({
  page,
}) => {
  const calls = await start(page);
  await openSection(page, 'upcoming');
  await expectFocus(page, 'release-mode-soon');
  await expect(key(page, 'release-card-0')).toBeVisible();
  expect(calls[0]?.searchParams.get('mode')).toBe('soon');
  expect(calls[0]?.searchParams.get('sort')).toBe('popular');
  await expect(key(page, 'release-card-0')).toContainText('North Shore 0');
  await press(page, 'ArrowDown', 'release-all');
  await press(page, 'ArrowRight', 'release-service-netflix');
  await press(page, 'Enter', 'release-service-netflix');
  await press(page, 'ArrowRight', 'release-service-prime');
  await press(page, 'Enter', 'release-service-prime');
  await expect.poll(() => calls.at(-1)?.searchParams.get('services')).toBe('netflix,prime');
  await expect(key(page, 'release-card-0')).toBeVisible();
  await pointer(page, 'release-card-0');
  await press(page, 'ArrowDown', 'release-menu-1');
  await press(page, 'Enter', 'release-card-0');
  await expect(key(page, 'release-card-0')).toContainText('Reminder');
  await pointer(page, 'release-next');
  await expect(key(page, 'release-card-0')).toContainText('North Shore 6');
  await expect(key(page, 'release-card-2')).toContainText('North Shore 8');
  await pointer(page, 'release-next');
  await expect(key(page, 'release-card-0')).toContainText('North Shore 9');
  await expect(key(page, 'release-card-1')).toContainText('North Shore 10');
  await expect(key(page, 'release-card-2')).toHaveCount(0);
  await pointer(page, 'release-previous');
  await expect(key(page, 'release-card-0')).toContainText('North Shore 6');
  await pointer(page, 'release-sort');
  await pointer(page, 'release-menu-1');
  await expect.poll(() => calls.at(-1)?.searchParams.get('sort')).toBe('soonest');
  await page.reload();
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await openSection(page, 'upcoming');
  await pointer(page, 'release-mode-mine');
  await expect(key(page, 'release-card-0')).toContainText('North Shore 0');
});
test('Discover provides service pages, filters, and scheduled departures', async ({ page }) => {
  const calls = await start(page);
  await openSection(page, 'discover');
  await pointer(page, 'discover-services');
  await expectFocus(page, 'release-mode-trending');
  await pointer(page, 'release-service-max');
  await expect(page.locator('h1:visible')).toContainText('HBO Max');
  await pointer(page, 'release-type');
  await press(page, 'ArrowDown', 'release-menu-1');
  await press(page, 'Enter', 'release-type');
  await expect.poll(() => calls.at(-1)?.searchParams.get('type')).toBe('series');
  await pointer(page, 'release-genre');
  await pointer(page, 'release-menu-4');
  await expect.poll(() => calls.at(-1)?.searchParams.get('genre')).toBe('crime');
  await pointer(page, 'release-mode-leaving');
  await expect(key(page, 'release-card-0')).toContainText('Leaves HBO Max');
  await pressBack(page);
  await expect(key(page, 'discover-services')).toBeVisible();
});

test('a kids profile cannot navigate to the release catalogue or send requests', async ({
  page,
}) => {
  const calls = await prepare(page);
  await seedProfiles(page, {
    profiles: [main(), { id: KIDS_ID, name: 'River', colour: 2, kids: 'PG' }],
    lastId: KIDS_ID,
    askAtLaunch: false,
  });
  await page.goto(APP_URL);
  await expectFocus(page, 'home-0-movie-top-genre-family-tile-0');
  await expect(key(page, 'rail-upcoming')).toHaveCount(0);
  await openSection(page, 'discover');
  await expect(key(page, 'discover-services')).toHaveCount(0);
  expect(calls).toHaveLength(0);
});
test('release reminders never cross profiles', async ({ page }) => {
  await seedProfiles(page, {
    profiles: [main(), { id: GUEST_ID, name: 'Guest', colour: 2 }],
    lastId: 'main',
    askAtLaunch: false,
  });
  await start(page);
  await openSection(page, 'upcoming');
  await pointer(page, 'release-card-0');
  await pointer(page, 'release-menu-1');
  await expect(key(page, 'release-card-0')).toContainText('Reminder');
  await page.evaluate((id) => {
    const name = 'bannertv.profiles';
    const profiles = JSON.parse(localStorage.getItem(name)!);
    localStorage.setItem(name, JSON.stringify({ ...profiles, lastId: id }));
  }, GUEST_ID);
  await page.reload();
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await openSection(page, 'upcoming');
  await pointer(page, 'release-mode-mine');
  await expect(page.getByText('Add reminders or follow a series in My List.')).toBeVisible();
  await expect(key(page, 'release-card-0')).toHaveCount(0);
});

test('grouped streaming filters and order accept the remote and return to the trigger', async ({
  page,
}) => {
  await start(page);
  await openSection(page, 'discover');
  await pointer(page, 'discover-services');
  await expectFocus(page, 'release-mode-trending');
  await pointer(page, 'release-providers');
  await expectFocus(page, 'release-menu-0');
  await press(page, 'ArrowDown', 'release-menu-1');
  await press(page, 'ArrowUp', 'release-menu-0');
  await press(page, 'Enter', 'release-providers');
  await expect(page.locator('h1:visible')).toContainText('Netflix');
  await pointer(page, 'release-filters');
  await expectFocus(page, 'release-menu-0');
  await press(page, 'ArrowDown', 'release-menu-1');
  await press(page, 'ArrowUp', 'release-menu-0');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Type' })).toBeVisible();
  await press(page, 'ArrowDown', 'release-menu-1');
  await press(page, 'Enter', 'release-type');
  await expect(key(page, 'release-type')).toContainText('Series');
});
