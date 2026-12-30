/**
 * Diligent Community (formerly iCompass) source plugin. Reads a portal such
 * as `https://happyvalleyor.community.highbond.com` two ways:
 *
 * - **Portal meetings** (`meeting:{Id}`, or `meeting:{Id}:{date}`): structured meetings from the
 *   portal's JSON API, with the HTML agenda's items and attachments, the
 *   agenda packet, the minutes, and the Zoom recording (and its transcript)
 *   linked from the minutes.
 * - **Document Library** (`library:{folder}:{date}:{session}`): flat PDF
 *   folders of agenda packets and minutes from before a body moved to portal
 *   meetings, grouped into meetings by the date and session in each file
 *   name.
 *
 * See README.md for the API and settings.
 */
import {
  definePlugin,
  type ListMeetingsResult,
  type MeetingListing,
} from "@pma/source-sdk";

import {
  configSchema,
  PLUGIN_ID,
  tenantOf,
  type DiligentConfig,
} from "./config.ts";
import {
  getLibraryMeeting,
  LIBRARY_REF,
  listLibraryMeetings,
} from "./library.ts";
import {
  getPortalMeeting,
  listPortalBodies,
  listPortalMeetings,
  MEETING_REF,
} from "./portal.ts";

export { PLUGIN_ID } from "./config.ts";
export type { DiligentConfig } from "./config.ts";

// cspell:ignore diligentoneplatform icompasscanada
/** Hosts of Diligent Community (and earlier iCompass) public portals. */
const portalHost =
  /^[\w-]+\.community\.(?:highbond|diligentoneplatform)\.com$|^[\w-]+\.icompasscanada\.com$/iu;

/** The Diligent Community plugin. */
export default definePlugin<DiligentConfig>({
  id: PLUGIN_ID,
  version: "2.3.0",
  configSchema,
  tenant: tenantOf,

  async listMeetings(ctx, range) {
    const results: ListMeetingsResult[] = [];
    // A source that sets only library folders reads only the library.
    if (ctx.config.meetingTypes !== undefined || !ctx.config.library) {
      results.push(await listPortalMeetings(ctx, range));
    }
    if (ctx.config.library !== undefined) {
      results.push(await listLibraryMeetings(ctx, range));
    }
    const meetings: MeetingListing[] = results.flatMap((r) => r.meetings);
    ctx.log.info("listed meetings", { count: meetings.length });
    return { meetings, raw: results.flatMap((r) => r.raw) };
  },

  detect(url) {
    const { origin, hostname } = new URL(url);
    return portalHost.test(hostname) ? { baseUrl: origin } : undefined;
  },

  listBodies: listPortalBodies,

  getMeeting(ctx, ref) {
    if (ref.startsWith(MEETING_REF)) {
      return getPortalMeeting(ctx, ref);
    }
    if (ref.startsWith(LIBRARY_REF)) {
      return getLibraryMeeting(ctx, ref);
    }
    return Promise.reject(new Error(`unknown ref: "${ref}"`));
  },
});
