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
  expect(seekBox!.y + seekBox!.height).toBeLessThan(playBox!.y);
  expect(playBox!.y + playBox!.height).toBeLessThan(tracksBox!.y);
  await press(page, 'ArrowUp', 'player-seek');
  await press(page, 'ArrowDown', 'player-play');
  await press(page, 'ArrowDown', 'player-tracks-button');
  await page.keyboard.press('Enter');
  await expect(
    page.locator('[data-focus-key^="player-tracks-lang-"]:visible').first(),
  ).toBeVisible();
  await pressBack(page);
  await expect(tracks).toHaveAttribute('data-focused', 'true');
  await expect.poll(async () => (await video(page)).playing).toBe(false);
});
