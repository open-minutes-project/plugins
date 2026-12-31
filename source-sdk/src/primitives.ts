/**
 * Building blocks shared by the record schemas: links, identifiers, times.
 */
import { z } from "zod";

/** A web link a person or the host can follow. Only http(s). */
export const httpUrl = z.url({ protocol: /^https?$/u });

/**
 * A site's origin, such as `https://city.example.gov`: no path and no trailing
 * slash, so a plugin can add paths to it and use its host as the tenant.
 */
export const originUrl = httpUrl.refine(
  (u) => URL.canParse(u) && new URL(u).origin === u,
  { message: "must be an origin, without a path or trailing slash" },
);

/**
 * How a source refers to a record: a scheme and a value (ADR 0002). The host
 * stores these and uses them to find the record again on the next import, so
 * the value must stay the same for the same record across runs.
 *
 * Identifiers are unique across the whole database, so a platform plugin
 * that serves many governments names record schemes with `recordScheme`
 * (`<plugin id>:<tenant>:<kind>`): one town's meeting 123 is not another's.
 * A plugin for one government's own site may use `<plugin id>:<kind>`. Body
 * identifiers are mapped per source, so they need no tenant.
 */
export const externalIdentifier = z.strictObject({
  scheme: z.string().regex(/^[a-z0-9][a-z0-9:._-]*$/u, {
    message: "scheme must be lowercase letters, digits, and : . _ -",
  }),
  value: z.string().trim().min(1),
});
export type ExternalIdentifier = z.infer<typeof externalIdentifier>;

/**
 * A record identifier scheme qualified by tenant, for platform plugins.
 *
 * @param pluginId The plugin's ID, e.g. `diligent-community`.
 * @param tenant The plugin's `tenant(config)`, e.g. a portal's host.
 * @param kind What the value identifies, e.g. `meeting`.
 * @returns e.g. `diligent-community:happyvalleyor.community.highbond.com:meeting`.
 */
export function recordScheme(
  pluginId: string,
  tenant: string,
  kind: string,
): string {
  return `${pluginId}:${tenant.toLowerCase()}:${kind}`;
}

/**
 * Fields specific to one platform or jurisdiction (ADR 0006). The host
 * namespaces them under the plugin ID, so a plugin writes its own keys only.
 */
export const extras = z.record(z.string(), z.json());
export type Extras = z.infer<typeof extras>;

/** A UTC instant in ISO 8601 with a `Z` suffix, e.g. `2026-12-03T17:00:00Z`. */
export const utcInstant = z.iso.datetime({ offset: false });

/** A calendar date, `YYYY-MM-DD`. */
export const isoDate = z.iso.date();

/** An IANA time zone name, e.g. `America/Los_Angeles`. */
export const timeZone = z.string().refine(
  (tz) => {
    try {
      // Throws a RangeError for names the runtime doesn't know.
      return (
        new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions()
          .timeZone !== ""
      );
    } catch {
      return false;
    }
  },
  { message: "not an IANA time zone" },
);

/** Calendar dates to list meetings for, inclusive, in the meeting's zone. */
export const dateRange = z
  .strictObject({ from: isoDate, to: isoDate })
  .refine((r) => r.from <= r.to, { message: "from is after to" });
export type DateRange = z.infer<typeof dateRange>;
