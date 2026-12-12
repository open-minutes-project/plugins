/**
 * HTTP caching for the polite fetch: serves fresh responses without asking
 * again, and revalidates stale ones with `If-None-Match`/`If-Modified-Since`
 * so an unchanged page costs the source a 304.
 */

/** Where cached responses live. Same shape as the plugin cache. */
export interface ResponseStore {
  get(key: string): Promise<string | undefined>;
  put(
    key: string,
    value: string,
    options?: { ttlSeconds?: number },
  ): Promise<void>;
}

/** A cached 200 response. */
export interface CachedResponse {
  contentType: string;
  body: string;
  etag?: string;
  lastModified?: string;
  /** Epoch milliseconds when it was stored or last revalidated. */
  storedAt: number;
  /** From `Cache-Control: max-age`; 0 means revalidate every time. */
  maxAgeSeconds: number;
}

/** Largest body worth caching, in characters. */
export const maxCachedBodyLength = 1_000_000;

/** How long the store keeps an entry, in seconds (30 days). */
export const cacheEntryTtlSeconds = 30 * 24 * 60 * 60;

const textualType =
  /^(?:text\/|application\/(?:[\w.-]+\+)?(?:json|xml)\b|application\/(?:javascript|rss\+xml|atom\+xml))/iu;

/**
 * Reads `max-age` from a Cache-Control header.
 *
 * @param cacheControl The header value, if any.
 * @returns Seconds, or 0 when absent.
 */
function maxAge(cacheControl: string | null): number {
  const match = /(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/iu.exec(cacheControl ?? "");
  return match === null ? 0 : Number(match[1]);
}

/**
 * Decides whether a response may be cached: a 200 with a textual body, no
 * `no-store`, and something that makes caching pay off (a validator or a
 * max-age).
 *
 * @param response The response from the source.
 * @returns Whether to cache it.
 */
export function isCacheable(response: Response): boolean {
  const cacheControl = response.headers.get("cache-control") ?? "";
  return (
    response.status === 200 &&
    !/no-store/iu.test(cacheControl) &&
    textualType.test(response.headers.get("content-type") ?? "") &&
    (response.headers.has("etag") ||
      response.headers.has("last-modified") ||
      maxAge(cacheControl) > 0)
  );
}

/**
 * Builds the cache entry for a response whose body has been read.
 *
 * @param response The response from the source.
 * @param body Its body.
 * @param now Epoch milliseconds.
 * @returns The entry, or undefined when the body is too large to keep.
 */
export function toCached(
  response: Response,
  body: string,
  now: number,
): CachedResponse | undefined {
  if (body.length > maxCachedBodyLength) {
    return undefined;
  }
  const { headers } = response;
  return {
    contentType: headers.get("content-type") ?? "application/octet-stream",
    body,
    ...(headers.has("etag") && { etag: headers.get("etag") ?? "" }),
    ...(headers.has("last-modified") && {
      lastModified: headers.get("last-modified") ?? "",
    }),
    storedAt: now,
    maxAgeSeconds: maxAge(headers.get("cache-control")),
  };
}

/**
 * Refreshes an entry after a 304, taking any new max-age or validator.
 *
 * @param entry The cached entry.
 * @param response The 304 response.
 * @param now Epoch milliseconds.
 * @returns The refreshed entry.
 */
export function revalidated(
  entry: CachedResponse,
  response: Response,
  now: number,
): CachedResponse {
  const { headers } = response;
  return {
    ...entry,
    ...(headers.has("etag") && { etag: headers.get("etag") ?? "" }),
    storedAt: now,
    maxAgeSeconds: headers.has("cache-control")
      ? maxAge(headers.get("cache-control"))
      : entry.maxAgeSeconds,
  };
}

/**
 * Whether an entry can be served without asking the source.
 *
 * @param entry The cached entry.
 * @param now Epoch milliseconds.
 * @returns True while within its max-age.
 */
export function isFresh(entry: CachedResponse, now: number): boolean {
  return now < entry.storedAt + entry.maxAgeSeconds * 1000;
}

/**
 * Adds conditional headers for revalidating an entry.
 *
 * @param headers Request headers to add to.
 * @param entry The cached entry.
 */
export function addValidators(headers: Headers, entry: CachedResponse): void {
  if (entry.etag !== undefined) {
    headers.set("if-none-match", entry.etag);
  }
  if (entry.lastModified !== undefined) {
    headers.set("if-modified-since", entry.lastModified);
  }
}

/**
 * Turns an entry back into a response.
 *
 * @param entry The cached entry.
 * @param how `hit` when served fresh, `revalidated` after a 304.
 * @returns A 200 response with the cached body.
 */
export function fromCached(
  entry: CachedResponse,
  how: "hit" | "revalidated",
): Response {
  return new Response(entry.body, {
    status: 200,
    headers: { "content-type": entry.contentType, "x-polite-cache": how },
  });
}

/**
 * Reads an entry, ignoring one that can't be parsed.
 *
 * @param store The response store.
 * @param key The cache key.
 * @returns The entry, if present and valid.
 */
export async function readCached(
  store: ResponseStore,
  key: string,
): Promise<CachedResponse | undefined> {
  const value = await store.get(key);
  if (value === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(value) as CachedResponse;
  } catch {
    return undefined;
  }
}
