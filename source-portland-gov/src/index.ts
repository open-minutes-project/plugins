/**
 * City of Portland (Oregon) source plugin: reads City Council and its
 * committees from portland.gov's agenda pages, `/council/agenda/…`.
 *
 * One source reads every agenda in the site's listing; the host's body
 * mappings pick which of the bodies (`council`, or a committee's slug) to
 * keep. A meeting is one session of an agenda page; see `paths.ts` for refs.
 */
import {
  definePlugin,
  fetchText,
  httpUrl,
  localDate,
  timeZone,
  z,
  type BodyListing,
  type DateRange,
  type MeetingListing,
  type PluginContext,
  type RawPayload,
} from "@pma/source-sdk";

import { listingUrl, parseListing, type ListingRow } from "./listing.ts";
import { parsePage, sessionMeeting, type AgendaPage } from "./page.ts";
import {
  bodyId,
  formatRef,
  parseRef,
  PLUGIN_ID,
  type AgendaPath,
} from "./paths.ts";

export { PLUGIN_ID } from "./paths.ts";

/** Per-source settings an admin enters. */
const configSchema = z.strictObject({
  /** The city's site, without a trailing slash. */
  baseUrl: httpUrl
    .refine((u) => !u.endsWith("/"), { message: "no trailing slash" })
    .default("https://www.portland.gov"),
  /** Zone of the city's local times. */
  timeZone: timeZone.default("America/Los_Angeles"),
  /** Most listing pages to read in one call, as a guard against loops. */
  maxPages: z.int().positive().max(500).default(100),
});

/** Parsed settings. */
export type PortlandGovConfig = z.infer<typeof configSchema>;

type Ctx = PluginContext<PortlandGovConfig>;

/**
 * Days an agenda page's sessions can run past its path's date: a Wednesday
 * agenda holds the Thursday session after it, and one listed as
 * "September 30-October 1".
 */
const SPAN_DAYS = 7;

/**
 * A local date some days earlier.
 *
 * @param date `YYYY-MM-DD`.
 * @param days Days to go back.
 * @returns `YYYY-MM-DD`.
 */
function daysBefore(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Pages back through the listing (newest first) and keeps the agendas whose
 * sessions may fall in the range.
 *
 * @param ctx The plugin context.
 * @param range Inclusive local dates.
 * @param raw Where to collect the pages read.
 * @returns The agendas, newest first.
 */
async function agendasInRange(
  ctx: Ctx,
  range: DateRange,
  raw: RawPayload[],
): Promise<ListingRow[]> {
  const { config } = ctx;
  const earliest = daysBefore(range.from, SPAN_DAYS);
  const rows = new Map<string, ListingRow>();
  for (let page = 0; page < config.maxPages; page++) {
    const url = listingUrl(config.baseUrl, page);
    // oxlint-disable-next-line no-await-in-loop -- each page decides whether to read the next
    const response = await fetchText(ctx, url);
    raw.push(response.raw);
    const listing = parseListing(response.text, url);
    // An agenda added mid-run shifts rows onto the next page: skip repeats.
    for (const row of listing.rows) {
      if (row.date >= earliest && row.date <= range.to) {
        rows.set(row.path, rows.get(row.path) ?? row);
      }
    }
    const oldest = listing.rows.map((r) => r.date).toSorted()[0];
    if (!listing.hasNext || oldest === undefined || oldest < earliest) {
      break;
    }
    if (page === config.maxPages - 1) {
      ctx.log.warn("stopped at maxPages before reaching the range start", {
        maxPages: config.maxPages,
      });
    }
  }
  return [...rows.values()];
}

/**
 * Fetches and parses an agenda page.
 *
 * @param ctx The plugin context.
 * @param path The page's path.
 * @returns The page and its raw payload.
 */
async function readPage(
  ctx: Ctx,
  path: AgendaPath,
): Promise<{ page: AgendaPage; raw: RawPayload }> {
  const url = `${ctx.config.baseUrl}${path.path}`;
  const { text, raw } = await fetchText(ctx, url);
  return { page: parsePage(text, url, path), raw };
}

/**
 * Lists the sessions of each agenda that start in the range.
 *
 * @param ctx The plugin context.
 * @param rows The agendas.
 * @param range Inclusive local dates.
 * @param raw Where to collect the pages read.
 * @returns One listing per session.
 */
async function listSessions(
  ctx: Ctx,
  rows: ListingRow[],
  range: DateRange,
  raw: RawPayload[],
): Promise<MeetingListing[]> {
  const meetings: MeetingListing[] = [];
  for (const row of rows) {
    // oxlint-disable-next-line no-await-in-loop -- the host's fetch paces requests per host anyway
    const { page, raw: pageRaw } = await readPage(ctx, row);
    raw.push(pageRaw);
    if (page.sessions.length === 0) {
      ctx.log.warn("agenda page without sessions", { path: row.path });
    }
    for (const session of page.sessions) {
      const date = localDate(session.start, ctx.config.timeZone);
      if (date >= range.from && date <= range.to) {
        meetings.push({
          ref: formatRef(row.path, session.id),
          title: page.bodyName,
          start: session.start,
          bodies: [bodyId(row.body)],
          ...(row.cancelled ? { status: "cancelled" as const } : {}),
        });
      }
    }
  }
  return meetings;
}

/** The City of Portland plugin. */
export default definePlugin<PortlandGovConfig>({
  id: PLUGIN_ID,
  version: "1.0.0",
  configSchema,
  // One city's own site: its paths are unique, so schemes need no tenant.
  tenant: (config) => new URL(config.baseUrl).host.toLowerCase(),

  async listMeetings(ctx, range) {
    const raw: RawPayload[] = [];
    const rows = await agendasInRange(ctx, range, raw);
    const meetings = await listSessions(ctx, rows, range, raw);
    ctx.log.info("listed meetings", {
      count: meetings.length,
      agendas: rows.length,
    });
    return { meetings, raw };
  },

  async getMeeting(ctx, ref) {
    const { path, session } = parseRef(ref);
    const { page, raw } = await readPage(ctx, path);
    const block = page.sessions.find((s) => s.id === session);
    if (block === undefined) {
      throw new Error(`${page.url}: no session ${session}`);
    }
    const meeting = sessionMeeting(page, block, ctx.config.timeZone);
    return { meeting: { ref, ...meeting }, raw: [raw] };
  },

  detect(url) {
    const { origin, hostname, pathname } = new URL(url);
    if (!/^(?:www\.)?portland\.gov$/iu.test(hostname)) {
      return;
    }
    if (!pathname.startsWith("/council")) {
      return;
    }
    return { baseUrl: origin.replace("//portland.gov", "//www.portland.gov") };
  },

  async listBodies(ctx) {
    const first = listingUrl(ctx.config.baseUrl, 0);
    const { text } = await fetchText(ctx, first);
    const bodies: BodyListing[] = [];
    // The filter names committees by number; their agendas' paths give the
    // slug each meeting carries.
    for (const committee of parseListing(text, first).committees) {
      const url = listingUrl(ctx.config.baseUrl, 0, committee.id);
      // oxlint-disable-next-line no-await-in-loop -- the host's fetch paces requests per host anyway
      const page = await fetchText(ctx, url);
      const row = parseListing(page.text, url).rows[0];
      if (row !== undefined) {
        bodies.push({ identifier: bodyId(row.body), name: committee.name });
      }
    }
    return bodies;
  },
});
