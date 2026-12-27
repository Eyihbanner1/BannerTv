import { expect, type Page, test } from '@playwright/test';
import { mockAddons } from './addons';
import { readKv, seedStreamAddon } from './play';
import { GUEST_ID, KIDS_ID, main, seedProfiles } from './profiles';
import { APP_URL, expectFocus, openSection, press, pressBack } from './tv';

const ROW = 'home-recommendations';
const SOURCE = 'https://cinema.example.com';
const seen = { id: 'open:1', type: 'movie', name: 'The First Case', genres: ['Mystery'] };
const film = { id: 'open:2', type: 'movie', name: 'The Missing Map', genres: ['Mystery'] };
const show = { id: 'open:3', type: 'series', name: 'Case Files', genres: ['Mystery'] };
const family = { id: 'open:4', type: 'movie', name: 'Garden Tales', genres: ['Family'] };
const titles = [seen, film, show, family];
const north = { ...film, id: 'open:11', name: 'Case North' };
const river = { ...film, id: 'open:12', name: 'Case River' };
const exact = { ...family, id: 'open:13', name: 'Case' };
const picnic = { ...film, id: 'open:14', name: 'Case Picnic', genres: ['Comedy'] };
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
    rich?: boolean;
    varied?: boolean;
    sparseSearch?: boolean;
    credits?: string[];
    waitForCredit?: Promise<void>;
    saved?: boolean;
    kidsHistory?: boolean;
    requireGenre?: boolean;
    holdMovieGenre?: Promise<void>;
    holdMovieCatalog?: Promise<void>;
  } = {},
) {
  const catalogue = options.rich
    ? [
        ...titles,
        ...Array.from({ length: 28 }, (_, index) => ({
          ...film,
          id: 'open:' + (20 + index),
          name: 'Mystery ' + index,
          description: 'An undercover adventure',
        })),
      ]
    : options.credits
      ? [seen, north, river, exact, show, ...(options.varied ? [picnic] : [])]
      : titles;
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
        ...(options.credits ? [{ name: 'search' }] : []),
        { name: 'genre', options: ['Family', 'Mystery'], isRequired: !!options.requireGenre },
      ],
    })),
  };
  await mockAddons(page);
  const watchedCard = options.rich
    ? { ...card, description: 'A spy thriller' }
    : options.varied
      ? { ...card, genres: ['Mystery', 'Comedy'] }
      : card;
  await seedStreamAddon(page, {
    progress: [history],
    played: [watchedCard],
    kv: {
      ...(options.saved && {
        library: {
          items: [north, river, seen].map((title, i) => ({
            ...title,
            addedAt: 3 - i,
            poster: 'https://images.example.org/poster.jpg',
          })),
          outbox: [],
          synced: [],
        },
      }),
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
        metas: catalogue.filter((t) => t.type === type && (!genre || t.genres.includes(genre))),
      };
      const query = new URLSearchParams(extra).get('search');
      if (options.sparseSearch && query) {
        const term = query.toLowerCase() === 'love' ? 'Love' : 'Tom';
        const suffixes =
          type === 'movie' ? ['Story', 'Story 2', 'Abroad', 'Again'] : ['Stories', 'Tonight'];
        body = {
          metas: suffixes.map((suffix, i) => ({
            id: 'open:' + term + type + i,
            name: term + ' ' + suffix,
            type,
            genres: [],
          })),
        };
      }
    } else if (resource === 'meta') {
      const title = catalogue.find((t) => t.type === type && t.id === id);
      if (options.credits && id) {
        options.credits.push(id);
        if (id === seen.id) await options.waitForCredit;
      }
      const cast =
        options.credits && (id === seen.id || id === river.id) ? ['Jamie Lane'] : undefined;
      body = { meta: title ? { ...title, cast } : undefined };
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

test('ratings can be changed and cleared with the remote and affect Home immediately', async ({
  page,
}) => {
  await mockCinema(page);
  await page.goto(APP_URL);
  const row = page.getByRole('region', { name: 'Recommended for you', exact: true });
  const pick = row.getByRole('button', { name: film.name, exact: true });
  await expect(pick).toBeVisible();
  if (!(await row.locator('[data-focused="true"]').count())) await pressBack(page);
  await expectFocus(page, ROW + '-tile-0');
  async function openRating() {
    await press(page, 'Enter', 'details-watch');
    for (const key of ['streams', 'my-list', 'watched', 'rate'])
      await press(page, 'ArrowRight', 'details-' + key);
    await page.keyboard.press('Enter');
  }
  const rate = page.locator('[data-focus-key="details-rate"]:visible');
  await openRating();
  await expectFocus(page, 'details-rating-0');
  await press(page, 'Enter', 'details-rate');
  await expect(rate).toHaveAttribute('aria-label', 'Liked');
  await press(page, 'Enter', 'details-rating-0');
  await press(page, 'ArrowDown', 'details-rating-1');
  await press(page, 'Enter', 'details-rate');
  await expect(rate).toHaveAttribute('aria-label', 'Disliked');
  await expect
    .poll(() => readKv(page, 'recommendations-v1'))
    .toMatchObject({ preferences: [{ reaction: 'dislike', key: 'movie:open:2' }] });
  await pressBack(page);
  await expect(pick).toHaveCount(0);
  await expect(row.getByRole('button', { name: show.name, exact: true })).toBeVisible();
  const movie = 'home-0-movie-picks-tile-';
  await press(page, 'ArrowDown', movie + '0');
  for (let index = 1; index <= 2 && !(await pickInCatalog()); index++)
    await press(page, 'ArrowRight', movie + index);
  async function pickInCatalog() {
    return (await page.locator('[data-focused="true"]').getAttribute('aria-label')) === film.name;
  }
  await expect(page.locator('[data-focused="true"]')).toHaveAttribute('aria-label', film.name);
  await openRating();
  await expectFocus(page, 'details-rating-1');
  await press(page, 'ArrowDown', 'details-rating-2');
  await press(page, 'Enter', 'details-rate');
  await expect(rate).toHaveAttribute('aria-label', 'Rate');
  await pressBack(page);
  await expect(pick).toBeVisible();
});

test('grouped recommendations support Down, opening a title, and Back', async ({ page }) => {
  await mockCinema(page, { rich: true });
  await page.goto(APP_URL);
  const mainRow = page.getByRole('region', { name: 'Recommended for you', exact: true });
  const related = page.getByRole('region', { name: 'Because you watched The First Case' });
  await expect(related).toBeAttached();
  if (!(await mainRow.locator('[data-focused="true"]').count())) await pressBack(page);
  await expectFocus(page, ROW + '-tile-0');
  await press(page, 'ArrowDown', ROW + '-because-tile-0');
  await expect(related).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-focus-key="details-rate"]:visible')).toBeVisible();
  await pressBack(page);
  await expectFocus(page, ROW + '-because-tile-0');
  await press(page, 'ArrowUp', ROW + '-tile-0');
});

test('household sharing defaults to private, publishes only genre labels and can be disabled', async ({
  page,
}) => {
  await mockCinema(page);
  await page.goto(APP_URL);
  const row = page.getByRole('region', { name: 'Recommended for you', exact: true });
  await expect(row).toBeVisible();
  if (!(await row.locator('[data-focused="true"]').count())) await pressBack(page);
  await expectFocus(page, ROW + '-tile-0');
  await openSection(page, 'settings');
  const key = 'recommendation-genres-v1';
  expect(await readKv(page, key)).toBeUndefined();
  const setting = page.locator('[data-focus-key="settings-recommendations"]');
  await expectFocus(page, 'settings-profiles');
  for (const key of [
    'stream-choice',
    'subtitle-style',
    'addons',
    'stream-helper',
    'recommendations',
  ])
    await press(page, 'ArrowDown', 'settings-' + key);
  // The lower shortcuts scroll into view with remote focus.
  await expect(setting).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expectFocus(page, 'settings-sharing-0');
  await press(page, 'ArrowDown', 'settings-sharing-1');
  await press(page, 'Enter', 'settings-recommendations');
  await expect.poll(() => readKv(page, key)).toEqual(['Mystery']);
  await press(page, 'Enter', 'settings-sharing-1');
  await press(page, 'ArrowUp', 'settings-sharing-0');
  await press(page, 'Enter', 'settings-recommendations');
  expect(await readKv(page, key)).toBeFalsy();
});

test('What to watch next keeps a late credit after leaving Home and preserves My List', async ({
  page,
}) => {
  const credits: string[] = [];
  let release!: () => void;
  const waitForCredit = new Promise<void>((done) => {
    release = done;
  });
  await mockCinema(page, { credits, waitForCredit, saved: true });
  await page.goto(APP_URL);
  await expect.poll(() => credits.includes(seen.id)).toBe(true);
  await openSection(page, 'library');
  await expectFocus(page, 'discover-tile-0');
  release();
  const first = page.locator('[data-focus-key="discover-tile-0"]');
  const second = page.locator('[data-focus-key="discover-tile-1"]');
  await expect(first).toHaveAttribute('aria-label', north.name);
  await expect.poll(() => credits.includes(river.id)).toBe(true);
  await press(page, 'ArrowUp', 'library-show');
  await press(page, 'ArrowRight', 'library-tab-history');
  await press(page, 'ArrowRight', 'library-tab-calendar');
  await press(page, 'ArrowRight', 'library-kind');
  await press(page, 'ArrowRight', 'library-sort');
  await press(page, 'ArrowRight', 'library-next');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-focus-key="library-show"]')).toContainText('What to watch next');
  await expect(first).toHaveAttribute('aria-label', river.name);
  await expect(second).toHaveAttribute('aria-label', north.name);
  await expect(page.locator('[data-focus-key="discover-tile-2"]')).toHaveCount(0);
  await expectFocus(page, 'library-next');
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('aria-label', north.name);
  expect(credits.filter((key) => key === seen.id)).toHaveLength(1);
});

test('Search suggests a favourite actor and promotes related films below the exact match', async ({
  page,
}) => {
  const credits: string[] = [];
  await mockCinema(page, { credits });
  await page.goto(APP_URL);
  await expect.poll(() => credits.includes(river.id)).toBe(true);
  await openSection(page, 'search');
  await expectFocus(page, 'search-field');
  await page.keyboard.press('Enter');
  await page.keyboard.type('jam');
  await expect(page.locator('[data-focus-key^="search-suggest-"]').first()).toHaveText(
    'Jamie Lane',
  );
  await page.keyboard.press('Control+a');
  await page.keyboard.type('case');
  const top = page.locator('[data-row-key="search-res-top"]');
  const movies = page.locator('[data-row-key="search-res-0-movie-picks"]');
  for (const row of [top, movies]) {
    await expect(row.locator('[data-focus-key$="-tile-0"]')).toHaveAttribute(
      'aria-label',
      exact.name,
    );
    await expect(row.locator('[data-focus-key$="-tile-1"]')).toHaveAttribute(
      'aria-label',
      river.name,
    );
  }
  await expect(page.locator('[data-focus-key^="search-suggest-"]').first()).toHaveText(river.name);
});

test('Search keeps four choices across the visible suggestions and the overflow menu', async ({
  page,
}) => {
  const credits: string[] = [];
  await mockCinema(page, { credits, sparseSearch: true });
  await page.goto(APP_URL);
  await expect.poll(() => credits.includes(river.id)).toBe(true);
  await expectFocus(page, 'home-0-movie-picks-tile-0');
  await openSection(page, 'search');
  await expectFocus(page, 'search-field');
  await page.keyboard.press('Enter');
  const choices = page.locator('[data-focus-key^="search-suggest-"]');
  for (const term of ['Love', 'Tom']) {
    await page.keyboard.press('Control+a');
    await page.keyboard.type(term.toLowerCase());
    await expect(choices).toHaveCount(2);
    if (term === 'Love') await expect(choices.first()).toHaveText('Romance');
    const more = page.locator('[data-focus-key="search-more-suggestions"]');
    await expect(more).toHaveText('+2');
    await page.keyboard.press('Escape');
    await more.click();
    const extra = page.locator('[data-focus-key^="search-options-"]');
    await expect(extra).toHaveCount(2);
    const labels = [...(await choices.allTextContents()), ...(await extra.allTextContents())];
    expect(new Set(labels).size).toBe(4);
    expect(labels.some((label) => label.includes(term + ' Tonight'))).toBe(true);
    expect(labels.some((label) => label.includes(term + ' Abroad'))).toBe(true);
    expect(labels.some((label) => label.includes(term + ' Story 2'))).toBe(false);
    await page.keyboard.press('Escape');
    await expectFocus(page, 'search-more-suggestions');
    await press(page, 'ArrowUp', 'search-field');
    await page.keyboard.press('Enter');
  }
});

test('the remote can choose a different genre in the second visible Search suggestion', async ({
  page,
}) => {
  const credits: string[] = [];
  await mockCinema(page, { credits, varied: true });
  await page.goto(APP_URL);
  await expect.poll(() => credits.includes(river.id)).toBe(true);
  await openSection(page, 'search');
  await expectFocus(page, 'search-field');
  await page.keyboard.press('Enter');
  await page.keyboard.type('case');
  const choices = page.locator('[data-focus-key^="search-suggest-"]');
  await expect(choices.nth(0)).toHaveText(river.name);
  await expect(choices.nth(1)).toHaveText(picnic.name);
  await expect(choices.nth(1)).toBeVisible();
  await expect(
    page.locator('[data-row-key="search-res-top"] [data-focus-key$="-tile-0"]'),
  ).toHaveAttribute('aria-label', exact.name);
  await page.keyboard.press('Enter');
  await expectFocus(page, 'search-field');
  await press(page, 'ArrowDown', 'search-suggest-caseriver');
  await press(page, 'ArrowRight', 'search-suggest-casepicnic');
  await page.keyboard.press('Enter');
  await expect(page.locator('input[aria-label="Search"]')).toHaveValue(picnic.name);
});
