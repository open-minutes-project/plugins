/**
 * Settings for one Diligent Community source, and identifiers shared by both
 * import paths.
 */
import {
  httpUrl,
  recordScheme,
  timeZone,
  z,
  type ExternalIdentifier,
} from "@pma/source-sdk";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "diligent-community";

const localTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, {
  message: "use 24-hour HH:MM",
});

/** One Document Library folder of one body's files. */
const libraryFolder = z.strictObject({
  /**
   * Folder path from the library root, folder titles joined with `/`, e.g.
   * `2024/City Council`.
   */
  path: z
    .string()
    .trim()
    .min(1)
    .refine((p) => !p.startsWith("/") && !p.endsWith("/"), {
      message: "no leading or trailing slash",
    }),
  /**
   * The portal meeting type ID of the body these files belong to, so library
   * meetings carry the same body identifier as portal meetings.
   */
  meetingType: z.int().positive(),
  /**
   * Local start time to record for each meeting, since file names carry only
   * a date. `default` applies to sessions without their own entry.
   */
  times: z
    .strictObject({
      default: localTime,
      work: localTime.optional(),
      regular: localTime.optional(),
      special: localTime.optional(),
    })
    .optional(),
  /** File titles to skip because they aren't meeting records. */
  ignore: z.array(z.string().min(1)).optional(),
});

/** Per-source settings an admin enters. */
export const configSchema = z
  .strictObject({
    /** The portal's origin, e.g. `https://happyvalleyor.community.highbond.com`. */
    baseUrl: httpUrl.refine((u) => !u.endsWith("/"), {
      message: "no trailing slash",
    }),
    /** Zone of the portal's local times. */
    timeZone: timeZone.default("America/Los_Angeles"),
    /**
     * Portal meetings: the meeting type IDs (one per body) to import. Leave
     * out to read only the Document Library.
     */
    meetingTypes: z.array(z.int().positive()).min(1).optional(),
    /**
     * Document Library: the folders of flat PDFs to turn into meetings. Leave
     * out to read only portal meetings.
     */
    library: z.array(libraryFolder).min(1).optional(),
  })
  .refine((c) => c.meetingTypes !== undefined || c.library !== undefined, {
    message: "set meetingTypes, library, or both",
  });

/** Parsed settings. */
export type DiligentConfig = z.infer<typeof configSchema>;

/** One configured Document Library folder. */
export type LibraryFolderConfig = z.infer<typeof libraryFolder>;

/**
 * The portal a source reads, by host, e.g.
 * `happyvalleyor.community.highbond.com`.
 *
 * @param config Settings.
 * @returns The tenant.
 */
export function tenantOf(config: Pick<DiligentConfig, "baseUrl">): string {
  return new URL(config.baseUrl).host.toLowerCase();
}

/**
 * Scheme for a record in this portal; portal IDs repeat across portals.
 *
 * @param config Settings.
 * @param kind e.g. `meeting`.
 * @returns The scheme.
 */
export function scheme(
  config: Pick<DiligentConfig, "baseUrl">,
  kind: string,
): string {
  return recordScheme(PLUGIN_ID, tenantOf(config), kind);
}

/**
 * Identifier for a body by its portal meeting type. The source's
 * configuration maps these to bodies in the app.
 *
 * @param meetingTypeId The portal's `MeetingTypeId`.
 * @returns The external identifier.
 */
export function meetingTypeBody(meetingTypeId: number): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:meeting-type`, value: String(meetingTypeId) };
}

/**
 * Identifier for a body known only by name, such as the other party to a
 * joint session in a Document Library file name.
 *
 * @param name The body's name as written.
 * @returns The external identifier.
 */
export function namedBody(name: string): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:body-name`, value: name };
}

/**
 * URL of a portal document by numeric ID or GUID, in the form the portal
 * links to: numeric IDs with a trailing slash (without one the portal
 * redirects), GUIDs without.
 *
 * @param baseUrl The portal's base URL.
 * @param id The document's numeric ID or GUID.
 * @returns The absolute URL.
 */
export function documentUrl(baseUrl: string, id: string | number): string {
  return /^\d+$/u.test(String(id))
    ? `${baseUrl}/document/${id}/`
    : `${baseUrl}/document/${id}`;
}
