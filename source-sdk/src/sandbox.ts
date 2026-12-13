/**
 * The protocol between the host and a plugin running in a sandbox (a
 * Cloudflare Dynamic Worker): plain data in, plain data out, so it crosses
 * Workers RPC. The sandbox's entry module calls these with its plugin; the
 * host calls the entry module. Network access goes through the host's
 * polite-fetch gateway, never straight out.
 */
import { z } from "zod";

import type {
  PluginCache,
  PluginContext,
  PluginLogger,
  SourcePlugin,
} from "./plugin.ts";
import type { DateRange } from "./primitives.ts";
import { formatIssues } from "./validate.ts";

/** What the admin pages show about a plugin. */
export interface PluginSummary {
  id: string;
  version: string;
  /** The settings' JSON Schema, when Zod can express it. */
  configJsonSchema: unknown;
}

/** The outcome of checking a source's settings. */
export type ConfigCheck =
  | { ok: true; config: unknown }
  | { ok: false; issues: string[] };

/** One log line a plugin wrote during a call. */
export interface CallLogLine {
  level: "debug" | "info" | "warn" | "error";
  message: string;
  fields?: Record<string, unknown>;
}

/** A request to a sandboxed plugin. Settings are checked before each call. */
export type PluginCall =
  | { method: "listMeetings"; config: unknown; range: DateRange }
  | { method: "getMeeting"; config: unknown; ref: string }
  | { method: "listBodies"; config: unknown }
  | { method: "tenant"; config: unknown }
  | { method: "detect"; url: string };

/** What a call returned, or why it failed, with the plugin's log lines. */
export type PluginCallResult =
  | { ok: true; value: unknown; log: CallLogLine[] }
  | { ok: false; error: string; issues?: string[]; log: CallLogLine[] };

/**
 * Describes a plugin's settings as JSON Schema, for admins writing them.
 *
 * @param plugin The plugin.
 * @returns The schema, or `null` if it uses something JSON Schema can't show.
 */
export function settingsJsonSchema(plugin: SourcePlugin<unknown>): unknown {
  try {
    return z.toJSONSchema(plugin.configSchema, {
      io: "input",
      unrepresentable: "any",
    });
  } catch {
    return null;
  }
}

/**
 * What the admin pages show about a plugin.
 *
 * @param plugin The plugin.
 * @returns Its ID, version and settings schema.
 */
export function describePlugin(plugin: SourcePlugin<unknown>): PluginSummary {
  return {
    id: plugin.id,
    version: plugin.version,
    configJsonSchema: settingsJsonSchema(plugin),
  };
}

/**
 * Checks settings against a plugin's `configSchema`.
 *
 * @param plugin The plugin.
 * @param config The settings, as parsed JSON.
 * @returns The parsed settings, or one line per problem.
 */
export function checkPluginConfig(
  plugin: SourcePlugin<unknown>,
  config: unknown,
): ConfigCheck {
  const result = plugin.configSchema.safeParse(config);
  return result.success
    ? { ok: true, config: result.data }
    : { ok: false, issues: formatIssues(result.error) };
}

/**
 * A logger that keeps lines to return with the call.
 *
 * @param lines Where lines go.
 * @returns The logger.
 */
function collectingLogger(lines: CallLogLine[]): PluginLogger {
  const at =
    (level: CallLogLine["level"]) =>
    (message: string, fields?: Record<string, unknown>): void => {
      lines.push(
        fields === undefined ? { level, message } : { level, message, fields },
      );
    };
  return {
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
  };
}

/**
 * Runs the call once its settings are checked.
 *
 * @param plugin The plugin.
 * @param call The request.
 * @param ctx The context, with checked settings.
 * @returns What the plugin returned.
 */
async function dispatch(
  plugin: SourcePlugin<unknown>,
  call: Exclude<PluginCall, { method: "detect" }>,
  ctx: PluginContext<unknown>,
): Promise<unknown> {
  switch (call.method) {
    case "listMeetings":
      return await plugin.listMeetings(ctx, call.range);
    case "getMeeting":
      return await plugin.getMeeting(ctx, call.ref);
    case "listBodies":
      return plugin.listBodies ? await plugin.listBodies(ctx) : [];
    case "tenant":
      return plugin.tenant(ctx.config);
  }
}

/**
 * Runs one request against a plugin inside the sandbox. Errors come back as
 * data, since an exception's details don't survive RPC well.
 *
 * @param plugin The plugin.
 * @param call The request.
 * @param host What the host lends the plugin.
 * @param host.fetch The sandbox's `fetch`, which the host routes through
 *   its polite-fetch gateway.
 * @param host.cache The source's cache, over RPC.
 * @param host.now The host's clock at the call, ISO 8601.
 * @returns The plugin's answer, or the error, with its log lines.
 */
export async function callPlugin(
  plugin: SourcePlugin<unknown>,
  call: PluginCall,
  host: { fetch: typeof fetch; cache: PluginCache; now: string },
): Promise<PluginCallResult> {
  const log: CallLogLine[] = [];
  try {
    if (call.method === "detect") {
      return { ok: true, value: plugin.detect?.(call.url) ?? null, log };
    }
    const check = checkPluginConfig(plugin, call.config);
    if (!check.ok) {
      return {
        ok: false,
        error: "invalid settings",
        issues: check.issues,
        log,
      };
    }
    const started = Date.now();
    const base = Date.parse(host.now);
    const ctx: PluginContext<unknown> = {
      config: check.config,
      fetch: (input, init) => host.fetch(input, init),
      log: collectingLogger(log),
      cache: host.cache,
      now: () => new Date(base + (Date.now() - started)),
    };
    return { ok: true, value: await dispatch(plugin, call, ctx), log };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error),
      log,
    };
  }
}

/**
 * The sandbox's entry module, as source text. It imports the plugin from the
 * `plugin.js` module and this SDK from `@pma/source-sdk`, and exposes the
 * protocol as RPC methods. The host passes the source's cache with each call
 * (an RPC target), and routes `fetch` through its polite-fetch gateway.
 */
export const sandboxEntrySource = `import { WorkerEntrypoint } from "cloudflare:workers";
import plugin from "./plugin.js";
import { callPlugin, checkPluginConfig, describePlugin } from "@pma/source-sdk";

export class PluginEntry extends WorkerEntrypoint {
  describe() {
    return describePlugin(plugin);
  }
  check(config) {
    return checkPluginConfig(plugin, config);
  }
  call(request, now, cache) {
    return callPlugin(plugin, request, {
      fetch: (input, init) => fetch(input, init),
      cache: {
        get: (key) => cache.get(key),
        put: (key, value, options) => cache.put(key, value, options),
        delete: (key) => cache.delete(key),
      },
      now,
    });
  }
}
`;
