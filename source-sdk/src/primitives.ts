/**
 * Building blocks shared by the record schemas: links, identifiers, times.
 */
import { z } from "zod";

/** A web link a person or the host can follow. Only http(s). */
export const httpUrl = z.url({ protocol: /^https?$/u });

/**
 * How a source refers to a record: a scheme and a value (ADR 0002). The host
 * stores these and uses them to find the record again on the next import, so
 * the value must stay the same for the same record across runs.
 *
 * Name schemes `<plugin id>:<kind>`, e.g. `clackamas-county:meeting-path`, unless
 * the scheme is shared with other sources (an OCD ID, a Legistar `EventId`).
 */
export const externalIdentifier = z.strictObject({
  scheme: z.string().regex(/^[a-z0-9][a-z0-9:._-]*$/u, {
    message: "scheme must be lowercase letters, digits, and : . _ -",
  }),
  value: z.string().trim().min(1),
});
export type ExternalIdentifier = z.infer<typeof externalIdentifier>;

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
