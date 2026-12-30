/**
 * The polite fetch the host hands plugins, and its parts.
 */
export type { ResponseStore } from "./http-cache.ts";
export { defaultUserAgent, type PoliteFetchOptions } from "./options.ts";
export * from "./polite-fetch.ts";
export { type Clock, systemClock } from "./rate-limit.ts";
export {
  isAllowed,
  parseRobots,
  RobotsDisallowedError,
  type RobotsPolicy,
} from "./robots.ts";
