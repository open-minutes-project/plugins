/**
 * The plugin's settings, and the URLs and identifiers derived from them.
 */
import {
  httpUrl,
  recordScheme,
  timeZone,
  z,
  type ExternalIdentifier,
  type PluginContext,
} from "@pma/source-sdk";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "primegov";

/** Hosts PrimeGov serves public portals from, e.g. `gresham.primegov.com`. */
export const portalHost = /^[a-z0-9-]+\.primegov\.com$/u;

export const configSchema = z.strictObject({
  /** The portal's origin, e.g. `https://gresham.primegov.com`. */
  baseUrl: httpUrl.refine((u) => !u.endsWith("/"), {
    message: "no trailing slash",
  }),
  /** Zone the portal's local times are in. */
  timeZone: timeZone.default("America/Los_Angeles"),
});

/** Parsed settings. */
export type PrimeGovConfig = z.infer<typeof configSchema>;

export type Ctx = PluginContext<PrimeGovConfig>;

/**
 * The portal a source reads: its host.
 *
 * @param config Settings.
 * @returns e.g. `gresham.primegov.com`.
 */
export function tenantOf(config: PrimeGovConfig): string {
  return new URL(config.baseUrl).hostname.toLowerCase();
}

/**
 * Scheme for a record of this portal.
 *
 * @param config Settings.
 * @param kind e.g. `meeting`.
 * @returns e.g. `primegov:gresham.primegov.com:meeting`.
 */
export function scheme(config: PrimeGovConfig, kind: string): string {
  return recordScheme(PLUGIN_ID, tenantOf(config), kind);
}

/**
 * The body a meeting convened: the portal's committee.
 *
 * @param config Settings.
 * @param committeeId PrimeGov committee ID.
 * @returns The body identifier, e.g. `gresham.primegov.com:committee:1`.
 */
export function bodyOf(
  config: PrimeGovConfig,
  committeeId: number,
): ExternalIdentifier {
  return {
    scheme: `${PLUGIN_ID}:body`,
    value: `${tenantOf(config)}:committee:${committeeId}`,
  };
}

/**
 * Builds a URL on the portal.
 *
 * @param config Settings.
 * @param path Path and query, starting with `/`.
 * @returns The absolute URL.
 */
export function url(config: PrimeGovConfig, path: string): string {
  return `${config.baseUrl}${path}`;
}
