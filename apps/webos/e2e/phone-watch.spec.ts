import { expect, test } from '@playwright/test';
import { PAIR_SERVICE } from '../src/data/pairing';
import { FIRST_ROW, mockAddons } from './addons';
import { mockHomebrewRepo, openAsLgTv, repoWith } from './homebrew';
import { mockPlayback, seedStreamAddon } from './play';
import { MOVIE, video } from './player';
import { mockServices } from './services';
import { keyRelay } from './subdl';
import { fakeSync, mockSync } from './sync';
import { APP_URL, expectFocus, openSection, press } from './tv';

test('the TV reviews a one-time phone handoff and resumes only after local confirmation', async ({
  page,
}) => {
  await mockAddons(page);
  await seedStreamAddon(page);
  await mockPlayback(page);
  const relay = keyRelay();
  await relay.serveTv(page);
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await openSection(page, 'settings');
  await press(page, 'ArrowDown', 'settings-stream-choice');
  await press(page, 'ArrowDown', 'settings-subtitle-style');
  await press(page, 'ArrowDown', 'settings-addons');
  await press(page, 'ArrowDown', 'settings-stream-helper');
  await press(page, 'ArrowRight', 'settings-phone-watch');
  await expect(page.getByRole('button', { name: 'Play from phone' })).toBeInViewport({
    ratio: 0.999,
  });
  await press(page, 'Enter', 'phone-watch-back');
  await expect(page.getByRole('heading', { name: /^[A-Z2-9]{3} [A-Z2-9]{3}$/ })).toBeVisible();
  const phone = await page.context().newPage();
  await relay.servePhone(phone);
  await phone.goto(PAIR_SERVICE);
  const status = await phone.evaluate(
    async ({ code, id }) => {
      const r = await fetch('/api/sessions/' + code, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ watch: { type: 'movie', metaId: id, videoId: id, startAt: 25 } }),
      });
      return r.status;
    },
    { code: relay.codes[0]!, id: MOVIE },
  );
  expect(status).toBe(200);
  const resume = page.getByRole('button', { name: 'Resume from 0:25' });
  await expect(resume).toBeVisible({ timeout: 10000 });
  await expect(page.getByText('Elephants Dream', { exact: true }).last()).toBeVisible();
  await expect(page.locator('[data-focus-key="player-surface"]')).toHaveCount(0);
  await press(page, 'ArrowUp', 'phone-watch-new');
  await press(page, 'ArrowUp', 'phone-watch-play');
  await page.keyboard.press('Enter');
  await expectFocus(page, 'player-surface');
  await expect.poll(async () => (await video(page)).time).toBeGreaterThanOrEqual(25);
  expect(relay.opened).toEqual(['watch']);
});

test('the receiver remains reachable with every LG settings service enabled', async ({ page }) => {
  await mockAddons(page);
  await mockServices(page, { trakt: true, tmdb: true });
  await mockSync(page, fakeSync());
  await mockHomebrewRepo(page, { json: repoWith('0.2.0') });
  await openAsLgTv(page);
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await openSection(page, 'settings');
  await press(page, 'ArrowRight', 'settings-home-rows');
  for (const key of ['languages', 'account', 'metadata', 'phone-watch']) {
    await press(page, 'ArrowDown', 'settings-' + key);
  }
  const receive = page.getByRole('button', { name: 'Play from phone' });
  await expect
    .poll(() => receive.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(1080 - 54);
  await press(page, 'ArrowDown', 'settings-diagnostics');
  await press(page, 'ArrowDown', 'settings-lab');
  await press(page, 'ArrowDown', 'settings-subdl');
  await press(page, 'ArrowDown', 'settings-trakt');
  await press(page, 'ArrowDown', 'settings-tmdb');
  await press(page, 'ArrowDown', 'settings-homebrew');
  await press(page, 'ArrowUp', 'settings-tmdb');
  await press(page, 'ArrowUp', 'settings-trakt');
  await press(page, 'ArrowUp', 'settings-subdl');
  await press(page, 'ArrowUp', 'settings-lab');
  await press(page, 'ArrowUp', 'settings-diagnostics');
  await press(page, 'ArrowUp', 'settings-phone-watch');
  await press(page, 'ArrowUp', 'settings-metadata');
});
