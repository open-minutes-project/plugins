/**
 * Document Library: folders of flat PDFs (agenda packets and minutes) that
 * hold records from before a body moved to portal meetings. Each meeting is
 * the files of one folder that share a date and session, so a work session
 * and a regular session on the same evening are separate meetings. Refs are
 * `library:{folder guid}:{YYYY-MM-DD}:{session}`.
 */
import {
  z,
  startAt,
  type DateRange,
  type GetMeetingResult,
  type ListMeetingsResult,
  type MeetingListing,
  type PluginContext,
} from "@pma/source-sdk";

import {
  documentUrl,
  meetingTypeBody,
  namedBody,
  scheme,
  type DiligentConfig,
  type LibraryFolderConfig,
} from "./config.ts";
import { SESSION_LABELS, type LibrarySession } from "./filename.ts";
import {
  groupFiles,
  LibraryReader,
  type LibraryFile,
} from "./library-folders.ts";
import {
  folderYear,
  jointBodies,
  libraryArtifacts,
  meetingTitle,
  startTime,
} from "./library-records.ts";

/** Prefix of Document Library refs. */
export const LIBRARY_REF = "library:";

/**
 * UTC start of a library meeting. File names carry only a date, so the time
 * comes from the folder's settings, and is unknown when none is set.
 *
 * @param ctx Plugin context.
 * @param folder The folder's settings.
 * @param date Local date.
 * @param session The session.
 * @returns The start, marked when its time is unknown.
 */
function libraryStart(
  ctx: PluginContext<DiligentConfig>,
  folder: LibraryFolderConfig,
  date: string,
  session: LibrarySession,
): { start: string; startTimeUnknown?: true } {
  return startAt(date, startTime(folder, session), ctx.config.timeZone);
}

/**
 * Lists Document Library meetings in the configured folders.
 *
 * @param ctx Plugin context.
 * @param range Local dates to list.
 * @returns Listings and the folder listings they came from.
 */
export async function listLibraryMeetings(
  ctx: PluginContext<DiligentConfig>,
  range: DateRange,
): Promise<ListMeetingsResult> {
  const reader = new LibraryReader(ctx);
  // Always read the root, so there's a raw payload even when no folder's
  // year is in range.
  await reader.list();
  const fromYear = Number(range.from.slice(0, 4));
  const toYear = Number(range.to.slice(0, 4));
  const folders = (ctx.config.library ?? []).filter((f) => {
    const year = folderYear(f);
    return year === undefined || (year >= fromYear && year <= toYear);
  });

  const meetings: MeetingListing[] = [];
  for (const folder of folders) {
    // oxlint-disable-next-line no-await-in-loop -- folders share parent listings
    const guid = await reader.resolve(folder.path);
    // oxlint-disable-next-line no-await-in-loop -- as above
    const groups = groupFiles(folder, await reader.list(guid), (file) => {
      ctx.log.error("Document Library file name not understood", file);
    });
    for (const [key, files] of groups) {
      const [date = "", session = "meeting"] = key.split(":");
      if (date >= range.from && date <= range.to) {
        const s = session as LibrarySession;
        meetings.push({
          ref: `${LIBRARY_REF}${guid}:${key}`,
          title: meetingTitle(folder, files, s),
          ...libraryStart(ctx, folder, date, s),
        });
      }
    }
  }
  meetings.sort(
    (a, b) =>
      (a.start ?? "").localeCompare(b.start ?? "") ||
      a.ref.localeCompare(b.ref),
  );
  return { meetings, raw: reader.raw };
}

/**
 * Splits and checks a library ref.
 *
 * @param ref `library:{folder guid}:{YYYY-MM-DD}:{session}`.
 * @returns Its parts.
 */
function parseRef(ref: string): {
  guid: string;
  date: string;
  session: LibrarySession;
} {
  const [guid = "", date = "", session = ""] = ref
    .slice(LIBRARY_REF.length)
    .split(":");
  if (
    !z.uuid().safeParse(guid).success ||
    !z.iso.date().safeParse(date).success ||
    !Object.hasOwn(SESSION_LABELS, session)
  ) {
    throw new Error(`not a Document Library ref: "${ref}"`);
  }
  return { guid, date, session: session as LibrarySession };
}

/**
 * Finds the configured folder a ref points into, for its body and times.
 *
 * @param ctx Plugin context.
 * @param reader The library reader.
 * @param guid The folder GUID from the ref.
 * @param year The meeting's year, to skip other years' folders.
 * @returns The folder's settings.
 */
async function findFolder(
  ctx: PluginContext<DiligentConfig>,
  reader: LibraryReader,
  guid: string,
  year: number,
): Promise<LibraryFolderConfig> {
  const candidates = (ctx.config.library ?? []).filter((f) => {
    const y = folderYear(f);
    return y === undefined || y === year;
  });
  for (const candidate of candidates) {
    // oxlint-disable-next-line no-await-in-loop -- stops at the first match
    const candidateGuid = await reader.resolve(candidate.path);
    if (candidateGuid === guid) {
      return candidate;
    }
  }
  throw new Error(`folder ${guid} is not a configured Document Library folder`);
}

/**
 * The files of one library meeting, sorted by title.
 *
 * @param ctx Plugin context.
 * @param reader The library reader.
 * @param folder The folder's settings.
 * @param ref The meeting's ref.
 * @returns The files; empty if none match any more.
 */
async function meetingFiles(
  ctx: PluginContext<DiligentConfig>,
  reader: LibraryReader,
  folder: LibraryFolderConfig,
  ref: string,
): Promise<LibraryFile[]> {
  const { guid, date, session } = parseRef(ref);
  // Unreadable names were reported when listing; don't repeat per meeting.
  const groups = groupFiles(folder, await reader.list(guid));
  return (groups.get(`${date}:${session}`) ?? []).toSorted((a, b) =>
    a.parsed.label.localeCompare(b.parsed.label),
  );
}

/**
 * Reads one Document Library meeting: the packets and minutes in its folder
 * for its date and session.
 *
 * @param ctx Plugin context.
 * @param ref `library:{folder guid}:{YYYY-MM-DD}:{session}`.
 * @returns The meeting and the folder listings it came from.
 */
export async function getLibraryMeeting(
  ctx: PluginContext<DiligentConfig>,
  ref: string,
): Promise<GetMeetingResult> {
  const { baseUrl, timeZone } = ctx.config;
  const { guid, date, session } = parseRef(ref);
  const reader = new LibraryReader(ctx);
  const folder = await findFolder(ctx, reader, guid, Number(date.slice(0, 4)));
  const files = await meetingFiles(ctx, reader, folder, ref);
  const [first] = files;
  if (first === undefined) {
    throw new Error(`no Document Library files for "${ref}"`);
  }
  const source = files.find((f) => f.parsed.kind === "packet") ?? first;

  return {
    meeting: {
      ref,
      identifiers: [
        {
          scheme: scheme(ctx.config, "library-meeting"),
          value: `${guid}:${date}:${session}`,
        },
      ],
      bodies: [
        meetingTypeBody(folder.meetingType),
        ...jointBodies(files).map((name) => namedBody(name)),
      ],
      title: meetingTitle(folder, files, session),
      // Held only when minutes prove it (ADR 0003).
      status: files.some((f) => f.parsed.kind === "minutes")
        ? "held"
        : "scheduled",
      ...libraryStart(ctx, folder, date, session),
      timeZone,
      closed: false,
      sourceUrl: documentUrl(baseUrl, source.entry.guid),
      agendaItems: [],
      artifacts: libraryArtifacts(baseUrl, files),
      extras: {
        folder: folder.path,
        session,
        startTime:
          startTime(folder, session) === undefined ? "unknown" : "configured",
      },
    },
    raw: reader.raw,
  };
}
