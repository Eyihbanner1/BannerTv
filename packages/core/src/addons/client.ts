import {
  type ContentType,
  type ExtraArg,
  type MetaDetail,
  type MetaPreview,
  parseCatalogResponse,
  parseMetaResponse,
  parseStreamResponse,
  parseSubtitlesResponse,
  resourceUrl,
  type Stream,
  type Subtitle,
  supportsResource,
} from '@bannertv/protocol';
import type { FetchJson } from '../http';
import type { Limiter } from '../limiter';
import { beginObservation } from '../observation';
import type { CachePolicy, Query, QueryCache } from '../query';
import { neverSports } from '../sports/detect';
import type { AddonCollection, InstalledAddon } from './collection';
import { CINEMETA_URL, OPENSUBTITLES_V3_ID, OPENSUBTITLES_V3_URL } from './defaults';

/** Catalog and meta requests give up after this long. */
export const BROWSE_TIMEOUT_MS = 10000;
/** Stream and subtitle requests fan out to every addon at once, each with this long. */
export const PLAY_TIMEOUT_MS = 15000;

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Used when an addon sends no cache hints of its own. */
export const CATALOG_POLICY: CachePolicy = {
  freshFor: 60 * MINUTE,
  revalidateFor: 3 * DAY,
  errorFor: 14 * DAY,
};
export const META_POLICY: CachePolicy = {
  freshFor: 12 * 60 * MINUTE,
  revalidateFor: 14 * DAY,
  errorFor: 60 * DAY,
};

/**
 * Stream links expire (debrid links especially), so a stream list is reused
 * for a few minutes at most and never kept across launches.
 */
export const STREAM_POLICY: CachePolicy = { freshFor: 5 * MINUTE, revalidateFor: 0, errorFor: 0 };
export const SUBTITLES_POLICY: CachePolicy = {
  freshFor: 60 * MINUTE,
  revalidateFor: 0,
  errorFor: 0,
};

/** A sports item's own meta changes as the match goes on: a few minutes, this launch only. */
export const SOURCE_META_POLICY: CachePolicy = {
  freshFor: 5 * MINUTE,
  revalidateFor: 60 * MINUTE,
  errorFor: 0,
};

const METAHUB = 'https://images.metahub.space';

export type MetahubSize = 'small' | 'medium' | 'large';

// <host>/<kind>/<size>/<IMDb ID>/img is the only Metahub address that names a
// size. live.metahub.space is the same service under another name.
const METAHUB_SIZED =
  /^(https:\/\/(?:images|live)\.metahub\.space\/(?:poster|background|logo)\/)(?:small|medium|large)(\/tt\d+\/img)$/;

/**
 * The same Metahub image at another size, for screens that draw it bigger
 * than the addon assumed. Every other address comes back as it was: other
 * services name no size, and guessing one would break an image that works.
 */
export function metahubAtSize(url: string, size: MetahubSize): string {
  const match = METAHUB_SIZED.exec(url);
  return match ? `${match[1]}${size}${match[2]}` : url;
}

/**
 * Fills in a missing backdrop or title logo for IMDb titles from Metahub, the
 * public image service Cinemeta itself points to. A URL that turns out not to
 * exist simply fails to load, and the screen falls back to the name.
 */
export function withArtwork<T extends MetaPreview>(item: T): T {
  if (!/^tt\d+$/.test(item.id) || (item.background && item.logo)) return item;
  return {
    ...item,
    background: item.background ?? `${METAHUB}/background/medium/${item.id}/img`,
    logo: item.logo ?? `${METAHUB}/logo/medium/${item.id}/img`,
  };
}

export class NotFoundError extends Error {
  constructor() {
    super('No addon knows this title');
    this.name = 'NotFoundError';
  }
}

export interface CatalogOptions {
  /**
   * Keep the response across launches (the default). Searches pass false:
   * every term typed would otherwise push Home's rows out of storage.
   */
  persist?: boolean;
  /** How long the response lasts when the addon sends no hints; CATALOG_POLICY by default. */
  policy?: CachePolicy;
  /**
   * A narrower limit to wait behind, such as the sports lane. A request made
   * through a lane is cached apart from the same request made without one,
   * so its policy and limit always apply.
   */
  lane?: Limiter;
  /**
   * A refreshed answer keeps the objects of the copy on screen it equals
   * (QueryOptions.keepEqual), for Home's rows. Like the policy, it is set by
   * the first screen to ask for this catalog. Only a catalog that can never
   * be read as sports (neverSports) takes it: the sports readings take a new
   * list as a new answer, and read its kick-offs again.
   */
  keepEqual?: boolean;
}

/** One item as one addon listed it, for requests that must go to that addon only. */
export interface ItemSource {
  addon: InstalledAddon;
  type: ContentType;
  id: string;
}

/** One addon's answer to a fan-out request. */
export interface AddonAnswer<T> {
  addon: InstalledAddon;
  query: Query<T>;
}

/** What the subtitles request can say about the file, so addons can match it exactly. */
export interface SubtitleHints {
  videoHash?: string;
  /** Bytes. */
  videoSize?: number;
  filename?: string;
}

export interface AddonClient {
  catalog(
    addon: InstalledAddon,
    type: ContentType,
    catalogId: string,
    extra?: readonly ExtraArg[],
    options?: CatalogOptions,
  ): Query<MetaPreview[]>;
  /** Asks addons that declare meta for this type and ID, in priority order, until one knows it. */
  meta(type: ContentType, id: string): Query<MetaDetail>;
  /**
   * The meta of an item from the addon that listed it, and no other: sports
   * ids can share a prefix across addons. Kept for this launch only, and
   * apart from the same request made through a lane.
   */
  metaFrom(source: ItemSource, options?: { lane?: Limiter }): Query<MetaDetail>;
  /**
   * One query per addon that declares streams for this type and video ID, in
   * priority order. They all run at once, so the picker fills as they answer.
   */
  streams(type: ContentType, videoId: string): Array<AddonAnswer<Stream[]>>;
  /**
   * One query per distinct source, each asking only the addon that listed
   * it, for a sports event merged from several addons and catalogs.
   */
  streamsFrom(sources: readonly ItemSource[]): Array<AddonAnswer<Stream[]>>;
  /** The same for subtitles. */
  subtitles(
    type: ContentType,
    videoId: string,
    hints?: SubtitleHints,
  ): Array<AddonAnswer<Subtitle[]>>;
}

/**
 * What a subtitles request tells an addon of the video: its hash, its size
 * and its file name. Not the file name to OpenSubtitles v3, which answers the
 * same without it (measured: byte for byte, even for a name it lists), so
 * every stream of a video shares one answer and the name is not sent for
 * nothing. Other addons may use it.
 */
function subtitleExtra(hints: SubtitleHints, addonId: string): ExtraArg[] {
  const extra: ExtraArg[] = [];
  if (hints.videoHash) extra.push(['videoHash', hints.videoHash]);
  if (hints.videoSize) extra.push(['videoSize', String(hints.videoSize)]);
  if (hints.filename && addonId !== OPENSUBTITLES_V3_ID) extra.push(['filename', hints.filename]);
  return extra;
}

/** Only the built-in non-stream reads. No transport address or file goes to diagnostics. */
export interface BrowseObserver {
  catalog(): (result: { items: readonly MetaPreview[] } | { error: unknown }) => void;
  title(
    id: string,
    type: ContentType,
  ): (result: { item?: MetaDetail; videoIds: () => string[] } | { error: unknown }) => void;
  subtitles(): (result: { count: number } | { error: unknown }) => void;
}

// Parsing intentionally deduplicates videos for the app. The optional
// identity comparison needs to know which IDs were ambiguous on the wire.
function sourceVideoIds(raw: unknown): string[] {
  const list = (raw as { meta?: { videos?: unknown } } | null)?.meta?.videos;
  if (!Array.isArray(list)) return [];
  return list.map((row: unknown) => {
    const id = (row as { id?: unknown } | null)?.id;
    return typeof id === 'string'
      ? id.trim()
      : typeof id === 'number' && Number.isFinite(id)
        ? String(id)
        : '';
  });
}

export function createAddonClient(options: {
  observer?: BrowseObserver;
  collection: AddonCollection;
  queries: QueryCache;
  limiter: Limiter;
  fetchJson: FetchJson;
  /**
   * True for a kids profile: details, streams and subtitles come only from
   * addons not marked adult, and details are cached apart from everyone else's.
   */
  kidsOnly?: () => boolean;
  /**
   * How urgent a stream or subtitles request for this video is, read each
   * time one of the limiter's slots frees: higher goes ahead of the others
   * waiting. Left out, every request waits its turn in the order asked.
   */
  playPriority?: (type: string, videoId: string) => number;
}): AddonClient {
  const { collection, queries, limiter, fetchJson, kidsOnly = () => false, playPriority } = options;
  const { observer } = options;
  const usable = () => {
    const { addons } = collection.get();
    return kidsOnly() ? addons.filter((addon) => !addon.manifest.behaviorHints.adult) : addons;
  };
  const get = (url: string) => limiter.run(() => fetchJson(url, { timeoutMs: BROWSE_TIMEOUT_MS }));
  // Each request carries the video its address names, so whichever caller made the cached
  // query first does not matter.
  const getForPlay = (url: string, type: string, videoId: string) =>
    limiter.run(
      () => fetchJson(url, { timeoutMs: PLAY_TIMEOUT_MS }),
      playPriority && (() => playPriority(type, videoId)),
    );
  const streamQuery = (url: string, type: string, videoId: string) =>
    queries.query(url, {
      policy: STREAM_POLICY,
      persist: false,
      fetch: async () => {
        const response = parseStreamResponse(await getForPlay(url, type, videoId));
        // The addon's own cache hints are ignored: links can expire long before them.
        return { value: response.streams, hints: {} };
      },
    });

  return {
    catalog(addon, type, catalogId, extra = [], options = {}) {
      const url = resourceUrl(addon.transportUrl, 'catalog', type, catalogId, extra);
      const lane = options.lane;
      return queries.query(lane ? `lane:${url}` : url, {
        policy: options.policy ?? CATALOG_POLICY,
        persist: options.persist !== false,
        keepEqual:
          options.keepEqual === true &&
          addon.manifest.catalogs.some(
            (catalog) => catalog.type === type && catalog.id === catalogId && neverSports(catalog),
          ),
        fetch: async () => {
          const done =
            addon.transportUrl === CINEMETA_URL
              ? beginObservation(() => observer?.catalog())
              : undefined;
          try {
            const json = lane ? await lane.run(() => get(url)) : await get(url);
            const response = parseCatalogResponse(json, type);
            const value = response.metas.map(withArtwork);
            // Only artwork supplied on the wire is evidence for the local comparison.
            done?.({ items: response.metas });
            return { value, hints: response.cache };
          } catch (error) {
            done?.({ error });
            throw error;
          }
        },
      });
    },

    meta(type, id) {
      return queries.query(`${kidsOnly() ? 'kids:' : ''}meta:${type}:${id}`, {
        policy: META_POLICY,
        persist: true,
        // Its readers (Details, the player, Continue Watching) go by what it holds, not the object.
        keepEqual: true,
        fetch: async () => {
          const addons = usable().filter((addon) =>
            supportsResource(addon.manifest, 'meta', type, id),
          );
          let failure: unknown;
          for (const addon of addons) {
            const done =
              addon.transportUrl === CINEMETA_URL
                ? beginObservation(() => observer?.title(id, type))
                : undefined;
            try {
              const url = resourceUrl(addon.transportUrl, 'meta', type, id);
              const raw = await get(url);
              const response = parseMetaResponse(raw, type);
              done?.({ item: response.meta ?? undefined, videoIds: () => sourceVideoIds(raw) });
              if (response.meta) {
                return { value: withArtwork(response.meta), hints: response.cache };
              }
            } catch (error) {
              done?.({ error });
              failure = error;
            }
          }
          throw failure ?? new NotFoundError();
        },
      });
    },

    metaFrom(source, options = {}) {
      const url = resourceUrl(source.addon.transportUrl, 'meta', source.type, source.id);
      const lane = options.lane;
      // Apart from the same request made without the lane, as for catalogs: the event
      // page's own request must not wait in the lane, nor fail when the lane drops.
      return queries.query(lane ? `lane:from:${url}` : `from:${url}`, {
        policy: SOURCE_META_POLICY,
        persist: false,
        fetch: async () => {
          const json = lane ? await lane.run(() => get(url)) : await get(url);
          const response = parseMetaResponse(json, source.type);
          if (!response.meta) throw new NotFoundError();
          return { value: withArtwork(response.meta), hints: response.cache };
        },
      });
    },

    streamsFrom(sources) {
      const seen = new Set<string>();
      const answers: Array<AddonAnswer<Stream[]>> = [];
      for (const source of sources) {
        const url = resourceUrl(source.addon.transportUrl, 'stream', source.type, source.id);
        if (seen.has(url)) continue;
        seen.add(url);
        answers.push({ addon: source.addon, query: streamQuery(url, source.type, source.id) });
      }
      return answers;
    },

    streams(type, videoId) {
      return usable()
        .filter((addon) => supportsResource(addon.manifest, 'stream', type, videoId))
        .map((addon) => ({
          addon,
          query: streamQuery(
            resourceUrl(addon.transportUrl, 'stream', type, videoId),
            type,
            videoId,
          ),
        }));
    },

    subtitles(type, videoId, hints = {}) {
      return usable()
        .filter((addon) => supportsResource(addon.manifest, 'subtitles', type, videoId))
        .map((addon) => {
          const extra = subtitleExtra(hints, addon.manifest.id);
          const url = resourceUrl(addon.transportUrl, 'subtitles', type, videoId, extra);
          return {
            addon,
            query: queries.query(url, {
              policy: SUBTITLES_POLICY,
              persist: false,
              fetch: async () => {
                const done =
                  addon.transportUrl === OPENSUBTITLES_V3_URL
                    ? beginObservation(() => observer?.subtitles())
                    : undefined;
                try {
                  const response = parseSubtitlesResponse(await getForPlay(url, type, videoId));
                  done?.({ count: response.subtitles.length });
                  return { value: response.subtitles, hints: {} };
                } catch (error) {
                  done?.({ error });
                  throw error;
                }
              },
            }),
          };
        });
    },
  };
}
