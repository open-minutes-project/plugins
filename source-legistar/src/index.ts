/**
 * Legistar source plugin. Granicus Legistar hosts agendas, minutes and votes
 * for many US cities, counties and regional governments at
 * `{client}.legistar.com`, and serves the same records from its public Web
 * API at `webapi.legistar.com/v1/{client}`. This reads the API. Read
 * README.md alongside it.
 */
import {
  definePlugin,
  z,
  type AgendaItem,
  type Artifact,
  type MeetingListing,
  type RawPayload,
} from "@pma/source-sdk";

import {
  bodySchema,
  eventItemSchema,
  eventSchema,
  getJson,
  type LegistarEvent,
} from "./api.ts";
import {
  apiUrl,
  bodyIdentifiers,
  calendarUrl,
  configSchema,
  detectClient,
  PLUGIN_ID,
  scheme,
  tenantOf,
  type Ctx,
  type LegistarConfig,
} from "./config.ts";
import {
  attachmentArtifact,
  dateOf,
  eventArtifacts,
  httpOrUndefined,
  inAgendaOrder,
  listedStatus,
  startOf,
  statusOf,
  toAgendaItem,
} from "./meeting.ts";

export { PLUGIN_ID, type LegistarConfig } from "./config.ts";

/** The most rows the Web API returns for one request. */
export const PAGE_SIZE = 1000;

/**
 * The day after a `YYYY-MM-DD` date.
 *
 * @param date The date.
 * @returns The next date.
 */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Lists events with local dates in a range, page by page.
 *
 * @param ctx Context.
 * @param from First date.
 * @param to Last date (inclusive).
 * @returns The events and every page's raw payload.
 */
async function listEvents(
  ctx: Ctx,
  from: string,
  to: string,
): Promise<{ events: LegistarEvent[]; raw: RawPayload[] }> {
  const filter = `EventDate ge datetime'${from}' and EventDate lt datetime'${nextDay(to)}'`;
  const events: LegistarEvent[] = [];
  const raw: RawPayload[] = [];
  for (let skip = 0; ; skip += PAGE_SIZE) {
    const url = apiUrl(ctx.config, "/events", [
      ["$filter", filter],
      ["$orderby", "EventDate,EventId"],
      ["$top", String(PAGE_SIZE)],
      ["$skip", String(skip)],
    ]);
    // oxlint-disable-next-line no-await-in-loop -- each page decides whether to read the next
    const page = await getJson(ctx, url, z.array(eventSchema));
    events.push(...page.data);
    raw.push(page.raw);
    if (page.data.length < PAGE_SIZE) {
      return { events, raw };
    }
  }
}

/**
 * An event's agenda items and their attachments.
 *
 * @param ctx Context.
 * @param id `EventId`.
 * @returns Agenda items, attachment artifacts, and the raw payload.
 */
async function readItems(
  ctx: Ctx,
  id: number,
): Promise<{ items: AgendaItem[]; artifacts: Artifact[]; raw: RawPayload }> {
  const url = apiUrl(ctx.config, `/events/${id}/eventitems`, [
    ["AgendaNote", "1"],
    ["MinutesNote", "1"],
    ["Attachments", "1"],
  ]);
  const { data, raw } = await getJson(ctx, url, z.array(eventItemSchema));
  const items: AgendaItem[] = [];
  const artifacts: Artifact[] = [];
  const seen = new Set<string>();
  for (const entry of inAgendaOrder(data)) {
    const item = toAgendaItem(ctx.config, entry);
    if (item === undefined) {
      continue;
    }
    items.push(item);
    for (const a of entry.EventItemMatterAttachments ?? []) {
      const artifact = attachmentArtifact(a, item.key);
      // A matter on the agenda twice lists its attachments twice.
      if (artifact !== undefined && !seen.has(artifact.url)) {
        seen.add(artifact.url);
        artifacts.push(artifact);
      }
    }
  }
  return { items, artifacts, raw };
}

/** The Legistar plugin. */
export default definePlugin<LegistarConfig>({
  id: PLUGIN_ID,
  version: "1.0.0",
  configSchema,
  tenant: tenantOf,

  async listMeetings(ctx, range) {
    const { config } = ctx;
    const { events, raw } = await listEvents(ctx, range.from, range.to);
    const meetings = events
      .filter((e) => dateOf(e) >= range.from && dateOf(e) <= range.to)
      .map((e): MeetingListing => {
        const listing: MeetingListing = {
          ref: String(e.EventId),
          title: e.EventBodyName,
          start: startOf(e, config.timeZone),
          bodies: bodyIdentifiers(config, e.EventBodyId, e.EventBodyName),
        };
        const status = listedStatus(e);
        if (status !== undefined) {
          listing.status = status;
        }
        return listing;
      });
    ctx.log.info("listed meetings", { count: meetings.length });
    return { meetings, raw };
  },

  detect: detectClient,

  async listBodies(ctx) {
    const { data } = await getJson(
      ctx,
      apiUrl(ctx.config, "/bodies"),
      z.array(bodySchema),
    );
    return data
      .filter((b) => b.BodyActiveFlag !== 0)
      .map((b) => ({
        identifier: bodyIdentifiers(ctx.config, b.BodyId, b.BodyName)[0]!,
        name: b.BodyName,
      }));
  },

  async getMeeting(ctx, ref) {
    const { config } = ctx;
    if (!/^\d+$/u.test(ref)) {
      throw new TypeError(`not a Legistar event ID: "${ref}"`);
    }
    const event = await getJson(
      ctx,
      apiUrl(config, `/events/${ref}`),
      eventSchema,
    );
    const e = event.data;
    const items = await readItems(ctx, e.EventId);
    const location = e.EventLocation?.trim();
    const closed = /\bexecutive session\b/iu.test(e.EventBodyName);
    return {
      meeting: {
        ref,
        identifiers: [{ scheme: scheme(config, "event"), value: ref }],
        bodies: bodyIdentifiers(config, e.EventBodyId, e.EventBodyName),
        title: e.EventBodyName,
        status: statusOf(e),
        start: startOf(e, config.timeZone),
        timeZone: config.timeZone,
        ...(location ? { location } : {}),
        closed,
        sourceUrl: httpOrUndefined(e.EventInSiteURL) ?? calendarUrl(config),
        agendaItems: items.items,
        artifacts: [...eventArtifacts(e), ...items.artifacts],
        ...(e.EventComment?.trim()
          ? { extras: { comment: e.EventComment.trim() } }
          : {}),
      },
      raw: [event.raw, items.raw],
    };
  },
});
