import { expect, test } from '@playwright/test';
import { mockAddons } from './addons';
import { mockPlayback, seedStreamAddon } from './play';
import { openMovie, video } from './player';
import { expectFocus, press, pressBack } from './tv';

for (const key of ['ArrowUp', 'ArrowDown']) {
  test(`${key} while starting shows controls on the first picture without seeking`, async ({
    page,
  }) => {
    await mockAddons(page);
    await seedStreamAddon(page);
    await mockPlayback(page, { mediaDelayMs: 2000 });
    await openMovie(page);
    await press(page, 'Enter', 'player-surface');
    await expect(page.getByRole('status', { name: 'Starting' })).toBeVisible();
    await press(page, key, 'player-surface');
    await expect.poll(async () => (await video(page)).playing).toBe(true);
    await expectFocus(page, 'player-play');
    await expect(page.locator('[data-focus-key="player-play"]')).toHaveText('Pause');
    expect((await video(page)).time).toBeLessThan(10);
  });
}

test('player keeps seek, transport and tools visible and in remote order', async ({ page }) => {
  await mockAddons(page);
  await seedStreamAddon(page, {});
  await mockPlayback(page);
  await openMovie(page);
  await press(page, 'Enter', 'player-surface');
  await expect.poll(async () => (await video(page)).playing).toBe(true);
  await press(page, 'Enter', 'player-play');
  const bar = page.locator('[data-focus-key="player-seek"]');
  const play = page.locator('[data-focus-key="player-play"]');
  const tracks = page.locator('[data-focus-key="player-tracks-button"]');
  for (const control of [bar, play, tracks]) await expect(control).toBeInViewport({ ratio: 1 });
  const rects = await page
    .locator('[data-player-chrome] [role="button"]:visible')
    .evaluateAll((els) =>
      els.map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { key: el.getAttribute('data-focus-key'), left, top, right, bottom };
      }),
    );
  expect(rects.length).toBeGreaterThanOrEqual(6);
  for (const rect of rects) {
    expect(rect.left, rect.key ?? '').toBeGreaterThanOrEqual(0);
    expect(rect.right, rect.key ?? '').toBeLessThanOrEqual(1920);
    expect(rect.top, rect.key ?? '').toBeGreaterThanOrEqual(0);
    expect(rect.bottom, rect.key ?? '').toBeLessThanOrEqual(1080);
  }
  const seekBox = await bar.boundingBox();
  const playBox = await play.boundingBox();
  const tracksBox = await tracks.boundingBox();
  expect(playBox!.y + playBox!.height).toBeLessThan(seekBox!.y);
  expect(seekBox!.y + seekBox!.height).toBeLessThan(tracksBox!.y);
  const disc = await play.locator('svg').boundingBox();
  expect(Math.abs(disc!.x + disc!.width / 2 - 960)).toBeLessThan(3);
  expect(Math.abs(disc!.y + disc!.height / 2 - 1080 * 0.49)).toBeLessThan(4);
  await press(page, 'ArrowUp', 'player-more-toggle');
  await press(page, 'ArrowLeft', 'player-back');
  await press(page, 'ArrowRight', 'player-more-toggle');
  await press(page, 'ArrowUp', 'player-more-toggle');
  await press(page, 'ArrowDown', 'player-play');
  await press(page, 'ArrowDown', 'player-seek');
  await press(page, 'ArrowDown', 'player-tracks-button');
  await press(page, 'ArrowUp', 'player-seek');
  await press(page, 'ArrowUp', 'player-play');
  await press(page, 'ArrowDown', 'player-seek');
  await press(page, 'ArrowDown', 'player-tracks-button');
  await page.keyboard.press('Enter');
  await expect(
    page.locator('[data-focus-key^="player-tracks-lang-"]:visible').first(),
  ).toBeVisible();
  const drawer = page.getByRole('dialog', { name: 'Audio & subtitles' });
  const box = await drawer.boundingBox();
  expect(box!.x).toBeGreaterThan(960);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1920);
  const languages = drawer.getByRole('button', { name: 'Subtitles', exact: true });
  const settings = drawer.getByRole('button', { name: 'Settings', exact: true });
  await expect(languages).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(settings).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-focused="true"]')).toBeInViewport();
  // The LG emits a synthetic pointer click for the previous OK for up to 400ms.
  await page.waitForTimeout(450);
  await languages.click();
  await expect(languages).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-focused="true"]')).toBeInViewport();
  await pressBack(page);
  await expect(tracks).toHaveAttribute('data-focused', 'true');
  await expect.poll(async () => (await video(page)).playing).toBe(false);
});

test('More opens the real player tools and quality stays beside the picture', async ({ page }) => {
  await mockAddons(page);
  await seedStreamAddon(page);
  await mockPlayback(page);
  await openMovie(page);
  await press(page, 'Enter', 'player-surface');
  await expect.poll(async () => (await video(page)).playing).toBe(true);
  await press(page, 'Enter', 'player-play');
  await page.waitForTimeout(450);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Player tools' });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expectFocus(page, 'more-player-tracks-button');
  await press(page, 'ArrowDown', 'more-player-quality-button');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Quality' });
  await expect(panel).toBeInViewport({ ratio: 1 });
  expect((await panel.boundingBox())!.x).toBeGreaterThan(960);
  await expectFocus(page, 'player-quality-0');
  await pressBack(page);
  await expectFocus(page, 'player-quality-button');
  expect((await video(page)).playing).toBe(false);
});
