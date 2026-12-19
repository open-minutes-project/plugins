/**
 * PrimeGov source plugin. PrimeGov (Granicus) hosts public meeting portals at
 * `{government}.primegov.com/public/portal`. The portal's own pages read a
 * small JSON API, which this plugin reads too. Read README.md alongside it.
 */
import {
  definePlugin,
  type MeetingListing,
  type RawPayload,
} from "@pma/source-sdk";

import {
  listCommittees,
  listUpcoming,
  listYear,
  type PrimeGovMeeting,
} from "./api.ts";
import {
  bodyOf,
  configSchema,
  PLUGIN_ID,
  portalHost,
  tenantOf,
  type PrimeGovConfig,
} from "./config.ts";
import { buildMeeting, isCancelled, startOf } from "./meeting.ts";
import { formatRef, parseRef } from "./ref.ts";

export { PLUGIN_ID, type PrimeGovConfig } from "./config.ts";

/**
 * Calendar years a date range spans.
 *
 * @param from First date, `YYYY-MM-DD`.
 * @param to Last date, `YYYY-MM-DD`.
 * @returns Each year, in order.
 */
function yearsOf(from: string, to: string): number[] {
  const years: number[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    years.push(y);
  }
  return years;
}

/** The PrimeGov plugin. */
export default definePlugin<PrimeGovConfig>({
  id: PLUGIN_ID,
  version: "1.0.0",
  configSchema,
  tenant: tenantOf,

  async listMeetings(ctx, range) {
    const { config } = ctx;
    const raw: RawPayload[] = [];
    const byId = new Map<number, PrimeGovMeeting>();
    const lists = [];
    for (const year of yearsOf(range.from, range.to)) {
      // oxlint-disable-next-line no-await-in-loop -- one host, requests spaced anyway
      lists.push(await listYear(ctx, year));
    }
    lists.push(await listUpcoming(ctx));
    for (const list of lists) {
      raw.push(list.raw);
      for (const m of list.meetings) {
        byId.set(m.id, m);
      }
    }
    const meetings = [...byId.values()]
      .filter((m) => {
        const date = m.dateTime.slice(0, 10);
        return date >= range.from && date <= range.to;
      })
      .toSorted((a, b) => a.dateTime.localeCompare(b.dateTime) || a.id - b.id)
      .map((m) => {
        const listing: MeetingListing = {
          ref: formatRef({ year: Number(m.dateTime.slice(0, 4)), id: m.id }),
          title: m.title.trim(),
          start: startOf(m, config.timeZone),
          bodies: [bodyOf(config, m.committeeId)],
        };
        if (isCancelled(m)) {
          listing.status = "cancelled";
        }
        return listing;
      });
    ctx.log.info("listed meetings", { count: meetings.length });
    return { meetings, raw };
  },

  detect(pageUrl) {
    const { origin, hostname } = new URL(pageUrl);
    return portalHost.test(hostname.toLowerCase())
      ? { baseUrl: origin }
      : undefined;
  },

  async listBodies(ctx) {
    const committees = await listCommittees(ctx);
    return committees.map((c) => ({
      identifier: bodyOf(ctx.config, c.id),
      name: c.name.trim(),
    }));
  },

  async getMeeting(ctx, ref) {
    const { year, id } = parseRef(ref);
    const archived = await listYear(ctx, year);
    let found = archived.meetings.find((m) => m.id === id);
    const raw: RawPayload[] = [archived.raw];
    if (found === undefined) {
      const upcoming = await listUpcoming(ctx);
      raw.push(upcoming.raw);
      found = upcoming.meetings.find((m) => m.id === id);
    }
    if (found === undefined) {
      throw new Error(`meeting ${id} is not listed for ${year}`);
    }
    const built = await buildMeeting(ctx, ref, found);
    return { meeting: built.meeting, raw: [...raw, ...built.raw] };
  },
});
