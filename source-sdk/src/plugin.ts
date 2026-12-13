/**
 * The source plugin interface and the context the host hands to it.
 */
import type { z } from "zod";

import type { DateRange } from "./primitives.ts";
import type { GetMeetingResult, ListMeetingsResult } from "./records.ts";

/** The `fetch` the host provides: rate-limited, robots-aware, identified. */
export type PluginFetch = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

/** Structured fields attached to a log line. */
export type LogFields = Record<string, unknown>;

/** Logger the host provides; lines are kept with the import run. */
export interface PluginLogger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

/**
 * A small key-value cache the host provides, scoped to one source. For state
 * worth keeping between runs, such as a listing's last page number. Not for
 * records: those go in the result.
 */
export interface PluginCache {
  get(key: string): Promise<string | undefined>;
  put(
    key: string,
    value: string,
    options?: { ttlSeconds?: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Everything a plugin may use. Plugins reach nothing else. */
export interface PluginContext<Config> {
  /** The source's settings, already validated against `configSchema`. */
  readonly config: Config;
  readonly fetch: PluginFetch;
  readonly log: PluginLogger;
  readonly cache: PluginCache;
  /**
   * The current time. Use this instead of `Date.now()` or `new Date()`, so
   * conformance runs are repeatable.
   */
  now(): Date;
}

/**
 * A source plugin: reads one platform or website and returns normalized
 * records. See packages/source-sdk/README.md.
 */
export interface SourcePlugin<Config = unknown> {
  /** Stable kebab-case ID, e.g. `"boardbook"`. Namespaces extras. */
  readonly id: string;
  /** Semver, recorded on each import run. Bump it when output changes. */
  readonly version: string;
  /** Validates the per-source settings an admin enters. */
  readonly configSchema: z.ZodType<Config>;
  /**
   * The account on the platform that the settings read, e.g. a portal's host
   * or an organization number: two sources with the same tenant read the
   * same records. Lowercase letters, digits, `.`, `_` and `-`.
   */
  tenant(config: Config): string;
  /** Lists meetings whose local start date falls in `range` (inclusive). */
  listMeetings(
    ctx: PluginContext<Config>,
    range: DateRange,
  ): Promise<ListMeetingsResult>;
  /** Reads one meeting, by a `ref` from `listMeetings`. */
  getMeeting(
    ctx: PluginContext<Config>,
    ref: string,
  ): Promise<GetMeetingResult>;
}

const pluginIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const semverPattern =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

/**
 * Lists problems with a plugin's `id` and `version`.
 *
 * @param plugin The plugin to check.
 * @returns One message per problem; empty when both are valid.
 */
export function checkPluginMetadata(
  plugin: Pick<SourcePlugin, "id" | "version">,
): string[] {
  const problems: string[] = [];
  if (!pluginIdPattern.test(plugin.id)) {
    problems.push(`plugin id "${plugin.id}" must be kebab-case`);
  }
  if (!semverPattern.test(plugin.version)) {
    problems.push(`plugin version "${plugin.version}" must be semver`);
  }
  return problems;
}

/**
 * Declares a plugin, checking its ID and version up front and inferring the
 * config type from `configSchema`.
 *
 * @param plugin The plugin definition.
 * @returns The same plugin.
 */
export function definePlugin<Config>(
  plugin: SourcePlugin<Config>,
): SourcePlugin<Config> {
  const problems = checkPluginMetadata(plugin);
  if (problems.length > 0) {
    throw new TypeError(problems.join("; "));
  }
  return plugin;
}
