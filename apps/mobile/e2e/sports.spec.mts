import { expect, test, type Page } from '@playwright/test';
import { mockAddons } from '../../webos/e2e/addons.ts';
import { MEDIA_HOST, mockPlayback } from '../../webos/e2e/play.ts';
import { mockSports, seedSports, SPORTS_NOW } from '../../webos/e2e/sports.ts';

/*
 * Sport on the phone, against the TV journeys' made-up sports addon (never a real one). The
 * clock is fixed to SPORTS_NOW, 19:30 in London, where Arsenal v Brighton is live.
 */
test.use({ timezoneId: 'Europe/London' });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test('Sports: the Live sport row, the Sports tab, a match page and the match playing', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.clock.install({ time: SPORTS_NOW });
  await mockAddons(page);
  await seedSports(page);
  const requests = await mockSports(page, {
    streams: ['1080p', '720p'].map((resolution) => ({
      name: 'Test Sports\n' + resolution,
      description: 'Match feed ' + resolution,
      url: `${MEDIA_HOST}/match-${resolution}.webm`,
      behaviorHints: { filename: `match-${resolution}.webm` },
    })),
  });
  const playback = await mockPlayback(page);
  await page.route(/^http:\/\/localhost:8765\//, (route) => route.continue());
  await page.goto('/');

  // Home: the Live sport row stands in for the sports addon's catalogs.
  await expect(page.getByText('Live sport', { exact: true })).toBeVisible();
  await expect(page.getByText('Test Sports', { exact: false })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Sports' }).click();
  // Today's rows: the live match, one starting soon and one that has ended.
  // Home can still have a mounted copy of this match behind the active tab.
  const starting = page.getByRole('button', { name: /^Celtic v Rangers,/ });
  await expect(starting.getByText('Starting 19:40')).toBeVisible();
  await expect(page.getByText('Ended', { exact: true })).toBeVisible();
  await page
    .getByLabel(/^Arsenal v Brighton/)
    // Home's Live sport row has it too, under the Sports tab.
    .last()
    .click();

  // The match page, from the addon that listed it.
  await expect(page.getByText('Listed by Test Sports')).toBeVisible();
  await page.getByRole('button', { name: /^Watch/ }).click();
  const pause = page.getByLabel('Pause', { exact: true }).first();
  await expect(pause).toBeVisible();
  // The browser waits for a tap before it plays; the phone does not.
  await pause.click();
  // The test addon advertises alternative feeds. They are not native tracks
  // of this broadcast, so opening Quality must never load one of them.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: 'Quality, Auto' }).click();
  await expect(page.getByText(/No other quality on this feed/)).toBeVisible();
  await expect(page.getByText(/Choose a different feed/)).toBeVisible();
  await page.getByRole('button', { name: /^Auto(,|$)/ }).click();
  expect(
    await page
      .locator('video')
      .first()
      .evaluate((el) => el.paused),
  ).toBe(true);
  expect(new Set(playback.media)).toEqual(new Set(['/match-1080p.webm']));
  await page.getByLabel('Play', { exact: true }).first().click();
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0))
    .toBeGreaterThan(0);
  expect(playback.media).toContain('/match-1080p.webm');
  expect(requests.streams).toContain('sports sport/tsport:arsenal-brighton');

  await page.getByLabel('Leave the player').first().click();
  await expect(page.getByText('Listed by Test Sports')).toBeVisible();
  expect(errors).toEqual([]);
});

test("Sports: a match whose addon sends only a message says the addon's words, and plays nothing", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.clock.install({ time: SPORTS_NOW });
  await mockAddons(page);
  await seedSports(page);
  // As Sports Streams answered for WWE Raw hours after the show: one "stream" that is a message.
  await mockSports(page, {
    streams: [
      {
        name: 'Test Sports',
        description: 'Streams temporarily unavailable - try again shortly',
        url: 'https://media.example.com/unavailable',
      },
    ],
  });
  const playback = await mockPlayback(page);
  await page.route(/^http:\/\/localhost:8765\//, (route) => route.continue());
  await page.goto('/');

  // Home's Live sport row first, then the whole Sports tab, whose card for the match is the last.
  await expect(page.getByText('Live sport', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Sports' }).click();
  const starting = page.getByRole('button', { name: /^Celtic v Rangers,/ });
  await expect(starting.getByText('Starting 19:40')).toBeVisible();
  await expect(page.getByText('Ended', { exact: true })).toBeVisible();
  await page
    .getByLabel(/^Arsenal v Brighton/)
    .last()
    .click();
  await expect(page.getByText('Listed by Test Sports')).toBeVisible();
  await page.getByRole('button', { name: /^Watch/ }).click();

  await expect(page.getByText('No stream could play')).toBeVisible();
  await expect(
    page.getByText('Test Sports says: “Streams temporarily unavailable - try again shortly”'),
  ).toBeVisible();
  await expect(
    page.getByText(
      "That's a message from the addon, not a video. Try again later, or check the addon's settings in Settings, Addons.",
    ),
  ).toBeVisible();
  // Never "This phone can't play this stream's format": the message was not opened as a video.
  await expect(page.getByText("This phone can't play this stream's format.")).toHaveCount(0);
  expect(playback.media).not.toContain('/unavailable');
  expect(errors).toEqual([]);
});

test('Sports: following a team puts its matches first, on Sports and in the Live sport row', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.clock.install({ time: SPORTS_NOW });
  await mockAddons(page);
  await seedSports(page);
  await mockSports(page);
  await page.route(/^http:\/\/localhost:8765\//, (route) => route.continue());
  await page.goto('/');

  // Home's Live sport row goes by competition until something is followed.
  const liveCards = page.getByRole('button', { name: /^(Arsenal v Brighton|Celtic v Rangers),/ });
  await expect(liveCards.first()).toHaveAccessibleName(/^Arsenal v Brighton,/);

  await page
    .getByLabel(/^Celtic v Rangers/)
    .first()
    .click();
  await expect(page.getByText('Listed by Test Sports')).toBeVisible();
  // Its row is BannerTV's guess from the teams, not a competition to follow.
  await expect(page.getByRole('button', { name: /^Follow/ })).toHaveText([
    'Follow Celtic',
    'Follow Rangers',
  ]);
  // The web build has no notifications to schedule, so it offers no Remind me.
  await expect(page.getByRole('button', { name: 'Remind me' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Follow Celtic' }).click();
  await expect(page.getByRole('button', { name: 'Following Celtic' })).toBeVisible();

  // Back on Home, the Live sport row starts with it.
  await page.getByRole('button', { name: 'Back' }).first().click();
  await expect(liveCards.first()).toHaveAccessibleName(/^Celtic v Rangers,/);

  // On Sports, Following comes first, and the row Celtic v Rangers was in has gone.
  await page.getByRole('tab', { name: 'Sports' }).click();
  const rows = page.getByRole('heading', { name: /^(Following|EFL Cup|Other football)/ });
  await expect(rows.first()).toHaveText('Following');
  await expect(page.getByRole('heading', { name: 'Other football' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
