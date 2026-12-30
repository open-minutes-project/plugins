/**
 * The polite fetch's settings and their defaults.
 */
import type { PluginFetch } from "../plugin.ts";
import type { ResponseStore } from "./http-cache.ts";
import { systemClock, type Clock } from "./rate-limit.ts";

/** The app's User-Agent. No web address: some vendors' firewalls refuse one. */
export const defaultUserAgent = "OpenMinutes/1.0 (open-minutes-project)";

/** Settings for `createPoliteFetch`. All but `userAgent` have defaults. */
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
  /** Longest wait for a response to start. Default 60 000 ms. */
  timeoutMs?: number;
  /** How long to trust a robots.txt (RFC 9309: at most 24 h). */
  robotsTtlMs?: number;
  clock?: Clock;
}

/** Options with every default filled in. */
export interface Settings extends Required<Omit<PoliteFetchOptions, "store">> {
  store: ResponseStore | undefined;
}

/**
 * Fills in defaults.
 *
 * @param options What the caller set.
 * @returns Complete settings.
 */
export function settings(options: PoliteFetchOptions): Settings {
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
    timeoutMs: options.timeoutMs ?? 60_000,
    robotsTtlMs: options.robotsTtlMs ?? 24 * 60 * 60 * 1000,
    clock: options.clock ?? systemClock,
  };
}
