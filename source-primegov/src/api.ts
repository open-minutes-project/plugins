/**
 * PrimeGov's public portal API: the meeting listings and the committee list
 * the portal's own pages read. Each response is checked with a schema, so a
 * changed API fails loudly instead of importing nothing.
 */
// cspell:ignore Committeees (the endpoint is spelled so)
import { fetchJson, z, type RawPayload } from "@pma/source-sdk";

import { url, type Ctx } from "./config.ts";

/** One compiled document of a meeting: an agenda, packet, minutes, … */
const documentSchema = z.object({
  id: z.int(),
  templateId: z.int().nullable(),
  templateName: z.string(),
  /** 1 PDF, 2 Word, 3 HTML (the portal's own page). */
  compileOutputType: z.int(),
  /** Set when the document is a link to somewhere else. */
  link: z.string().nullable(),
});

const meetingSchema = z.object({
  id: z.int().positive(),
  committeeId: z.int(),
  meetingTypeId: z.int(),
  title: z.string(),
  /** Local date and time, `YYYY-MM-DDTHH:MM:SS`. */
  dateTime: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u),
  location: z.string().nullable(),
  videoUrl: z.string().nullable(),
  swagitId: z.string().nullable(),
  streamCompleted: z.boolean().nullable(),
  documentList: z.array(documentSchema),
});

const committeeSchema = z.object({ id: z.int(), name: z.string() });

/** One meeting as the portal lists it. */
export type PrimeGovMeeting = z.infer<typeof meetingSchema>;

/** One document of a listed meeting. */
export type PrimeGovDocument = z.infer<typeof documentSchema>;

/** One committee of the portal. */
export type PrimeGovCommittee = z.infer<typeof committeeSchema>;

/** Meetings read from one listing request. */
export interface MeetingList {
  meetings: PrimeGovMeeting[];
  raw: RawPayload;
}

/**
 * Reads a listing endpoint.
 *
 * @param ctx Context.
 * @param path The endpoint's path and query.
 * @returns The meetings and the raw response.
 */
async function readList(ctx: Ctx, path: string): Promise<MeetingList> {
  const { data, raw } = await fetchJson(ctx, url(ctx.config, path));
  return { meetings: z.array(meetingSchema).parse(data), raw };
}

/**
 * Past meetings of one year (the portal's "Archived" tab), which also holds
 * that year's meetings already posted.
 *
 * @param ctx Context.
 * @param year Calendar year.
 * @returns The year's meetings.
 */
export function listYear(ctx: Ctx, year: number): Promise<MeetingList> {
  return readList(
    ctx,
    `/api/v2/PublicPortal/ListArchivedMeetings?year=${year}`,
  );
}

/**
 * Meetings still to come (the portal's "Upcoming" tab).
 *
 * @param ctx Context.
 * @returns The upcoming meetings.
 */
export function listUpcoming(ctx: Ctx): Promise<MeetingList> {
  return readList(ctx, "/api/v2/PublicPortal/ListUpcomingMeetings");
}

/**
 * The committees the portal shows: each is a body.
 *
 * @param ctx Context.
 * @returns The committees.
 */
export async function listCommittees(ctx: Ctx): Promise<PrimeGovCommittee[]> {
  const { data } = await fetchJson(
    ctx,
    url(ctx.config, "/api/committee/GetCommitteeesListByShowInPublicPortal"),
  );
  return z.array(committeeSchema).parse(data);
}
