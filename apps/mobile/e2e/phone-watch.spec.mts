import { expect, test } from '@playwright/test';
import { mockAddons } from '../../webos/e2e/addons.ts';
import { seedStreamAddon } from '../../webos/e2e/play.ts';

test('the phone sends its saved movie position to the TV selected by code', async ({ page }) => {
  const movie = 'tt0807840';
  await mockAddons(page);
  await seedStreamAddon(page, {
    progress: [{ type: 'movie', metaId: movie, videoId: movie, position: 60, duration: 600 }],
  });
  const payloads: unknown[] = [];
  await page.route('https://pair.bannertv.workers.dev/api/sessions/ABC234', async (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    payloads.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true }, headers });
  });
  await page.route(/^http:\/\/localhost:8765\//, (route) => route.continue());
  await page.goto('/');
  await page
    .getByRole('button', { name: /^Elephants Dream, 2006/ })
    .last()
    .click();
  await page.getByRole('button', { name: 'Play on my TV' }).click();
  await page.getByRole('textbox', { name: 'TV code' }).fill('abc 234');
  await page.getByRole('button', { name: 'Send title' }).click();
  await expect(page.getByText('Title sent. Use your TV remote to start watching.')).toBeVisible();
  expect(payloads).toEqual([
    { watch: { type: 'movie', metaId: movie, videoId: movie, startAt: 60 } },
  ]);
});
