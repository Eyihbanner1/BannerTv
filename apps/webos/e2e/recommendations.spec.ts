import { expect, type Page, test } from '@playwright/test';
import { mockAddons } from './addons';
import { seedStreamAddon } from './play';
import { GUEST_ID, KIDS_ID, main, seedProfiles } from './profiles';
import { APP_URL, expectFocus, press, pressBack } from './tv';

const ROW = 'home-recommendations';
const SOURCE = 'https://cinema.example.com';
const seen = { id: 'open:1', type: 'movie', name: 'The First Case', genres: ['Mystery'] };
const film = { id: 'open:2', type: 'movie', name: 'The Missing Map', genres: ['Mystery'] };
const show = { id: 'open:3', type: 'series', name: 'Case Files', genres: ['Mystery'] };
const family = { id: 'open:4', type: 'movie', name: 'Garden Tales', genres: ['Family'] };
const titles = [seen, film, show, family];
const history = {
  metaId: seen.id,
  videoId: seen.id,
  type: 'movie' as const,
  position: 3600,
  duration: 3600,
  watched: true,
};
const card = { ...seen, metaId: seen.id, videoId: seen.id, type: 'movie' as const };

/** The only installed catalog addon uses its own title IDs and serves both movies and series. */
async function mockCinema(
  page: Page,
  options: {
    kidsHistory?: boolean;
    requireGenre?: boolean;
    holdMovieGenre?: Promise<void>;
    holdMovieCatalog?: Promise<void>;
  } = {},
) {
  const manifest = {
    id: 'org.example.cinema',
    name: 'Open Cinema',
    version: '1.0.0',
    resources: ['catalog', 'meta'],
    types: ['movie', 'series'],
    idPrefixes: ['open:'],
    catalogs: ['movie', 'series'].map((type) => ({
      id: 'picks',
      name: 'Studio picks',
      type,
      extra: [
        { name: 'genre', options: ['Family', 'Mystery'], isRequired: !!options.requireGenre },
      ],
    })),
  };
  await mockAddons(page);
  await seedStreamAddon(page, {
    progress: [history],
    played: [card],
    kv: {
      addons: [
        {
          transportUrl: SOURCE + '/manifest.json',
          manifest,
          official: false,
          fetchedAt: Date.now(),
        },
      ],
      ...(options.kidsHistory && {
        [`p/${KIDS_ID}/progress`]: [{ ...history, updatedAt: 1000 }],
        [`p/${KIDS_ID}/played`]: [{ ...card, updatedAt: 1000 }],
      }),
    },
  });
  const genres: (string | null)[] = [];
  await page.route(SOURCE + '/**', async (route) => {
    const [, resource, type, id, extra] = decodeURIComponent(
      new URL(route.request().url()).pathname.replace(/\.json$/, ''),
    ).split('/');
    let body: unknown = manifest;
    if (resource === 'catalog') {
      const genre = new URLSearchParams(extra).get('genre');
      genres.push(genre);
      if (type === 'movie') await (genre ? options.holdMovieGenre : options.holdMovieCatalog);
      body = {
        metas: titles.filter((t) => t.type === type && (!genre || t.genres.includes(genre))),
      };
    } else if (resource === 'meta') {
      body = { meta: titles.find((t) => t.type === type && t.id === id) };
    }
    return route.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
  });
  return genres;
}

test('a watched movie recommends an unseen movie and series from the installed addon', async ({
  page,
}) => {
  await mockCinema(page);
  await page.goto(APP_URL);
  const row = page.getByRole('region', { name: 'Recommended for you', exact: true });
  await expect(row.getByRole('button', { name: film.name, exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: show.name, exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: seen.name })).toHaveCount(0);
  await expect(row.getByRole('button', { name: family.name })).toHaveCount(0);

  // A catalog may have focus already when the recommendations arrive above it.
  if (!(await row.locator('[data-focused="true"]').count())) await pressBack(page);
  await expectFocus(page, ROW + '-tile-0');
  for (const index of [0, 1]) {
    if (index) await press(page, 'ArrowRight', ROW + '-tile-1');
    const name = await row.locator('[data-focused="true"]').getAttribute('aria-label');
    await page.keyboard.press('Enter');
    await expect(page.locator(`section[aria-label="${name}"]:visible`)).toBeVisible();
    await pressBack(page);
    await expectFocus(page, ROW + '-tile-' + index);
  }
});

for (const profile of [
  { id: GUEST_ID, name: 'Guest', colour: 2 },
  { id: KIDS_ID, name: 'Robin', colour: 3, kids: 'PG' as const },
]) {
  test(`${profile.name} sees no recommendations from Main's viewing history`, async ({ page }) => {
    const genres = await mockCinema(page, { kidsHistory: !!profile.kids });
    await seedProfiles(page, {
      profiles: [main(), profile],
      lastId: profile.id,
      askAtLaunch: false,
    });
    await page.goto(APP_URL);
    const first = 'home-0-movie-picks' + (profile.kids ? '-genre-family' : '');
    await expectFocus(page, first + '-tile-0');
    await expect(page.locator('[data-focused="true"]')).toHaveAttribute(
      'aria-label',
      profile.kids ? family.name : seen.name,
    );
    await expect(page.getByRole('heading', { name: 'Recommended for you' })).toHaveCount(0);
    expect(genres).not.toContain('Mystery');
  });
}

test('a catalog that requires a genre supplies the only row on Home', async ({ page }) => {
  const genres = await mockCinema(page, { requireGenre: true });
  await page.goto(APP_URL);
  const rows = page.locator('main [data-row-key]');
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute('aria-label', 'Recommended for you');
  await expect(rows.getByRole('button', { name: show.name, exact: true })).toBeVisible();
  // When there were no rows before the addon answered, Home may have opened on its rail.
  if (await page.locator('[data-focus-key="rail-home"][data-focused="true"]').count()) {
    await press(page, 'ArrowRight', 'home-hero-details');
    await press(page, 'ArrowDown', ROW + '-tile-0');
  }
  await expectFocus(page, ROW + '-tile-0');
  await expect(page.locator('[data-focused="true"]')).toHaveAttribute('aria-label', film.name);
  await page.keyboard.press('Enter');
  await expect(page.locator(`section[aria-label="${film.name}"]:visible`)).toBeVisible();
  expect(genres).toContain('Mystery');
  expect(genres).not.toContain(null);
});

test('a late recommendation leaves the remote on the title the viewer chose', async ({ page }) => {
  let release!: () => void;
  const holdMovieGenre = new Promise<void>((done) => {
    release = done;
  });
  await mockCinema(page, { holdMovieGenre });
  await page.goto(APP_URL);
  const row = page.getByRole('region', { name: 'Recommended for you', exact: true });
  const first = row.locator(`[data-focus-key="${ROW}-tile-0"]`);
  await expect(first).toHaveAttribute('aria-label', show.name);
  if (!(await row.locator('[data-focused="true"]').count())) await pressBack(page);
  await expectFocus(page, ROW + '-tile-0');
  // Tied scores put movies first. The later movie can appear without replacing the focused show.
  release();
  await expect(row.getByRole('button', { name: film.name, exact: true })).toBeVisible();
  await expect(first).toHaveAttribute('aria-label', show.name);
  await page.keyboard.press('Enter');
  await expect(page.locator(`section[aria-label="${show.name}"]:visible`)).toBeVisible();
  await pressBack(page);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-focused="true"]')).toHaveAttribute(
    'data-focus-key',
    /^home-0-movie-picks-tile-/,
  );
  await expect(first).toHaveAttribute('aria-label', film.name);
});

test('a normal movie row ranks unseen matches first and keeps watched films available on Back', async ({
  page,
}) => {
  let release!: () => void;
  const holdMovieCatalog = new Promise<void>((done) => {
    release = done;
  });
  await mockCinema(page, { holdMovieCatalog });
  await page.goto(APP_URL);
  const recommended = page.locator(`[data-row-key="${ROW}"]`);
  await expect(recommended.getByRole('button', { name: film.name })).toBeVisible();
  if (!(await recommended.locator('[data-focused="true"]').count())) await pressBack(page);
  release();
  const key = 'home-0-movie-picks';
  const regular = page.locator(`[data-row-key="${key}"]`);
  await expect(regular.locator(`[data-focus-key="${key}-tile-0"]`)).toHaveAttribute(
    'aria-label',
    film.name,
  );
  await press(page, 'ArrowDown', key + '-tile-0');
  await press(page, 'ArrowRight', key + '-tile-1');
  await expect(regular.locator('[data-focused="true"]')).toHaveAttribute('aria-label', seen.name);
  await page.keyboard.press('Enter');
  await expect(page.locator(`section[aria-label="${seen.name}"]:visible`)).toBeVisible();
  await pressBack(page);
  await expectFocus(page, key + '-tile-1');
  await expect(regular.locator('[data-focused="true"]')).toHaveAttribute('aria-label', seen.name);
});
