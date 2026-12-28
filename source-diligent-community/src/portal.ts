/**
 * Portal meetings: the structured meetings the portal's own pages read from
 * `/Services/MeetingsService.svc`. Refs are `meeting:{Id}`.
 */
import {
  fetchJson,
  z,
  zonedToUtc,
  type BodyListing,
  type DateRange,
  type GetMeetingResult,
  type ListMeetingsResult,
  type MeetingListing,
  type MeetingStatus,
  type PluginContext,
} from "@pma/source-sdk";

import { meetingTypeBody, scheme, type DiligentConfig } from "./config.ts";
import { apiDocuments, readDocuments } from "./portal-documents.ts";

/** Prefix of portal meeting refs. */
export const MEETING_REF = "meeting:";

const cancelledPrefix = /^\s*cancel+ed\s*-\s*/iu;

const apiListing = z.array(
  z.object({
    Id: z.int(),
    MeetingTypeId: z.int(),
    MeetingTypeName: z.string().optional(),
    MeetingDate: z.iso.date(),
    MeetingDateTime: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u),
    Name: z.string().min(1),
  }),
);

const apiMeetingData = z.object({
  Id: z.int(),
  TypeId: z.int(),
  /** Usually ends with the date, e.g. `City Council - Nov 03 2026`. */
  Name: z.string().min(1),
  /** e.g. `06:00 PM`. */
  Time: z.string().regex(/^\d{1,2}:\d{2} [AP]M$/u),
  Location: z.string().nullable().optional(),
});

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Two-digit zero padding.
 *
 * @param n A number under 100.
 * @returns e.g. `"06"`.
 */
function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * The date a meeting's name ends with.
 *
 * @param name The portal's name, e.g. `City Council - Nov 03 2026`.
 * @returns `YYYY-MM-DD`, or undefined when the name has no date.
 */
function dateInName(name: string): string | undefined {
  const [, mon = "", day = "", year = ""] =
    / ([A-Z][a-z]{2}) (\d{2}) (\d{4})\s*$/u.exec(name) ?? [];
  const month = months.indexOf(mon) + 1;
  return month === 0 ? undefined : `${year}-${pad(month)}-${day}`;
}

/**
 * A meeting's name without the cancelled prefix or doubled spaces.
 *
 * @param name The portal's name.
 * @returns The title to show.
 */
function cleanTitle(name: string): string {
  return name.replace(cancelledPrefix, "").replaceAll(/\s+/gu, " ").trim();
}

/**
 * Cache key for the date of a meeting whose name has none.
 *
 * @param id The portal's meeting ID.
 * @returns The key.
 */
function dateKey(id: number): string {
  return `meeting-date:${id}`;
}

/**
 * Local start of a meeting from `meetingData`, which has a 12-hour `Time` but
 * no date except the one most names end with. For other names (such as
 * `Board Special Meeting: Public Hearing`) the date is the one the listing
 * gave, which `listPortalMeetings` keeps in the cache.
 *
 * @param ctx Plugin context.
 * @param data The parsed `meetingData` response.
 * @returns Local `YYYY-MM-DDTHH:MM`.
 */
async function localStart(
  ctx: PluginContext<DiligentConfig>,
  data: z.infer<typeof apiMeetingData>,
): Promise<string> {
  const date = dateInName(data.Name) ?? (await ctx.cache.get(dateKey(data.Id)));
  if (date === undefined) {
    throw new Error(
      `meeting ${data.Id}: no date in name "${data.Name}", and it hasn't been listed`,
    );
  }
  const [, hh = "", mm = "", meridiem = ""] =
    /^(\d{1,2}):(\d{2}) ([AP])M$/u.exec(data.Time) ?? [];
  const hour = (Number(hh) % 12) + (meridiem === "P" ? 12 : 0);
  return `${date}T${pad(hour)}:${mm}`;
}

/**
 * The portal's bodies: each meeting type with a meeting in the two years
 * before `now` or the year after. (The portal has no list of types.)
 *
 * @param ctx Plugin context.
 * @returns One listing per meeting type, by name.
 */
export async function listPortalBodies(
  ctx: PluginContext<DiligentConfig>,
): Promise<BodyListing[]> {
  const now = ctx.now().getTime();
  const day = (offset: number): string =>
    new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  const url = `${ctx.config.baseUrl}/Services/MeetingsService.svc/meetings?from=${day(-730)}&to=${day(365)}&loadall=true`;
  const { data } = await fetchJson(ctx, url);
  const names = new Map<number, string>();
  for (const m of apiListing.parse(data)) {
    names.set(
      m.MeetingTypeId,
      m.MeetingTypeName ?? `Meeting type ${m.MeetingTypeId}`,
    );
  }
  return [...names]
    .map(([id, name]) => ({ identifier: meetingTypeBody(id), name }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Lists portal meetings of the configured meeting types.
 *
 * @param ctx Plugin context.
 * @param range Local dates to list.
 * @returns Listings and the raw listing response.
 */
export async function listPortalMeetings(
  ctx: PluginContext<DiligentConfig>,
  range: DateRange,
): Promise<ListMeetingsResult> {
  const { baseUrl, meetingTypes, timeZone } = ctx.config;
  const url = `${baseUrl}/Services/MeetingsService.svc/meetings?from=${range.from}&to=${range.to}&loadall=true`;
  const { data, raw } = await fetchJson(ctx, url);
  const listed = apiListing
    .parse(data)
    .filter(
      (m) =>
        (meetingTypes?.includes(m.MeetingTypeId) ?? true) &&
        m.MeetingDate >= range.from &&
        m.MeetingDate <= range.to,
    )
    .toSorted((a, b) => a.MeetingDateTime.localeCompare(b.MeetingDateTime));
  await Promise.all(
    listed
      .filter((m) => dateInName(m.Name) === undefined)
      .map((m) => ctx.cache.put(dateKey(m.Id), m.MeetingDate)),
  );
  const meetings = listed.map((m) => {
    const listing: MeetingListing = {
      ref: `${MEETING_REF}${m.Id}`,
      title: cleanTitle(m.Name),
      start: zonedToUtc(m.MeetingDateTime.replace(" ", "T"), timeZone),
      bodies: [meetingTypeBody(m.MeetingTypeId)],
    };
    // Only cancellation shows in the listing; getMeeting decides "held".
    if (cancelledPrefix.test(m.Name)) {
      listing.status = "cancelled";
    }
    return listing;
  });
  return { meetings, raw: [raw] };
}

/**
 * Reads one portal meeting: its details, agenda, packet, minutes, and the
 * Zoom recording linked from the minutes.
 *
 * @param ctx Plugin context.
 * @param ref `meeting:{Id}`.
 * @returns The meeting and the raw responses it came from.
 */
export async function getPortalMeeting(
  ctx: PluginContext<DiligentConfig>,
  ref: string,
): Promise<GetMeetingResult> {
  const { baseUrl, timeZone } = ctx.config;
  const id = ref.slice(MEETING_REF.length);
  if (!/^\d+$/u.test(id)) {
    throw new Error(`not a portal meeting ref: "${ref}"`);
  }
  const api = `${baseUrl}/Services/MeetingsService.svc/meetings/${id}`;
  const meetingData = await fetchJson(ctx, `${api}/meetingData`);
  const data = apiMeetingData.parse(meetingData.data);
  const documents = await fetchJson(ctx, `${api}/meetingDocuments`);
  const docs = await readDocuments(
    ctx,
    apiDocuments.parse(documents.data).Documents,
  );

  const closedBy = docs.agenda.wholeMeetingClosed;
  let status: MeetingStatus = docs.hasMinutes ? "held" : "scheduled";
  if (cancelledPrefix.test(data.Name)) {
    status = "cancelled";
  }
  const location = data.Location?.trim() ?? "";

  return {
    meeting: {
      ref,
      identifiers: [{ scheme: scheme(ctx.config, "meeting"), value: id }],
      bodies: [meetingTypeBody(data.TypeId)],
      title: cleanTitle(data.Name),
      status,
      start: zonedToUtc(await localStart(ctx, data), timeZone),
      timeZone,
      ...(location === "" ? {} : { location }),
      closed: closedBy !== undefined,
      ...(closedBy === undefined || closedBy.length === 0
        ? {}
        : { closedAuthority: closedBy.join(" ") }),
      sourceUrl: `${baseUrl}/Portal/MeetingInformation.aspx?Id=${id}`,
      agendaItems: docs.agenda.items,
      artifacts: docs.artifacts,
      extras: { meetingTypeId: data.TypeId },
    },
    raw: [meetingData.raw, documents.raw, ...docs.raw],
  };
}
