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
export const PLUGIN_ID = "granicus";

/** Hosts Granicus serves view pages from, e.g. `multnomah.granicus.com`. */
const siteHost = /^[a-z0-9-]+\.granicus\.com$/u;

export const configSchema = z.strictObject({
  /** The site's origin, e.g. `https://multnomah.granicus.com`. */
  baseUrl: httpUrl.refine((u) => URL.canParse(u) && new URL(u).origin === u, {
    message: "must be an origin, without a path or trailing slash",
  }),
  /** The view to read: `N` in `ViewPublisher.php?view_id=N`. */
  viewId: z.int().positive(),
  /** Zone the site's dates and times are in. */
  timeZone: timeZone.default("America/Los_Angeles"),
});

/** Parsed settings. */
export type GranicusConfig = z.infer<typeof configSchema>;

export type Ctx = PluginContext<GranicusConfig>;

/**
 * The site a source reads: its host. Clip IDs are unique across a site's
 * views, so the view isn't part of the tenant.
 *
 * @param config Settings.
 * @returns e.g. `multnomah.granicus.com`.
 */
export function tenantOf(config: GranicusConfig): string {
  return new URL(config.baseUrl).hostname.toLowerCase();
}

/**
 * Scheme for a record of this site.
 *
 * @param config Settings.
 * @param kind e.g. `meeting`.
 * @returns e.g. `granicus:multnomah.granicus.com:meeting`.
 */
export function scheme(config: GranicusConfig, kind: string): string {
  return recordScheme(PLUGIN_ID, tenantOf(config), kind);
}

/**
 * The body a source's meetings convened: the view, since its rows name no
 * body of their own.
 *
 * @param config Settings.
 * @returns The body identifier, e.g. `multnomah.granicus.com:view:3`.
 */
export function bodyOf(config: GranicusConfig): ExternalIdentifier {
  return {
    scheme: `${PLUGIN_ID}:body`,
    value: `${tenantOf(config)}:view:${config.viewId}`,
  };
}

/**
 * The view's page, listing every meeting.
 *
 * @param config Settings.
 * @returns The URL.
 */
export function viewUrl(config: GranicusConfig): string {
  return `${config.baseUrl}/ViewPublisher.php?view_id=${config.viewId}`;
}

/**
 * One of the site's pages about a clip.
 *
 * @param config Settings.
 * @param page The page's name, e.g. `MediaPlayer`.
 * @param clipId The clip.
 * @returns The URL.
 */
export function clipUrl(
  config: GranicusConfig,
  page: "GeneratedAgendaViewer" | "MediaPlayer",
  clipId: string,
): string {
  return `${config.baseUrl}/${page}.php?view_id=${config.viewId}&clip_id=${clipId}`;
}

/**
 * Settings for a pasted view page address.
 *
 * @param pageUrl The address.
 * @returns The settings, or undefined when it isn't a Granicus view page.
 */
export function detectView(
  pageUrl: string,
): { baseUrl: string; viewId: number } | undefined {
  const { hostname, pathname, searchParams } = new URL(pageUrl);
  const host = hostname.toLowerCase();
  const viewId = searchParams.get("view_id") ?? "";
  if (
    !siteHost.test(host) ||
    !/^\/ViewPublisher\.php$/iu.test(pathname) ||
    !/^[1-9]\d*$/u.test(viewId)
  ) {
    return undefined;
  }
  return { baseUrl: `https://${host}`, viewId: Number(viewId) };
}
