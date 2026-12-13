/**
 * The host's `fetch` for plugins: identifies itself, obeys robots.txt, spaces
 * requests per host, retries transient failures, and caches what it can.
 */
import type { PluginFetch } from "../plugin.ts";
import {
  addValidators,
  cacheEntryTtlSeconds,
  fromCached,
  isCacheable,
  isFresh,
  readCached,
  revalidated,
  toCached,
  type ResponseStore,
} from "./http-cache.ts";
import { HostThrottle, systemClock, type Clock } from "./rate-limit.ts";
import {
  backoffMs,
  discard,
  isAbort,
  isIdempotent,
  isRetryableStatus,
  retryAfterMs,
} from "./retry.ts";
import {
  allowAll,
  RobotsDisallowedError,
  disallowAll,
  isAllowed,
  parseRobots,
  type RobotsPolicy,
} from "./robots.ts";

/** The app's User-Agent: a product token and a contact URL. */
export const defaultUserAgent =
  "OpenMinutesBot/1.0 (+https://github.com/htunnicliff/public-meetings-app)";

/** Settings for {@link createPoliteFetch}. All but `userAgent` have defaults. */
export interface PoliteFetchOptions {
  /** Sent on every request. Defaults to {@link defaultUserAgent}. */
  userAgent?: string;
  /** Name matched against robots.txt groups. Defaults to the UA's product. */
  productToken?: string;
  /** The network. Defaults to the global `fetch`. */
  fetch?: PluginFetch;
  /** `"public-records"` sends disallowed requests anyway, and tells `onRobotsOverride` (ADR 0010). */
  robots?: "obey" | "public-records";
  onRobotsOverride?: (url: URL) => void;
  /** Where to cache responses between runs. No caching without one. */
  store?: ResponseStore;
  /** Least gap between requests to one host. Default 1000 ms. */
  minIntervalMs?: number;
  /** Cap on a site's `Crawl-delay`. Default 30 000 ms. */
  maxCrawlDelayMs?: number;
  /** Retries after a 429, 5xx or network error. Default 2. */
  retries?: number;
  /** First backoff when no `Retry-After` is given. Default 2000 ms. */
  retryBaseDelayMs?: number;
  /** Longest wait before a retry; longer `Retry-After`s aren't retried. Default 60 000 ms. */
  maxRetryDelayMs?: number;
  /** How long to trust a robots.txt (RFC 9309: at most 24 h). */
  robotsTtlMs?: number;
  clock?: Clock;
}

interface Settings extends Required<Omit<PoliteFetchOptions, "store">> {
  store: ResponseStore | undefined;
}

/**
 * Fills in defaults.
 *
 * @param options What the caller set.
 * @returns Complete settings.
 */
function settings(options: PoliteFetchOptions): Settings {
  const userAgent = options.userAgent ?? defaultUserAgent;
  return {
    userAgent,
    productToken: options.productToken ?? userAgent.split("/")[0] ?? userAgent,
    fetch: options.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    store: options.store,
    robots: options.robots ?? "obey",
    onRobotsOverride: options.onRobotsOverride ?? (() => null),
    minIntervalMs: options.minIntervalMs ?? 1000,
    maxCrawlDelayMs: options.maxCrawlDelayMs ?? 30_000,
    retries: options.retries ?? 2,
    retryBaseDelayMs: options.retryBaseDelayMs ?? 2000,
    maxRetryDelayMs: options.maxRetryDelayMs ?? 60_000,
    robotsTtlMs: options.robotsTtlMs ?? 24 * 60 * 60 * 1000,
    clock: options.clock ?? systemClock,
  };
}

/** The state behind one polite fetch: robots.txt per origin and host turns. */
class PoliteFetcher {
  readonly #s: Settings;
  readonly #throttle: HostThrottle;
  readonly #robots = new Map<
    string,
    { policy: Promise<RobotsPolicy>; at: number }
  >();

  /**
   * @param options Settings; see {@link PoliteFetchOptions}.
   */
  constructor(options: PoliteFetchOptions) {
    this.#s = settings(options);
    this.#throttle = new HostThrottle(this.#s.clock);
  }

  /**
   * Fetches a URL politely.
   *
   * @param input The URL.
   * @param init Request options.
   * @returns The response.
   */
  async fetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(String(input));
    const policy =
      url.pathname === "/robots.txt"
        ? allowAll
        : await this.#robotsFor(url.origin);
    if (!isAllowed(policy, url)) {
      if (this.#s.robots === "obey") throw new RobotsDisallowedError(url.href);
      this.#s.onRobotsOverride(url);
    }
    const headers = new Headers(init.headers);
    headers.set("user-agent", this.#s.userAgent);
    const { store } = this.#s;
    const useCache =
      store !== undefined &&
      (init.method?.toUpperCase() ?? "GET") === "GET" &&
      init.cache !== "no-store" &&
      !headers.has("if-none-match") &&
      !headers.has("if-modified-since");
    const interval = this.#intervalFor(policy);
    return useCache
      ? this.#cached(store, url, { ...init, headers }, interval)
      : this.#send(url, { ...init, headers }, interval);
  }

  /**
   * The gap to leave between requests to a host.
   *
   * @param policy The host's robots policy.
   * @returns Milliseconds.
   */
  #intervalFor(policy: RobotsPolicy): number {
    const crawlDelayMs = (policy.crawlDelaySeconds ?? 0) * 1000;
    return Math.max(
      this.#s.minIntervalMs,
      Math.min(crawlDelayMs, this.#s.maxCrawlDelayMs),
    );
  }

  /**
   * Sends a request in its turn, retrying transient failures.
   *
   * @param url The URL.
   * @param init Request options, headers included.
   * @param intervalMs Gap to leave before the host's next request.
   * @param attempt Zero for the first try.
   * @returns The response.
   */
  async #send(
    url: URL,
    init: RequestInit,
    intervalMs: number,
    attempt = 0,
  ): Promise<Response> {
    const s = this.#s;
    await this.#throttle.acquire(url.host, intervalMs);
    const canRetry =
      attempt < s.retries && isIdempotent(init.method?.toUpperCase() ?? "GET");
    let response: Response;
    try {
      response = await s.fetch(url.href, init);
    } catch (error) {
      if (!canRetry || isAbort(error)) {
        throw error;
      }
      this.#throttle.pause(url.host, backoffMs(attempt, s.retryBaseDelayMs));
      return this.#send(url, init, intervalMs, attempt + 1);
    }
    if (!canRetry || !isRetryableStatus(response.status)) {
      return response;
    }
    const delay =
      retryAfterMs(response.headers.get("retry-after"), s.clock.now()) ??
      backoffMs(attempt, s.retryBaseDelayMs);
    if (delay > s.maxRetryDelayMs) {
      return response;
    }
    discard(response);
    this.#throttle.pause(url.host, delay);
    return this.#send(url, init, intervalMs, attempt + 1);
  }

  /**
   * The robots policy for an origin, fetched at most once per TTL.
   *
   * @param origin The URL origin.
   * @returns The policy.
   */
  #robotsFor(origin: string): Promise<RobotsPolicy> {
    const known = this.#robots.get(origin);
    const now = this.#s.clock.now();
    if (known !== undefined && now - known.at < this.#s.robotsTtlMs) {
      return known.policy;
    }
    const policy = this.#loadRobots(origin);
    this.#robots.set(origin, { policy, at: now });
    return policy;
  }

  /**
   * Fetches and parses an origin's robots.txt. Per RFC 9309 §2.3.1, a 4xx
   * allows everything and an unreachable file (5xx, 429, network error)
   * forbids everything.
   *
   * @param origin The URL origin.
   * @returns The policy.
   */
  async #loadRobots(origin: string): Promise<RobotsPolicy> {
    try {
      const response = await this.fetch(new URL("/robots.txt", origin));
      if (response.ok) {
        return parseRobots(await response.text(), this.#s.productToken);
      }
      discard(response);
      const unreachable = response.status === 429 || response.status >= 500;
      return unreachable ? disallowAll : allowAll;
    } catch {
      return disallowAll;
    }
  }

  /**
   * Sends a GET through the response cache: fresh entries skip the network,
   * stale ones are revalidated, and cacheable answers are stored.
   *
   * @param store The response store.
   * @param url The URL.
   * @param init Request options, headers included.
   * @param intervalMs Gap to leave before the host's next request.
   * @returns The response.
   */
  async #cached(
    store: ResponseStore,
    url: URL,
    init: RequestInit & { headers: Headers },
    intervalMs: number,
  ): Promise<Response> {
    const { clock } = this.#s;
    const key = `GET ${url.href}`;
    const entry = await readCached(store, key);
    if (entry !== undefined && isFresh(entry, clock.now())) {
      return fromCached(entry, "hit");
    }
    if (entry !== undefined) {
      addValidators(init.headers, entry);
    }
    const response = await this.#send(url, init, intervalMs);
    const ttl = { ttlSeconds: cacheEntryTtlSeconds };
    if (entry !== undefined && response.status === 304) {
      const updated = revalidated(entry, response, clock.now());
      await store.put(key, JSON.stringify(updated), ttl);
      return fromCached(updated, "revalidated");
    }
    if (!isCacheable(response)) {
      return response;
    }
    const body = await response.text();
    const cached = toCached(response, body, clock.now());
    if (cached !== undefined) {
      await store.put(key, JSON.stringify(cached), ttl);
    }
    const { status, statusText, headers } = response;
    return new Response(body, { status, statusText, headers });
  }
}

/**
 * Builds the polite `fetch`. Make one per Worker isolate (or per import run)
 * and share it across plugins, so every request to a host waits its turn.
 * Rate limits live in memory: requests from separate invocations aren't
 * spaced against each other.
 *
 * @param options Settings; see {@link PoliteFetchOptions}.
 * @returns A `fetch` to hand plugins as `ctx.fetch`.
 */
export function createPoliteFetch(
  options: PoliteFetchOptions = {},
): PluginFetch {
  const fetcher = new PoliteFetcher(options);
  return (input, init) => fetcher.fetch(input, init);
}
