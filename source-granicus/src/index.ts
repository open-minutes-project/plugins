/**
 * Granicus source plugin. Granicus hosts meeting archives at
 * `{government}.granicus.com/ViewPublisher.php?view_id=N`: one page per view,
 * listing every meeting with links to its agenda, minutes and recording. Read
 * README.md alongside it.
 */
import {
  definePlugin,
  fetchText,
  startAt,
  type MeetingListing,
} from "@pma/source-sdk";

import {
  bodyOf,
  configSchema,
  detectView,
  PLUGIN_ID,
  tenantOf,
  viewUrl,
  type GranicusConfig,
} from "./config.ts";
import { buildMeeting, titleStatus } from "./meeting.ts";
import { readClip, readView, viewTitle, type Clip } from "./view.ts";

export { PLUGIN_ID, type GranicusConfig } from "./config.ts";

/**
 * The listing of one row. Rows have no time; `getMeeting` reads it from the
 * agenda.
 *
 * @param clip The row.
 * @param config Settings.
 * @returns The listing.
 */
function listingOf(clip: Clip, config: GranicusConfig): MeetingListing {
  const status = titleStatus(clip.title);
  return {
    ref: clip.clipId,
    title: clip.title,
    ...startAt(clip.date, undefined, config.timeZone),
    bodies: [bodyOf(config)],
    ...(status === undefined ? {} : { status }),
  };
}

/** The Granicus plugin. */
export default definePlugin<GranicusConfig>({
  id: PLUGIN_ID,
  version: "2.0.0",
  configSchema,
  tenant: tenantOf,

  async listMeetings(ctx, range) {
    const { config } = ctx;
    const { text, raw } = await fetchText(ctx, viewUrl(config));
    const { rows, upcoming } = readView(text);
    const meetings = rows
      .filter((row) => row.date >= range.from && row.date <= range.to)
      .toSorted(
        (a, b) =>
          a.date.localeCompare(b.date) || Number(a.clipId) - Number(b.clipId),
      )
      .map((row) => listingOf(readClip(row, config.baseUrl), config));
    if (upcoming > 0) {
      ctx.log.info("skipped upcoming meetings, which have no ID yet", {
        count: upcoming,
      });
    }
    ctx.log.info("listed meetings", {
      count: meetings.length,
      onPage: rows.length,
    });
    return { meetings, raw: [raw] };
  },

  detect: detectView,

  async listBodies(ctx) {
    const { text } = await fetchText(ctx, viewUrl(ctx.config));
    return [{ identifier: bodyOf(ctx.config), name: viewTitle(text) }];
  },

  async getMeeting(ctx, ref) {
    const { config } = ctx;
    const page = await fetchText(ctx, viewUrl(config));
    const row = readView(page.text).rows.find((r) => r.clipId === ref);
    if (row === undefined) {
      throw new Error(`clip ${ref} is not listed in view ${config.viewId}`);
    }
    const built = await buildMeeting(ctx, readClip(row, config.baseUrl));
    return { meeting: built.meeting, raw: [page.raw, ...built.raw] };
  },
});
