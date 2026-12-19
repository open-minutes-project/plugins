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
export const PLUGIN_ID = "legistar";

/** A Legistar client name: the subdomain of `{client}.legistar.com`. */
const clientName = z.string().regex(/^[a-z0-9][a-z0-9-]*$/u, {
  message: "the client name from {client}.legistar.com, in lowercase",
});

export const configSchema = z.strictObject({
  /** Legistar client name, e.g. `oregonmetro` for `oregonmetro.legistar.com`. */
  client: clientName,
  /** The Web API's base, without a trailing slash. */
  apiBase: httpUrl
    .refine((u) => !u.endsWith("/"), { message: "no trailing slash" })
    .default("https://webapi.legistar.com/v1"),
  /** Zone the client's local dates and times are in. */
  timeZone: timeZone.default("America/Los_Angeles"),
});

/** Parsed settings. */
export type LegistarConfig = z.infer<typeof configSchema>;

export type Ctx = PluginContext<LegistarConfig>;

/**
 * The Legistar client a source reads.
 *
 * @param config Settings.
 * @returns e.g. `oregonmetro`.
 */
export function tenantOf(config: LegistarConfig): string {
  return config.client;
}

/**
 * Scheme for a record of this client.
 *
 * @param config Settings.
 * @param kind e.g. `event`.
 * @returns e.g. `legistar:oregonmetro:event`.
 */
export function scheme(config: LegistarConfig, kind: string): string {
  return recordScheme(PLUGIN_ID, tenantOf(config), kind);
}

/**
 * A body's identifiers: its Legistar ID, which is durable, and its name, so a
 * source can be mapped before anyone has looked up the ID.
 *
 * @param config Settings.
 * @param id `BodyId`.
 * @param name `BodyName`.
 * @returns Both identifiers, ID first.
 */
export function bodyIdentifiers(
  config: LegistarConfig,
  id: number,
  name: string,
): ExternalIdentifier[] {
  return [
    { scheme: `${PLUGIN_ID}:body`, value: `${config.client}:${id}` },
    {
      scheme: `${PLUGIN_ID}:body-name`,
      value: `${config.client}:${name.trim()}`,
    },
  ];
}

/**
 * A Web API URL for this client.
 *
 * @param config Settings.
 * @param path Path after the client, starting with `/`.
 * @param query Query parameters, in order. Values are percent-encoded with
 *   `encodeURIComponent`, so spaces become `%20` as OData expects.
 * @returns The absolute URL.
 */
export function apiUrl(
  config: LegistarConfig,
  path: string,
  query: readonly (readonly [string, string])[] = [],
): string {
  const search = query
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const base = `${config.apiBase}/${config.client}${path}`;
  return search === "" ? base : `${base}?${search}`;
}

/**
 * The client's public calendar, the fallback page for a meeting.
 *
 * @param config Settings.
 * @returns e.g. `https://oregonmetro.legistar.com/Calendar.aspx`.
 */
export function calendarUrl(config: LegistarConfig): string {
  return `https://${config.client}.legistar.com/Calendar.aspx`;
}

/**
 * Recognizes a Legistar site or Web API URL.
 *
 * @param pageUrl A URL an admin pasted.
 * @returns `{ client }`, or undefined when it isn't Legistar's.
 */
export function detectClient(pageUrl: string): { client: string } | undefined {
  const { hostname, pathname } = new URL(pageUrl);
  const host = hostname.toLowerCase();
  if (host === "webapi.legistar.com") {
    const client = /^\/v1\/([a-z0-9][a-z0-9-]*)(?:\/|$)/iu.exec(pathname)?.[1];
    return client === undefined ? undefined : { client: client.toLowerCase() };
  }
  const client = /^([a-z0-9][a-z0-9-]*)\.legistar\.com$/u.exec(host)?.[1];
  if (client === undefined || client === "webapi" || client === "www") {
    return undefined;
  }
  return { client };
}
