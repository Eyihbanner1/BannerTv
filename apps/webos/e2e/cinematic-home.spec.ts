import { expect, test } from '@playwright/test';
import { FIRST_ROW, mockAddons } from './addons';
import { mockPlayback, seedStreamAddon } from './play';
import { APP_URL, expectFocus, press, pressBack, watchErrors } from './tv';

const DETAILS = 'home-hero-details';
const PLAY = 'home-hero-play';
const LIST = 'home-hero-list';
const ROWS = 'home-hero-rows';
const MOVIE = 'tt0807840';

test('Home shortcuts keep the remote on the selected title and toggle My List', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await mockAddons(page);
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await press(page, 'ArrowRight', FIRST_ROW + '-tile-1');
  await press(page, 'ArrowUp', DETAILS);
  await press(page, 'ArrowRight', LIST);
  const list = page.locator(`[data-focus-key="${LIST}"]`);
  await expect(list).toHaveAccessibleName('Add Big Buck Bunny to My List');
  await press(page, 'Enter', LIST);
  await expect(list).toHaveAccessibleName('Remove Big Buck Bunny from My List');
  await press(page, 'Enter', LIST);
  await expect(list).toHaveAccessibleName('Add Big Buck Bunny to My List');
  await press(page, 'ArrowUp', ROWS);
  await press(page, 'Enter', 'home-rows-bannertv-continue-show');
  await pressBack(page);
  await expectFocus(page, ROWS);
  await press(page, 'ArrowDown', DETAILS);
  await press(page, 'ArrowDown', FIRST_ROW + '-tile-1');
  expect(errors).toEqual([]);
});

test('Play honors the addon movie ID and ignores a delayed answer after leaving Play', async ({
  page,
}) => {
  await mockAddons(page);
  await seedStreamAddon(page, {});
  const mock = await mockPlayback(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/meta/movie/${MOVIE}.json`, async (route) => {
    await held;
    await route.fulfill({
      json: {
        meta: {
          type: 'movie',
          id: MOVIE,
          name: 'Elephants Dream',
          behaviorHints: { defaultVideoId: 'tt0807840-alt' },
        },
      },
    });
  });
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await press(page, 'ArrowUp', DETAILS);
  await press(page, 'ArrowLeft', PLAY);
  expect(mock.streams).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(page.locator(`[data-focus-key="${PLAY}"]`)).toHaveAccessibleName('Starting');
  await press(page, 'ArrowRight', DETAILS);
  const answered = page.waitForResponse(`**/meta/movie/${MOVIE}.json`);
  release();
  await answered;
  await expectFocus(page, DETAILS);
  await press(page, 'ArrowLeft', PLAY);
  expect(mock.streams).toEqual([]);
  await press(page, 'Enter', 'player-surface');
  await expect.poll(() => mock.streams).toContain('movie/tt0807840-alt');
});

test('Play on the banner uses the saved episode instead of guessing a series video', async ({
  page,
}) => {
  const metaId = 'tt8000001';
  const videoId = metaId + ':1:2';
  const type = 'series';
  await mockAddons(page);
  await seedStreamAddon(page, {
    progress: [{ metaId, type, videoId, position: 600, duration: 1500 }],
    played: [{ metaId, type, videoId, name: 'Morevna Project', season: 1, episode: 2 }],
  });
  const mock = await mockPlayback(page);
  await page.goto(APP_URL);
  await expectFocus(page, 'home-continue-tile-0');
  await press(page, 'ArrowUp', DETAILS);
  await press(page, 'ArrowLeft', PLAY);
  expect(mock.streams).toEqual([]);
  await press(page, 'Enter', 'player-surface');
  await expect.poll(() => mock.streams).toContain('series/' + videoId);
});
