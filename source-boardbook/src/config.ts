/**
 * The plugin's settings, and the URLs and body codes derived from them.
 */
import {
  httpUrl,
  recordScheme,
  timeZone,
  z,
  type ExternalIdentifier,
  type PluginContext,
} from "@pma/source-sdk";

import type { BoardBookFile } from "./pages.ts";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "boardbook";

export const configSchema = z.strictObject({
  /** BoardBook organization number, from `/Public/Organization/{org}`. */
  organization: z.int().positive(),
  /** BoardBook's host, without a trailing slash. */
  baseUrl: httpUrl
    .refine((u) => !u.endsWith("/"), { message: "no trailing slash" })
    .default("https://meetings.boardbook.org"),
  /** Zone the organization's local times are in. */
  timeZone: timeZone.default("America/Los_Angeles"),
  /**
   * Routes meetings to bodies by title, for bodies BoardBook files under the
   * board (e.g. a budget committee). First match wins. Unmatched meetings go
   * to the board, or to their committee.
   */
  bodyRules: z
    .array(
      z.strictObject({
        titleIncludes: z.string().min(1),
        bodies: z.array(z.string().min(1)).min(1),
      }),
    )
    .optional(),
  /** Find recordings on this YouTube channel. */
  youtube: z
    .strictObject({
      channelId: z.string().regex(/^UC[\w-]{22}$/u),
      /** Text every recording's title contains. */
      titleIncludes: z.string().min(1).default("Board Meeting"),
      /**
       * Only look for meetings this many days old or newer: the channel feed
       * holds the 15 newest uploads, so older recordings won't be in it.
       */
      lookbackDays: z.int().positive().default(60),
    })
    .optional(),
});

/** Parsed settings. */
export type BoardBookConfig = z.infer<typeof configSchema>;

export type Ctx = PluginContext<BoardBookConfig>;

/**
 * The BoardBook organization a source reads: its number.
 *
 * @param config Settings.
 * @returns e.g. `1564`.
 */
export function tenantOf(config: BoardBookConfig): string {
  return String(config.organization);
}

/**
 * Scheme for a record of this organization.
 *
 * @param config Settings.
 * @param kind e.g. `meeting`.
 * @returns e.g. `boardbook:1564:meeting`.
 */
export function scheme(config: BoardBookConfig, kind: string): string {
  return recordScheme(PLUGIN_ID, tenantOf(config), kind);
}

/**
 * The board's or a committee's body code: the organization number, plus
 * `:unit:{n}` for a committee.
 *
 * @param config Settings.
 * @param unit Committee number, or null for the board.
 * @returns The body code.
 */
export function unitBody(config: BoardBookConfig, unit: string | null): string {
  const org = String(config.organization);
  return unit === null ? org : `${org}:unit:${unit}`;
}

/**
 * The bodies a meeting convened, applying `bodyRules` to its title.
 *
 * @param config Settings.
 * @param title The meeting title.
 * @param unit Committee number, or null.
 * @returns Body identifiers.
 */
export function bodiesFor(
  config: BoardBookConfig,
  title: string,
  unit: string | null,
): ExternalIdentifier[] {
  const lower = title.toLowerCase();
  const rule = config.bodyRules?.find((r) =>
    lower.includes(r.titleIncludes.toLowerCase()),
  );
  const codes = rule?.bodies ?? [unitBody(config, unit)];
  return codes.map((value) => ({ scheme: `${PLUGIN_ID}:body`, value }));
}

/**
 * Builds a URL on the BoardBook host.
 *
 * @param config Settings.
 * @param path Path with `{org}` standing for the organization number.
 * @returns The absolute URL.
 */
export function url(config: BoardBookConfig, path: string): string {
  return `${config.baseUrl}${path.replaceAll("{org}", String(config.organization))}`;
}

/**
 * A file's PDF download. BoardBook converts Word files to PDF here too.
 *
 * @param config Settings.
 * @param file The file.
 * @returns Its URL.
 */
export function fileUrl(config: BoardBookConfig, file: BoardBookFile): string {
  return url(config, `/Documents/DownloadPDF/${file.id}?org={org}`);
}
