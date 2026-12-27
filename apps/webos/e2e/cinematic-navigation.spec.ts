import { expect, test } from '@playwright/test';
import { FIRST_ROW, mockAddons } from './addons';
import { seedProfiles, main, GUEST_ID } from './profiles';
import { APP_URL, expectFocus, openSection, press, pressBack } from './tv';
test('Profile options reflect the active profile restrictions and focus actual fields', async ({
  page,
}) => {
  await mockAddons(page);
  await seedProfiles(page, {
    profiles: [main(), { id: GUEST_ID, name: 'Guest', colour: 2 }],
    lastId: 'main',
    askAtLaunch: false,
  });
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await openSection(page, 'settings');
  await press(page, 'Enter', 'profiles-main');
  await press(page, 'ArrowDown', 'profiles-' + GUEST_ID);
  await press(page, 'Enter', 'profile-name');
  await press(page, 'ArrowUp', 'profile-options');
  await press(page, 'Enter', 'profile-options-menu-0');
  await press(page, 'ArrowDown', 'profile-options-menu-1');
  await press(page, 'ArrowDown', 'profile-options-menu-2');
  await expect(page.getByRole('dialog', { name: 'Profile options' })).toContainText('Kids profile');
  await press(page, 'Enter', 'profile-kids');
  await pressBack(page);
  await expectFocus(page, 'profiles-' + GUEST_ID);
});
test('Library filters keep focus in their own list and restore it to Filters', async ({ page }) => {
  await mockAddons(page);
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await openSection(page, 'library');
  await expectFocus(page, 'library-show');
  await page.waitForTimeout(450);
  await page.locator('[data-focus-key="library-controls"]').click();
  await expectFocus(page, 'library-control-menu-2');
  await press(page, 'ArrowDown', 'library-control-menu-3');
  await press(page, 'ArrowUp', 'library-control-menu-2');
  await press(page, 'ArrowDown', 'library-control-menu-3');
  await press(page, 'Enter', 'library-controls');
  await expect(page.locator('[data-focus-key="library-sort"]')).toContainText('A');
  await press(page, 'Enter', 'library-control-menu-3');
  await pressBack(page);
  await expectFocus(page, 'library-controls');
});

test('Tonight opens household preferences without enabling any sharing', async ({ page }) => {
  await mockAddons(page);
  await page.goto(APP_URL);
  await expectFocus(page, FIRST_ROW + '-tile-0');
  await page.locator('[data-focus-key="home-tonight"]').click();
  await expectFocus(page, 'picks-mode');
  await press(page, 'Enter', 'picks-filters-0');
  for (let n = 1; n <= 6; n++) await press(page, 'ArrowDown', 'picks-filters-' + n);
  await press(page, 'Enter', 'settings-sharing-0');
  await press(page, 'ArrowDown', 'settings-sharing-1');
  await press(page, 'ArrowUp', 'settings-sharing-0');
  await pressBack(page);
  await expectFocus(page, 'picks-mode');
  await pressBack(page);
  await expectFocus(page, 'home-tonight');
});
