/**
 * In-memory stand-ins for host services, and output comparison, for tests.
 */
import type { LogFields, PluginCache, PluginLogger } from "../plugin.ts";

/** A log line the plugin wrote. */
export interface LogLine {
  level: "debug" | "info" | "warn" | "error";
  message: string;
  fields?: LogFields;
}

/**
 * Serializes a value as JSON with object keys sorted, so two outputs that
 * differ only in key order compare equal.
 *
 * @param value Any JSON-compatible value.
 * @returns Indented, key-sorted JSON.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, v: unknown) => {
      if (v === null || typeof v !== "object" || Array.isArray(v)) {
        return v;
      }
      return Object.fromEntries(
        Object.entries(v).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    },
    2,
  );
}

/**
 * An in-memory cache, for tests.
 *
 * @returns A fresh, empty cache.
 */
export function createMemoryCache(): PluginCache {
  const store = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(store.get(key)),
    put: (key, value) => {
      store.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
  };
}

/**
 * A logger that keeps lines in an array, for tests.
 *
 * @param lines The array to append to.
 * @returns The logger.
 */
export function createMemoryLogger(lines: LogLine[]): PluginLogger {
  const at =
    (level: LogLine["level"]) =>
    (message: string, fields?: LogFields): void => {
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
