/**
 * Clackamas County source plugin: reads meetings from the county's Drupal
 * site, `www.clackamas.us/meetings/…`. Findings behind it are in
 * docs/research/initial-bodies.md ("Clackamas County"); README.md lists the sources to
 * configure.
 *
 * One source reads one listing (Board business meetings, policy sessions, C4,
 * …). Refs are meeting page paths such as `/meetings/bcc/business/2026-12-03`.
 * The full path is the key, never the date: a second meeting on one day gets
 * a `-0`, `-1` suffix.
 */
import {
  definePlugin,
  fetchText,
  httpUrl,
  timeZone,
  z,
  zonedToUtc,
  type DateRange,
  type MeetingListing,
  type RawPayload,
} from "@pma/source-sdk";

import { PLUGIN_ID } from "./bodies.ts";
import { parseListing, type ListingRow } from "./listing.ts";
import { parsePage } from "./page.ts";

export { PLUGIN_ID } from "./bodies.ts";

const listingPath = /^\/meetings\/[a-z0-9-]+\/[a-z0-9-]+$/u;
const meetingPath =
  /^\/meetings\/[a-z0-9-]+\/[a-z0-9-]+\/\d{4}-\d{2}-\d{2}(?:-\d+)?$/u;

/** Per-source settings an admin enters. */
const configSchema = z.strictObject({
  /** The county site, without a trailing slash. */
  baseUrl: httpUrl
    .refine((u) => !u.endsWith("/"), { message: "no trailing slash" })
    .default("https://www.clackamas.us"),
  /** The listing to read, e.g. `/meetings/bcc/business`. */
  listing: z.string().regex(listingPath, {
    message: "a listing path such as /meetings/bcc/business",
  }),
  /**
   * Code for the body whose meetings the listing holds, e.g. `bcc` or `c4`.
   * Joint bodies (`housing-authority`, `wes`, `ncprd`) are added per meeting.
   */
  body: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  /** Zone of the county's local times. */
  timeZone: timeZone.default("America/Los_Angeles"),
  /** Most listing pages to read in one call, as a guard against loops. */
  maxPages: z.int().positive().max(500).default(100),
});

/** Parsed settings. */
export type ClackamasCountyConfig = z.infer<typeof configSchema>;

/**
 * The URL of one listing page.
 *
 * @param config The source settings.
 * @param page Zero-based page number.
 * @returns The URL.
 */
function listingUrl(config: ClackamasCountyConfig, page: number): string {
  const base = `${config.baseUrl}${config.listing}`;
  return page === 0 ? base : `${base}?page=${page}`;
}

/**
 * Whether a listing row's local date is in the requested range.
 *
 * @param row The row.
 * @param range Inclusive local dates.
 * @returns True if inside.
 */
function inRange(row: ListingRow, range: DateRange): boolean {
  return row.date >= range.from && row.date <= range.to;
}

/**
 * What a listing row says about a meeting.
 *
 * @param row The row.
 * @param zone The county's time zone.
 * @returns The listing record, keyed by the meeting's path.
 */
function toListing(row: ListingRow, zone: string): MeetingListing {
  return {
    ref: row.path,
    ...(row.title === "" ? {} : { title: row.title }),
    ...(row.time === undefined
      ? {}
      : { start: zonedToUtc(`${row.date}T${row.time}`, zone) }),
  };
}

/** The Clackamas County plugin. */
export default definePlugin<ClackamasCountyConfig>({
  id: PLUGIN_ID,
  version: "1.0.0",
  configSchema,
  // One county's own site: its paths are unique, so schemes need no tenant.
  tenant: (config) => new URL(config.baseUrl).host.toLowerCase(),

  async listMeetings(ctx, range) {
    const { config } = ctx;
    const meetings: MeetingListing[] = [];
    const seen = new Set<string>();
    const raw: RawPayload[] = [];
    // Newest first: read pages until one reaches back past the range.
    for (let page = 0; page < config.maxPages; page++) {
      const url = listingUrl(config, page);
      // oxlint-disable-next-line no-await-in-loop -- each page decides whether to read the next
      const response = await fetchText(ctx, url);
      raw.push(response.raw);
      const { rows, hasNext } = parseListing(
        response.text,
        url,
        config.listing,
      );
      // A meeting added mid-run shifts rows onto the next page: skip repeats.
      for (const row of rows) {
        if (inRange(row, range) && !seen.has(row.path)) {
          seen.add(row.path);
          meetings.push(toListing(row, config.timeZone));
        }
      }
      // Once a page reaches back past the range, later pages are older still.
      const oldest = rows.map((r) => r.date).toSorted()[0];
      if (!hasNext || oldest === undefined || oldest < range.from) {
        break;
      }
      if (page === config.maxPages - 1) {
        ctx.log.warn("stopped at maxPages before reaching the range start", {
          maxPages: config.maxPages,
        });
      }
    }
    ctx.log.info("listed meetings", {
      count: meetings.length,
      pages: raw.length,
    });
    return { meetings, raw };
  },

  async getMeeting(ctx, ref) {
    if (!meetingPath.test(ref)) {
      throw new Error(`not a meeting path: ${JSON.stringify(ref)}`);
    }
    const url = `${ctx.config.baseUrl}${ref}`;
    const { text, raw } = await fetchText(ctx, url);
    const meeting = parsePage({
      ref,
      url,
      html: text,
      body: ctx.config.body,
      timeZone: ctx.config.timeZone,
    });
    return { meeting: { ref, ...meeting }, raw: [raw] };
  },
});
