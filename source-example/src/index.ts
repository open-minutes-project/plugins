/**
 * Example source plugin, for a made-up JSON meetings API. It's the template
 * for real plugins: read README.md alongside it.
 *
 * The API it reads:
 *
 * - `GET {baseUrl}/api/meetings?from=YYYY-MM-DD&to=YYYY-MM-DD` lists meetings.
 * - `GET {baseUrl}/api/meetings/{id}` returns one meeting with its agenda and
 *   documents.
 */
import {
  definePlugin,
  fetchJson,
  httpUrl,
  recordScheme,
  timeZone,
  z,
  zonedToUtc,
  type AgendaItem,
  type Artifact,
  type ExternalIdentifier,
  type MeetingStatus,
} from "@pma/source-sdk";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "example";

/** Per-source settings an admin enters. */
const configSchema = z.strictObject({
  /** Where the API lives, without a trailing slash. */
  baseUrl: httpUrl.refine((u) => !u.endsWith("/"), {
    message: "no trailing slash",
  }),
  /** Zone the API's local times are in. */
  timeZone: timeZone.default("America/Los_Angeles"),
  /** Only list meetings of these body codes. All bodies if absent. */
  bodies: z.array(z.string().min(1)).min(1).optional(),
});

/** Parsed settings. */
export type ExampleConfig = z.infer<typeof configSchema>;

// The source's own shapes. Parsing responses with a schema means a changed
// API fails loudly instead of importing nothing.

const localDate = z.iso.date();
const localTime = z.string().regex(/^\d{2}:\d{2}$/u);

const apiListing = z.object({
  meetings: z.array(
    z.object({
      id: z.int(),
      title: z.string(),
      date: localDate,
      time: localTime,
      status: z.enum(["scheduled", "cancelled", "rescheduled"]),
      bodies: z.array(z.string()).min(1),
    }),
  ),
});

const apiDocument = z.object({
  kind: z.enum(["agenda", "packet", "minutes", "video", "attachment"]),
  title: z.string(),
  url: z.url(),
  draft: z.boolean().optional(),
});

const apiMeeting = z.object({
  id: z.int(),
  title: z.string(),
  date: localDate,
  time: localTime,
  endTime: localTime.nullable(),
  location: z.string().nullable(),
  status: z.enum(["scheduled", "cancelled", "rescheduled"]),
  movedTo: z.int().nullable(),
  bodies: z.array(z.string()).min(1),
  executiveSession: z.object({ authority: z.string() }).nullable(),
  url: z.url(),
  agenda: z.array(
    z.object({
      id: z.int(),
      number: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      fileNumber: z.string().nullable(),
      attachments: z.array(apiDocument),
    }),
  ),
  documents: z.array(apiDocument),
});

/**
 * Identifier for one of the source's bodies. Each source's configuration maps
 * these to bodies in the app.
 *
 * @param code The API's body code, e.g. `"council"`.
 * @returns The external identifier.
 */
function bodyId(code: string): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:body`, value: code };
}

/**
 * Scheme for one of the API's records, qualified by its host.
 *
 * @param config The source settings.
 * @param kind e.g. `meeting`.
 * @returns e.g. `example:meetings.example.gov:meeting`.
 */
function scheme(config: ExampleConfig, kind: string): string {
  return recordScheme(PLUGIN_ID, new URL(config.baseUrl).host, kind);
}

/**
 * Normalizes the API's document to an artifact.
 *
 * @param doc The API document.
 * @param agendaItemKey The agenda item it's attached to, if any.
 * @returns The artifact.
 */
function toArtifact(
  doc: z.infer<typeof apiDocument>,
  agendaItemKey?: string,
): Artifact {
  const artifact: Artifact = {
    type: doc.kind,
    title: doc.title,
    url: doc.url,
  };
  if (agendaItemKey !== undefined) {
    artifact.agendaItemKey = agendaItemKey;
  }
  if (doc.kind === "minutes") {
    artifact.stage = doc.draft === true ? "draft" : "approved";
  }
  return artifact;
}

/**
 * Normalizes the API's agenda entry.
 *
 * @param config The source settings.
 * @param item The API agenda entry.
 * @returns The agenda item. Its key is the API's item ID.
 */
function toAgendaItem(
  config: ExampleConfig,
  item: z.infer<typeof apiMeeting>["agenda"][number],
): AgendaItem {
  return {
    key: String(item.id),
    identifiers: [
      { scheme: scheme(config, "agenda-item"), value: String(item.id) },
    ],
    order: item.number,
    title: item.title,
    ...(item.description === null ? {} : { description: item.description }),
    // Only link a matter when the source gives a durable reference.
    ...(item.fileNumber === null
      ? {}
      : {
          matter: {
            identifiers: [
              { scheme: scheme(config, "file"), value: item.fileNumber },
            ],
          },
        }),
  };
}

/**
 * Meeting status per ADR 0003: `held` only when a record proves it, never
 * because the date has passed.
 *
 * @param m The API meeting.
 * @returns The normalized status.
 */
function toStatus(m: z.infer<typeof apiMeeting>): MeetingStatus {
  if (m.status !== "scheduled") {
    return m.status;
  }
  const proof = m.documents.some(
    (d) => d.kind === "minutes" || d.kind === "video",
  );
  return proof ? "held" : "scheduled";
}

/** The example plugin. */
export default definePlugin<ExampleConfig>({
  id: PLUGIN_ID,
  version: "1.0.0",
  configSchema,
  // The API's host. Many governments could run this API, so record schemes
  // carry it (`recordScheme`); body codes are mapped per source and don't.
  tenant: (config) => new URL(config.baseUrl).host.toLowerCase(),

  async listMeetings(ctx, range) {
    const { baseUrl, bodies } = ctx.config;
    const url = `${baseUrl}/api/meetings?from=${range.from}&to=${range.to}`;
    const { data, raw } = await fetchJson(ctx, url);
    const listing = apiListing.parse(data);
    const meetings = listing.meetings
      .filter(
        (m) => bodies === undefined || m.bodies.some((b) => bodies.includes(b)),
      )
      .map((m) => ({
        ref: String(m.id),
        title: m.title,
        start: zonedToUtc(`${m.date}T${m.time}`, ctx.config.timeZone),
        status: m.status,
      }));
    ctx.log.info("listed meetings", { count: meetings.length });
    return { meetings, raw: [raw] };
  },

  async getMeeting(ctx, ref) {
    const { baseUrl, timeZone: zone } = ctx.config;
    const { data, raw } = await fetchJson(
      ctx,
      `${baseUrl}/api/meetings/${ref}`,
    );
    const m = apiMeeting.parse(data);

    const agendaItems = m.agenda.map((item) => toAgendaItem(ctx.config, item));
    const artifacts = [
      ...m.documents.map((d) => toArtifact(d)),
      ...m.agenda.flatMap((item) =>
        item.attachments.map((d) => toArtifact(d, String(item.id))),
      ),
    ];

    return {
      meeting: {
        ref,
        identifiers: [
          { scheme: scheme(ctx.config, "meeting"), value: String(m.id) },
        ],
        bodies: m.bodies.map((code) => bodyId(code)),
        title: m.title,
        status: toStatus(m),
        ...(m.movedTo === null ? {} : { rescheduledTo: String(m.movedTo) }),
        start: zonedToUtc(`${m.date}T${m.time}`, zone),
        ...(m.endTime === null
          ? {}
          : { end: zonedToUtc(`${m.date}T${m.endTime}`, zone) }),
        timeZone: zone,
        ...(m.location === null ? {} : { location: m.location }),
        closed: m.executiveSession !== null,
        ...(m.executiveSession === null
          ? {}
          : { closedAuthority: m.executiveSession.authority }),
        sourceUrl: m.url,
        agendaItems,
        artifacts,
      },
      raw: [raw],
    };
  },
});
