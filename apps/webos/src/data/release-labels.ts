import type { Mode } from './releases';
export const tabs: Record<Mode, string> = {
  picks: 'For you',
  trending: 'Trending',
  popular: 'Popular',
  new: 'New releases',
  soon: 'Coming soon',
  returning: 'Returning series',
  mine: 'My upcoming',
  leaving: 'Leaving soon',
  network: 'Original networks',
  arrivals: 'Streaming dates',
};
export const periods: Record<string, string> = {
  today: 'Today',
  week: 'This week',
  next: 'Next week',
  month: 'This month',
  '30': 'Next 30 days',
  year: 'Rest of year',
};
export const genres = [
  'action',
  'animation',
  'comedy',
  'crime',
  'documentary',
  'drama',
  'family',
  'fantasy',
  'mystery',
];
export const sorts: Record<string, string> = {
  popular: 'Popularity',
  newest: 'Newest first',
  rating: 'Top rated',
  soonest: 'Date order',
  personal: 'For you',
};
