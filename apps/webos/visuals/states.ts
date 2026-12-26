import { expect, type Browser, type Page } from '@playwright/test';
import { fakeSync, mockSync, shownCode, typeInto } from '../e2e/sync';
import { mockServices } from '../e2e/services';
import { main, seedProfiles, KIDS_ID, GUEST_ID } from '../e2e/profiles';
import { APP_URL, pressBack } from '../e2e/tv';
import { keyRelay } from '../e2e/subdl';
import type { prepare, shot } from './cinematic.spec';

const opening = Date.UTC(2026, 5, 25, 12);
const dated = (days: number) => new Date(opening + days * 86400000).toISOString().slice(0, 10);
const series = [
  { name: 'Severance', id: 'tt8800007', art: 'sev' },
  { name: 'The Bear', id: 'tt8800009', art: 'bear' },
].map(({ art, ...x }) => ({
  ...x,
  type: 'series',
  poster: 'https://sample.invalid/' + art,
  background: 'https://sample.invalid/office',
  addedAt: 1,
}));
export function stateData(variant: string) {
  if (variant === 'calendar') return { library: { items: series, synced: [], outbox: [] } };
  if (variant === 'mine')
    return {
      'release-reminders-v1': {
        country: 'GB',
        notified: [],
        reminders: [
          ['F1 The Movie', 'f1'],
          ['The Wild Robot', 'wild'],
          ['Severance', 'sev'],
        ].map(([name, art], i) => ({
          name,
          id: ['tt8800006', 'tt8800001', 'tt8800007'][i],
          type: i === 2 ? 'series' : 'movie',
          genres: [],
          trailers: [],
          poster: 'https://sample.invalid/' + art,
          background: 'https://sample.invalid/' + art,
          platforms: [],
          released: dated(2 + 7 * i),
        })),
      },
    };
  return {};
}

type Device = 'tv' | 'mob';
export async function stateChecks(
  browser: Browser,
  tools: {
    prepare: typeof prepare;
    shot: typeof shot;
    url: string;
    click: (p: Page, k: string) => Promise<void>;
    tap: (p: Page, name: string | RegExp) => Promise<void>;
  },
  scope: string,
) {
  const { prepare, shot, url, click, tap } = tools;
  const wait = (p: Page, ms = 500) => p.waitForTimeout(ms);
  const profiles = [
    main(),
    { id: GUEST_ID, name: 'Jamie', colour: 2 },
    { id: KIDS_ID, name: 'Kids', colour: 3, kids: 'PG' as const },
  ];
  const gaps: string[] = [];
  const requested = new Set(scope === 'all' ? [] : scope.split(','));
  const run = async (d: Device, k: string) => {
    const tv = d === 'tv',
      key = d + '-' + k;
    if (scope !== 'all' && !requested.delete(key)) return;
    const pages: Page[] = [];
    const open = async () => {
      const p = await browser.newPage({ timezoneId: 'Europe/London' });
      pages.push(p);
      return p;
    };
    const p = await open();
    const capture = async (name = k, page = p) => {
      const visible: Record<string, RegExp[]> = {
        mine: [/F1 The Movie/, /The Wild Robot/, /Severance/],
        calendar: [/This week/, /Severance/, /The Bear/, /S2.*E4/, /S3.*E6/],
        manage: [/Jamie/, /Kids, up to PG/],
        profileOptions: [/Kids, up to PG/],
        kids: [/The Wild Robot/, /Play/, /Settings/],
        rating: [/Clear rating/],
        mark: [/Mark as unwatched/],
        sources: [/5 streams/, /480p/, /1080p/],
        languages: [/Show subtitles/],
        helper: tv ? [/Check again/] : [/Pair with your TV/i],
        account: tv ? [/written it down/] : [/Copy the code/],
        join: [/Bring this screen.s profiles/i],
        'trakt-code': [/Get a new code/],
        'trakt-sync': [/Sync now/],
        plays: [/Player engine/, /Startup/],
      };
      for (const required of visible[name] ?? [])
        await expect(page.locator('body')).toContainText(required, { useInnerText: true });
      await shot(page, d, 'state-' + name);
      console.log('CAPTURE', d, name);
    };
    const settings = async (part: string, page = p) => {
      if (tv) {
        await click(page, 'rail-settings');
        await click(page, 'settings-' + part);
      } else {
        await page.getByRole('tab', { name: 'Settings' }).click();
        await wait(page);
        await page.getByRole('button').filter({ hasText: part }).first().click();
        await wait(page);
      }
    };
    const start = async (page = p, path = '') => {
      await page.goto(tv ? APP_URL : url + path);
      await wait(page, 1050);
    };
    try {
      const relay = await prepare(p, d, false, false, false, false, k);
      if (k === 'calendar' || k === 'mine') await p.clock.install({ time: new Date(opening) });
      const pair = keyRelay();
      const store = fakeSync();
      if (k === 'handoff') await pair.serveTv(p);
      if (k === 'account') await mockSync(p, store);
      if (k === 'manage' || k === 'kids')
        await seedProfiles(p, {
          profiles,
          lastId: k === 'kids' ? KIDS_ID : 'main',
          askAtLaunch: false,
        });
      const { trakt } =
        k === 'trakt' ? await mockServices(p, { trakt: true }) : { trakt: undefined };
      if (k === 'helper' && tv)
        await p.route('http://192.168.1.42:47020/**', (r) =>
          r.fulfill({
            json:
              new URL(r.request().url()).pathname === '/pair'
                ? { key: 'test-helper-key-0001' }
                : { helper: 'bannertv' },
          }),
        );
      if (k === 'calendar')
        for (const [i, item] of series.entries())
          await p.route('**/meta/series/' + item.id + '.json', (r) =>
            r.fulfill({
              json: {
                meta: {
                  ...item,
                  videos: [
                    {
                      id: item.id + (i ? ':3:6' : ':2:4'),
                      title: i ? 'Episode 6' : 'Episode 4',
                      season: i ? 3 : 2,
                      episode: i ? 6 : 4,
                      released: dated(1 + i * 2) + 'T17:00:00Z',
                    },
                  ],
                },
              },
            }),
          );
      if (k === 'kids') {
        await p.route('**/catalog/movie/top/**', (r) =>
          r.fulfill({
            json: {
              metas: [
                {
                  id: 'tt8800001',
                  name: 'The Wild Robot',
                  type: 'movie',
                  genres: ['Animation', 'Family'],
                  poster: 'https://sample.invalid/wild',
                  background: 'https://sample.invalid/wild',
                  releaseInfo: '2024',
                  description:
                    'A robot stranded on an island discovers a new family in the animals she learns to protect.',
                },
              ],
            },
          }),
        );
        await p.route('**/meta/movie/tt8800001.json', (r) =>
          r.fulfill({
            json: {
              meta: {
                id: 'tt8800001',
                name: 'The Wild Robot',
                type: 'movie',
                genres: ['Animation', 'Family'],
                certification: 'PG',
                country: 'US',
                releaseInfo: '2024',
              },
            },
          }),
        );
      }
      await start(
        p,
        k === 'manage'
          ? '/manage-profiles'
          : ['trakt', 'account', 'calendar'].includes(k)
            ? '/' + (k === 'calendar' ? 'library' : k)
            : '',
      );
      switch (k) {
        case 'updates': {
          // Use the exported store in the local Expo bundle. No check or download is
          // issued and the release-only native updater remains disabled on web.
          const mod = await p.evaluate(async () => {
            for (const script of Array.from(document.scripts)) {
              if (!script.src || !script.src.startsWith(location.origin)) continue;
              const src = await (await fetch(script.src)).text();
              const line = src
                .split('\n')
                .find((l) => l.includes('"appUpdates"') && l.includes('checkForUpdates='));
              const id = line?.match(/\},(\d+),\[[0-9,]+\]\);?$/)?.[1];
              if (id) return Number(id);
            }
            return null;
          });
          if (!mod) throw Error('Mobile updates store not found');
          const phase = async (value: 'idle' | 'downloading') =>
            p.evaluate(
              ({ mod, value }) => {
                const store = (
                  window as unknown as {
                    __r: (id: number) => {
                      appUpdates: { get: () => object; set: (state: object) => void };
                    };
                  }
                ).__r(mod).appUpdates;
                store.set({ ...store.get(), on: true, phase: value });
              },
              { mod, value },
            );
          await phase('idle');
          await settings('About & updates');
          await expect(p.getByText('Check for updates', { exact: true })).toBeVisible();
          await capture('updates-idle');
          await phase('downloading');
          await expect(p.getByText('Downloading…', { exact: true })).toBeVisible();
          await capture();
          break;
        }
        case 'mine':
          if (tv) {
            await click(p, 'rail-upcoming');
            await click(p, 'release-mode-mine');
          } else {
            await tap(p, 'Discover');
            await tap(p, 'New & Upcoming');
            await tap(p, 'My upcoming');
          }
          await capture();
          break;
        case 'calendar':
          if (tv) {
            await click(p, 'rail-library');
            await click(p, 'library-tab-calendar');
          } else await tap(p, 'Calendar');
          await capture();
          break;
        case 'manage':
          if (tv) await settings('profiles');
          await capture();
          if (tv) {
            await click(p, 'profiles-' + KIDS_ID);
            await capture('profileOptions');
          }
          break;
        case 'kids': {
          await capture();
          await expect(p.locator('[data-focus-key="home-hero-rows"]')).toHaveCount(0);
          await click(p, 'kids-settings');
          await expect(p.locator('[data-focus-key="settings-profiles"]')).toHaveCount(0);
          await click(p, 'rail-home');
          await wait(p);
          await click(p, 'kids-request-play');

          await p.waitForFunction(
            () =>
              Array.from(document.querySelectorAll('video')).some(
                (v) => !v.paused && v.currentTime > 0.2,
              ),
            undefined,
            { timeout: 12000 },
          );
          await pressBack(p);
          await wait(p);
          await expect(p.locator('[data-focus-key=kids-request-play]')).toBeVisible();
          await expect(p.locator('video:visible')).toHaveCount(0);
          // A plausible Family tile with restricted full metadata must never open a source.
          const denied = await open();
          await prepare(denied, 'tv');
          await seedProfiles(denied, { profiles, lastId: KIDS_ID, askAtLaunch: false });
          const tile = { type: 'movie', id: 'tt8800001', name: 'Restricted', genres: ['Family'] };
          await denied.route('**/catalog/movie/top/**', (r) =>
            r.fulfill({ json: { metas: [tile] } }),
          );
          await denied.route('**/meta/movie/tt8800001.json', (r) =>
            r.fulfill({ json: { meta: { ...tile, genres: ['Horror', 'Family'] } } }),
          );
          let streams = 0;
          denied.on('request', (r) => {
            if (r.url().includes('/stream/')) streams++;
          });
          await start(denied);
          await click(denied, 'kids-request-play');
          await expect(denied.getByText(/isn.t available in a kids profile/i)).toBeVisible();
          await wait(denied);
          expect(streams).toBe(0);
          await expect(denied.locator('[data-focus-key=details-watch],video')).toHaveCount(0);
          console.log(
            'Kids allowed playback started, Back restored Home, restricted title blocked before streams',
          );
          break;
        }
        case 'languages':
          await settings(tv ? 'languages' : 'Languages & picture');
          if (tv) {
            await click(p, 'languages-subtitles');
            await click(p, 'languages-subtitles-menu-1');
          } else {
            await p.getByText('Subtitles', { exact: true }).last().click();
            await p.getByText('English', { exact: true }).last().click();
          }
          await capture();
          break;
        case 'helper':
          if (tv) {
            await settings('stream-helper');
            await expect.poll(() => relay.codes.length).toBeGreaterThan(0);
            relay.send('http://192.168.1.42:47020/pair?code=123456');
            await p.waitForSelector('[data-focus-key=helper-pair][data-focused=true]');
            await p.keyboard.press('Enter');
            await p.waitForSelector('[data-focus-key="helper-check"]');
          } else {
            await p.evaluate(() => {
              const bridge = (window as unknown as { BannerAndroid: object }).BannerAndroid;
              Object.assign(bridge, {
                helperState: () =>
                  JSON.stringify({
                    on: true,
                    address: '192.168.1.42',
                    code: '012345',
                    port: 47020,
                    paired: 0,
                  }),
              });
            });
            await settings('Stream helper');
          }
          await capture();
          break;
        case 'handoff':
          await settings('phone-watch');
          await expect.poll(() => pair.codes.length).toBeGreaterThan(0);
          await capture();
          break;
        case 'trakt':
          if (tv) {
            await settings('trakt');
            await click(p, 'trakt-sign-in');
          } else await tap(p, 'Sign in to Trakt');
          await expect(p.getByText('Get a new code', { exact: true }).first()).toBeVisible();
          await capture('trakt-code');
          trakt!.approve();
          await expect(p.getByText('Sync now', { exact: true }).first()).toBeVisible();
          await capture('trakt-sync');
          break;
        case 'account': {
          const label = 'Last four characters of the code';
          let code: string;
          if (tv) {
            await settings('account');
            await click(p, 'account-create');
            code = await shownCode(p);
            await capture();
            await click(p, 'account-code-saved');
            await typeInto(p, label, code.slice(-4));
            await p.keyboard.press('Enter');
            await p.waitForSelector('[data-focus-key="account-sync"]');
          } else {
            await tap(p, 'Create an account');
            code = (await p.getByTestId('account-code').innerText()).replace(/\s+/g, '');
            await capture();
            await tap(p, "I've written it down");
            await p.getByLabel(label).fill(code.slice(-4));
            await tap(p, 'Check');
            await expect(p.getByRole('button', { name: 'Sync now' })).toBeVisible();
          }
          const second = await open();
          await prepare(second, d);
          await mockSync(second, store);
          await seedProfiles(second, { profiles, lastId: 'main', askAtLaunch: false });
          await start(second, '/account');
          if (tv) {
            await settings('account', second);
            await click(second, 'account-join');
            await typeInto(second, 'Account code', code);
            await second.keyboard.press('Enter');
          } else {
            await tap(second, 'Join with an account code');
            await second.getByLabel('Account code').fill(code);
            await tap(second, 'Continue');
          }
          await expect(second.getByText(/already has its own profiles/i).first()).toBeVisible();
          await capture('join', second);
          break;
        }
        case 'mark': {
          await p.keyboard.press('ArrowDown');
          await wait(p);
          await p.keyboard.press('Enter');
          await p.waitForSelector('[data-focus-key="details-episodes-0"]');
          const hold = async () => {
            await p.keyboard.down('Enter');
            await wait(p, 850);
            await p.keyboard.up('Enter');
            await expect(p.getByRole('dialog').last()).toBeVisible();
          };
          await hold();
          await p.keyboard.press('Enter');
          await wait(p, 850);
          await hold();
          await capture();
          break;
        }
        case 'sources':
          await p.keyboard.press('Enter');
          await p.waitForSelector('[data-focus-key=details-watch]');
          await wait(p);
          await click(p, 'details-rate');
          await p.waitForSelector('[data-focus-key=details-rating-0]');
          await p.keyboard.press('Enter');
          await wait(p);
          await click(p, 'details-rate');
          await capture('rating');
          await pressBack(p);
          await wait(p);
          await click(p, 'details-streams');
          await capture();
          break;
        case 'plays':
          await p.keyboard.press('Enter');
          await p.waitForSelector('[data-focus-key="details-watch"]');
          await p.keyboard.press('Enter');
          await p.waitForFunction(() =>
            Array.from(document.querySelectorAll('video')).some((v) => v.currentTime > 2),
          );
          await pressBack(p);
          await wait(p);
          await pressBack(p);
          await wait(p);
          await settings('diagnostics');
          await click(p, 'diagnostics-page');
          await expect(p.getByTestId('play-engine')).toContainText(/native/i);
          await expect(p.getByTestId('play-start')).toContainText(/\d+\.\d+ s/);
          await capture();
          break;
      }
    } catch (e) {
      gaps.push(key);
      console.log(
        'FAILED',
        key,
        String(e).slice(0, 250),
        (
          await p
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-145),
      );
    } finally {
      await Promise.all(pages.map((page) => page.close()));
    }
  };
  for (const key of ['mine', 'calendar', 'manage', 'languages', 'helper', 'trakt', 'account'])
    for (const d of ['tv', 'mob'] as const) await run(d, key);
  await run('mob', 'updates');
  for (const key of ['sources', 'mark', 'kids', 'handoff', 'plays']) await run('tv', key);
  expect([...gaps, ...requested]).toEqual([]);
}
