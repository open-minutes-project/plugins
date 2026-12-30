/**
 * The public CivicClerk API the portal reads (`/v1/Events`, an OData
 * service), its response schemas, and the requests the plugin makes.
 */
import {
  fetchJson,
  z,
  type PluginContext,
  type RawPayload,
} from "@pma/source-sdk";

import { apiBase, type CivicClerkConfig } from "./config.ts";

/**
 * A local wall-clock time. The API writes local times with a `Z` suffix
 * (a 7 PM meeting is `2026-12-02T19:00:00Z`), so the suffix is ignored.
 */
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?$/u);

/** One published document of an event. */
export const apiFile = z.object({
  fileId: z.int(),
  /** e.g. `Agenda`, `Agenda Packet`, `Minutes`, `Written Public Testimony`. */
  type: z.string(),
  name: z.string().nullable(),
  /** Storage path, e.g. `stream/OREGONCITYOR/<guid>.pdf`. */
  url: z.string().nullable().optional(),
  sort: z.int().nullable().optional(),
});
export type ApiFile = z.infer<typeof apiFile>;

const apiLocation = z.object({
  address1: z.string().nullable().optional(),
  address2: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  state: z.string().nullable().optional(),
  zipCode: z.string().nullable().optional(),
});

/** One event (meeting) as `/v1/Events` returns it. */
export const apiEvent = z.object({
  id: z.int(),
  eventName: z.string().min(1),
  eventDescription: z.string().nullable().optional(),
  startDateTime: localDateTime,
  eventCategoryId: z.int(),
  categoryName: z.string().nullable().optional(),
  agendaId: z.int().nullable().optional(),
  agendaName: z.string().nullable().optional(),
  externalMediaUrl: z.string().nullable().optional(),
  youtubeVideoId: z.string().nullable().optional(),
  eventLocation: apiLocation.nullable().optional(),
  publishedFiles: z.array(apiFile).nullable().optional(),
});
export type ApiEvent = z.infer<typeof apiEvent>;

const eventsPage = z.object({
  value: z.array(apiEvent),
  "@odata.nextLink": z.string().optional(),
});

/** `/v1/EventCategories`: one category per body. */
export const apiCategories = z.object({
  value: z.array(
    z.object({
      id: z.int(),
      categoryDesc: z.string().min(1),
      isPublic: z.union([z.int(), z.boolean()]).optional(),
    }),
  ),
});

/** Pages followed at most, so a looping `nextLink` can't run forever. */
const maxPages = 50;

/**
 * URL of an `/Events` query.
 *
 * @param config Settings.
 * @param filter An OData `$filter` expression.
 * @returns The URL, ordered by start.
 */
export function eventsUrl(
  config: Pick<CivicClerkConfig, "tenant">,
  filter: string,
): string {
  return `${apiBase(config)}/Events?$filter=${encodeURIComponent(filter)}&$orderby=startDateTime`;
}

/**
 * Reads every page of an `/Events` query.
 *
 * @param ctx Plugin context.
 * @param filter An OData `$filter` expression.
 * @returns The events and each page's raw payload.
 */
export async function queryEvents(
  ctx: PluginContext<CivicClerkConfig>,
  filter: string,
): Promise<{ events: ApiEvent[]; raw: RawPayload[] }> {
  const base = apiBase(ctx.config);
  const events: ApiEvent[] = [];
  const raw: RawPayload[] = [];
  let url: string | undefined = eventsUrl(ctx.config, filter);
  for (let page = 0; url !== undefined && page < maxPages; page += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each page names the next
    const response = await fetchJson(ctx, url);
    const parsed = eventsPage.parse(response.data);
    events.push(...parsed.value);
    raw.push(response.raw);
    const next = parsed["@odata.nextLink"];
    if (next !== undefined && !next.startsWith(`${base}/`)) {
      throw new Error(`unexpected nextLink: "${next}"`);
    }
    url = next;
  }
  if (url !== undefined) {
    ctx.log.warn("stopped before the last page of events", {
      pages: maxPages,
      events: events.length,
    });
  }
  return { events, raw };
}

/**
 * The local start of an event, without the API's misleading `Z`.
 *
 * @param event The event.
 * @returns Local `YYYY-MM-DDTHH:MM`.
 */
export function localStart(event: Pick<ApiEvent, "startDateTime">): string {
  return event.startDateTime.slice(0, 16);
}

/**
 * Download URL of a published file, the one the portal's viewer reads.
 *
 * @param config Settings.
 * @param fileId The file's `fileId`.
 * @returns The absolute URL.
 */
export function fileUrl(
  config: Pick<CivicClerkConfig, "tenant">,
  fileId: number,
): string {
  return `${apiBase(config)}/Meetings/GetMeetingFileStream(fileId=${fileId},plainText=false)`;
}
