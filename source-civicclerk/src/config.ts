/**
 * Settings for one CivicClerk source, and the URLs and identifiers derived
 * from them.
 */
import {
  recordScheme,
  timeZone,
  z,
  type ExternalIdentifier,
} from "@pma/source-sdk";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "civicclerk";

/** Per-source settings an admin enters. */
export const configSchema = z.strictObject({
  /**
   * The CivicClerk account, the first label of the portal's host: `oregoncityor`
   * for `https://oregoncityor.portal.civicclerk.com`.
   */
  tenant: z.string().regex(/^[a-z0-9]+$/u, {
    message: "use the portal host's first label, e.g. oregoncityor",
  }),
  /** Zone of the portal's local times. */
  timeZone: timeZone.default("America/Los_Angeles"),
  /**
   * Event category IDs (one per body) to list. Leave out to list every
   * category; the source's body mappings then decide which are imported.
   */
  categories: z.array(z.int().positive()).min(1).optional(),
});

/** Parsed settings. */
export type CivicClerkConfig = z.infer<typeof configSchema>;

/**
 * The account a source reads.
 *
 * @param config Settings.
 * @returns The tenant, e.g. `oregoncityor`.
 */
export function tenantOf(config: Pick<CivicClerkConfig, "tenant">): string {
  return config.tenant;
}

/**
 * Base URL of the account's public API.
 *
 * @param config Settings.
 * @returns e.g. `https://oregoncityor.api.civicclerk.com/v1`.
 */
export function apiBase(config: Pick<CivicClerkConfig, "tenant">): string {
  return `https://${config.tenant}.api.civicclerk.com/v1`;
}

/**
 * Origin of the account's public portal.
 *
 * @param config Settings.
 * @returns e.g. `https://oregoncityor.portal.civicclerk.com`.
 */
export function portalBase(config: Pick<CivicClerkConfig, "tenant">): string {
  return `https://${config.tenant}.portal.civicclerk.com`;
}

/**
 * Scheme for a record in this account; event IDs repeat across accounts.
 *
 * @param config Settings.
 * @param kind e.g. `event`.
 * @returns The scheme.
 */
export function scheme(
  config: Pick<CivicClerkConfig, "tenant">,
  kind: string,
): string {
  return recordScheme(PLUGIN_ID, tenantOf(config), kind);
}

/**
 * Identifier for a body by its event category. The source's configuration
 * maps these to bodies in the app.
 *
 * @param categoryId The event's `eventCategoryId`.
 * @returns The external identifier.
 */
export function categoryBody(categoryId: number): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:category`, value: String(categoryId) };
}
