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
 * The body a meeting convened: the board, or its committee. Meetings the
 * board files under itself for another body (such as a budget committee) are
 * routed by the source's title rules on the host.
 *
 * @param config Settings.
 * @param unit Committee number, or null.
 * @returns Body identifiers.
 */
export function bodiesFor(
  config: BoardBookConfig,
  unit: string | null,
): ExternalIdentifier[] {
  return [{ scheme: `${PLUGIN_ID}:body`, value: unitBody(config, unit) }];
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
