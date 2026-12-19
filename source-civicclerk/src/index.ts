/**
 * CivicClerk source plugin. Reads the public API behind a CivicClerk portal
 * such as `https://oregoncityor.portal.civicclerk.com`: each event (meeting)
 * with its published agenda, packet, minutes and other files, and its
 * recording link. Refs are event IDs. See README.md.
 */
import {
  definePlugin,
  fetchJson,
  type BodyListing,
  type DateRange,
  type PluginContext,
} from "@pma/source-sdk";

import { apiCategories, localStart, queryEvents } from "./api.ts";
import {
  apiBase,
  categoryBody,
  configSchema,
  PLUGIN_ID,
  tenantOf,
  type CivicClerkConfig,
} from "./config.ts";
import { eventListing, eventMeeting, isEmpty } from "./events.ts";

export { PLUGIN_ID } from "./config.ts";
export type { CivicClerkConfig } from "./config.ts";

const portalHost = /^([a-z0-9]+)\.(?:portal|api)\.civicclerk\.com$/iu;

/**
 * The day after a `YYYY-MM-DD` date.
 *
 * @param date A date.
 * @returns The next date.
 */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Today's date in the source's zone.
 *
 * @param ctx Plugin context.
 * @returns `YYYY-MM-DD`.
 */
function today(ctx: PluginContext<CivicClerkConfig>): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ctx.config.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ctx.now());
}

/**
 * The account's event categories, one per body.
 *
 * @param ctx Plugin context.
 * @returns One listing per category, by name.
 */
async function listBodies(
  ctx: PluginContext<CivicClerkConfig>,
): Promise<BodyListing[]> {
  const { data } = await fetchJson(
    ctx,
    `${apiBase(ctx.config)}/EventCategories`,
  );
  return apiCategories
    .parse(data)
    .value.filter((c) => c.isPublic === undefined || Boolean(c.isPublic))
    .map((c) => ({
      identifier: categoryBody(c.id),
      name: c.categoryDesc.trim(),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The CivicClerk plugin. */
export default definePlugin<CivicClerkConfig>({
  id: PLUGIN_ID,
  version: "1.0.0",
  configSchema,
  tenant: tenantOf,

  async listMeetings(ctx, range: DateRange) {
    // Times are local, so local dates compare directly.
    const filter = `startDateTime ge ${range.from} and startDateTime lt ${nextDay(range.to)}`;
    const { events, raw } = await queryEvents(ctx, filter);
    const { categories } = ctx.config;
    const now = today(ctx);
    const meetings = events
      .filter((e) => categories?.includes(e.eventCategoryId) ?? true)
      .filter((e) => {
        const date = localStart(e).slice(0, 10);
        // A past event with nothing published is a placeholder the clerk
        // left behind (often beside the real one), not a meeting record.
        return (
          date >= range.from && date <= range.to && !(date < now && isEmpty(e))
        );
      })
      .map((e) => eventListing(ctx.config, e));
    ctx.log.info("listed meetings", { count: meetings.length });
    return { meetings, raw };
  },

  async getMeeting(ctx, ref) {
    if (!/^\d+$/u.test(ref)) {
      throw new Error(`not a CivicClerk event ref: "${ref}"`);
    }
    const { events, raw } = await queryEvents(ctx, `id eq ${ref}`);
    const event = events.find((e) => String(e.id) === ref);
    if (event === undefined) {
      throw new Error(`event ${ref} not found`);
    }
    return { meeting: eventMeeting(ctx.config, event), raw };
  },

  detect(url) {
    const match = portalHost.exec(new URL(url).hostname);
    return match?.[1] === undefined
      ? undefined
      : { tenant: match[1].toLowerCase() };
  },

  listBodies,
});
