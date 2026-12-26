import { expect, it } from 'vitest';
import type { MetaPreview } from '@bannertv/protocol';
import { tonight } from './tonight';
const title = (id: string, runtime: string, genres: string[], type = 'movie') =>
  ({ id, name: id, runtime, genres, type }) as MetaPreview;
it('preserves ranked order, removes repeats and keeps sports out', () => {
  const a = title('a', '1h 50m', ['Romance']),
    b = title('b', '120 min', ['Thriller']),
    c = title('c', '30m', ['Comedy'], 'series');
  const rows = [a, b, a, c, { ...b, id: 'sports', sport: true } as unknown as MetaPreview];
  expect(tonight(rows, 'For you')).toEqual([a, b, c]);
  expect(tonight(rows, 'Under 2h')).toEqual([a]);
  expect(tonight(rows, 'Quick series')).toEqual([c]);
  expect(tonight(rows, 'Feel-good')).toEqual([a, c]);
  expect(tonight(rows, 'Thrillers')).toEqual([b]);
  expect(tonight(rows, 'Different genres')).toEqual([a, b, c]);
});
it('does not label missing or ambiguous runtimes as short films', () => {
  expect(
    tonight(
      ['', '123', 'unknown', '0 min', '2h'].map((s, i) => title(String(i), s, [])),
      'Under 2h',
    ),
  ).toEqual([]);
});
