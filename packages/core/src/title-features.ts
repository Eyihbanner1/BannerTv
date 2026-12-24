import type { MetaPreview } from '@bannertv/protocol';

export type TitleTraits = Partial<
  Pick<
    MetaPreview,
    'name' | 'genres' | 'description' | 'cast' | 'directors' | 'country' | 'keywords'
  >
>;
export type TasteVector = Map<string, number>;

export function recommendationGenreKey(genre: string): string {
  const key = genre
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
  return key === 'sci fi' || key === 'scifi' ? 'science fiction' : key;
}

// Group related phrases so a plot about spies also matches one about a covert mission.
const cues: readonly [string, RegExp][] = [
  [
    'theme:espionage',
    /\b(spy|spies|espionage|undercover|intelligence (agency|agent|officer)|secret agent|cia|mi[56]|counterintelligence|covert)\b/,
  ],
  ['theme:conspiracy', /\b(corrupt\w*|conspir\w*|cover up|whistleblower|scandal)\b/],
  [
    'theme:politics',
    /\b(politic\w*|election|senat\w*|president\w*|prime minister|government|white house|westminster|diplomat\w*)\b/,
  ],
  [
    'theme:military',
    /\b(soldier\w*|veteran\w*|army|military|navy|marines|special forces|warfare|battalion)\b/,
  ],
  [
    'theme:investigation',
    /\b(detective\w*|investigat\w*|unsolved|serial killer|cold case|forensic\w*|whodunit|inspector|murder)\b/,
  ],
  [
    'theme:antihero',
    /\b(antihero|anti hero|vigilante|morally (grey|gray|ambiguous)|troubled past|double life|redemption)\b/,
  ],
  ['theme:heist', /\b(heist|thieves|robbery|bank robber\w*|con artist|caper)\b/],
  [
    'theme:underworld',
    /\b(cartel|organized crime|organised crime|mafia|gangster\w*|mob boss|drug lord)\b/,
  ],
  ['theme:survival', /\b(stranded|disaster|apocalyp\w*|outbreak|surviv\w*|wilderness|pandemic)\b/],
  [
    'theme:space',
    /\b(astronaut\w*|galaxy|galactic|spaceship|starship|alien\w*|outer space|interstellar)\b/,
  ],
  [
    'theme:future',
    /\b(robot\w*|android\w*|dystopi\w*|artificial intelligence|cyberpunk|time travel)\b/,
  ],
  [
    'theme:supernatural',
    /\b(haunt\w*|ghost\w*|supernatural|paranormal|vampire\w*|demon\w*|zombies?)\b/,
  ],
  ['theme:fantasy', /\b(wizard\w*|magical|kingdom|dragon\w*|sorcer\w*|mythical|enchanted)\b/],
  ['theme:love', /\b(romanc\w*|romantic|falls? in love|lovers|soul mate|heartbreak)\b/],
  [
    'theme:family',
    /\b(parenthood|family ties|siblings|father and son|mother and daughter|estranged|family secrets?)\b/,
  ],
  ['theme:coming of age', /\b(coming of age|adolescen\w*|high school|growing up|teenage\w*)\b/],
  ['theme:history', /\b(historic\w*|period drama|victorian|medieval|world war|century)\b/],
  [
    'mood:light',
    /\b(hilarious|lighthearted|light hearted|heartwarming|uplifting|feel good|funny|comedy|comedic)\b/,
  ],
  ['mood:dark', /\b(gritty|dark|bleak|disturbing|noir|sinister|macabre|brutal)\b/],
  ['mood:tense', /\b(tense|thriller|suspense\w*|danger\w*|deadly|terrifying|chilling|gripping)\b/],
  ['mood:reflective', /\b(tender|intimate|quiet|melanchol\w*|poignant|bittersweet)\b/],
  [
    'pace:fast',
    /\b(high octane|fast paced|race\w* against (the )?(clock|time)|chase\w*|nonstop|non stop|breakneck|action packed|on the run)\b/,
  ],
  ['pace:slow', /\b(slow burn|slowly|gradually|meditative|contemplative|unhurried)\b/],
];
const common = new Set(
  'about after against almost along already also always among another anyone anything around because becomes become before being behind between brings cannot change comes could discovers during every everything family finds first follows friends group happens having herself himself lives makes meets never nothing other people returns secret series someone something story takes their them there these through together tries trying under until unexpected using wants where while whose world would young years'.split(
    ' ',
  ),
);
const normal = (word: string) =>
  word
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .trim();
const cache = new WeakMap<TitleTraits, TasteVector>();
export function features(item: TitleTraits): TasteVector {
  const cached = cache.get(item);
  if (cached) return cached;
  const vector: TasteVector = new Map();
  const add = (
    prefix: string,
    values: readonly string[] | undefined,
    limit: number,
    strength: number,
  ) => {
    for (const name of (values ?? []).slice(0, limit)) {
      const key = normal(name.slice(0, 72));
      if (key) vector.set(prefix + ':' + key, strength);
    }
  };
  add('cast', item.cast, 6, 1.15);
  add('director', item.directors, 3, 1.8);
  add('tag', item.keywords, 12, 1.25);
  if (item.country) add('country', item.country.split(/[,/]/), 3, 0.32);
  const plot = normal((item.description ?? '').slice(0, 1200));
  const text = plot + ' ' + normal((item.keywords ?? []).slice(0, 12).join(' ').slice(0, 480));
  for (const [key, match] of cues)
    if (match.test(text)) vector.set(key, key.startsWith('theme:') ? 1.25 : 0.55);
  const words = new Set(
    plot.split(' ').filter((w) => w.length >= 5 && w.length <= 25 && !common.has(w)),
  );
  for (const word of Array.from(words).slice(0, 24)) vector.set('word:' + word, 0.24);
  cache.set(item, vector);
  return vector;
}
export function addFeatures(into: TasteVector, item: TitleTraits, weight: number) {
  features(item).forEach((value, key) => into.set(key, (into.get(key) ?? 0) + weight * value));
}
export function similarity(item: TitleTraits, vector: ReadonlyMap<string, number>): number {
  let sum = 0;
  features(item).forEach((strength, key) => {
    sum += Math.min(1, strength) * (vector.get(key) ?? 0);
  });
  return sum;
}
export function traitsForStorage(item: TitleTraits): TitleTraits {
  return {
    name: item.name?.slice(0, 100),
    genres: item.genres?.slice(0, 8).map((g) => g.slice(0, 50)),
    description: item.description?.slice(0, 900),
    cast: item.cast?.slice(0, 6).map((s) => s.slice(0, 72)),
    directors: item.directors?.slice(0, 3).map((s) => s.slice(0, 72)),
    keywords: item.keywords?.slice(0, 12).map((s) => s.slice(0, 60)),
    country: item.country?.slice(0, 80),
  };
}
