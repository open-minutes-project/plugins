/**
 * BoardBook Premier. See README.md for the pages and recording rules.
 */
import {
  definePlugin,
  fetchText,
  findCitationText,
  zonedToUtc,
  type AgendaItem,
  type Artifact,
  type MeetingListing,
  type MeetingStatus,
  type RawPayload,
} from "@pma/source-sdk";

import { toAgendaItem } from "./agenda.ts";
import {
  bodiesFor,
  configSchema,
  fileUrl,
  PLUGIN_ID,
  scheme,
  tenantOf,
  url,
  type BoardBookConfig,
  type Ctx,
} from "./config.ts";
import { parseBodies, parseListing } from "./listing.ts";
import { findMinutes } from "./minutes.ts";
import { parseAgenda, parseExtras } from "./pages.ts";
import { reusedRecordings } from "./recordings.ts";
import { formatRef, parseRef } from "./ref.ts";

export { PLUGIN_ID, type BoardBookConfig } from "./config.ts";

/** What a meeting's agenda page yields. */
interface AgendaResult {
  url: string;
  title: string;
  date: string;
  start: string;
  /** The heading's words for the time, when more than a clock time. */
  timeNote?: string;
  closed: boolean;
  closedAuthority?: string;
  agendaItems: AgendaItem[];
  /** The agenda first, then the packet and item attachments. */
  artifacts: [Artifact, ...Artifact[]];
  raw: RawPayload;
}

/**
 * The agenda itself and its packet.
 *
 * @param config Settings.
 * @param id Meeting ID.
 * @param agendaText The agenda's text.
 * @param hasPacket Whether the page offers the packet.
 * @returns The agenda artifact, then the packet's if there is one.
 */
function agendaDocuments(
  config: BoardBookConfig,
  id: string,
  agendaText: string,
  hasPacket: boolean,
): [Artifact, ...Artifact[]] {
  const agenda: Artifact = {
    type: "agenda",
    title: "Agenda",
    url: url(config, `/Public/Agenda/{org}?meeting=${id}`),
    // The page carries a per-request token, so hash its text instead.
    ...(agendaText === ""
      ? {}
      : { inline: { mediaType: "text/plain", text: agendaText } }),
  };
  if (!hasPacket) {
    return [agenda];
  }
  return [
    agenda,
    {
      type: "packet",
      title: "Agenda packet",
      url: url(config, `/Public/DownloadAgenda/{org}?meeting=${id}`),
      mediaType: "application/pdf",
    },
  ];
}

/**
 * Reads a meeting's agenda page.
 *
 * @param ctx Context.
 * @param id Meeting ID.
 * @returns The meeting's heading, items, and agenda artifacts.
 */
async function readAgenda(ctx: Ctx, id: string): Promise<AgendaResult> {
  const { config } = ctx;
  const agendaUrl = url(config, `/Public/Agenda/{org}?meeting=${id}`);
  const { text, raw } = await fetchText(ctx, agendaUrl);
  const page = parseAgenda(text, id);

  const keys = new Set<string>();
  const agendaItems: AgendaItem[] = [];
  const itemArtifacts: Artifact[] = [];
  for (const entry of page.items) {
    const { item, artifacts } = toAgendaItem(config, entry, keys);
    if (item !== undefined) {
      keys.add(item.key);
      agendaItems.push(item);
    }
    itemArtifacts.push(...artifacts);
  }

  const agendaText = page.items
    .flatMap((e) => [e.text, e.description ?? ""])
    .filter((t) => t !== "")
    .join("\n");
  // Executive sessions are their own meetings, titled "… Executive Session".
  const closed = /executive session$/iu.test(page.title);
  const closedAuthority = closed ? findCitationText(agendaText) : undefined;

  return {
    url: agendaUrl,
    title: page.title,
    date: page.date,
    start: zonedToUtc(`${page.date}T${page.time}`, config.timeZone),
    ...(page.timeNote === undefined ? {} : { timeNote: page.timeNote }),
    closed,
    ...(closedAuthority === undefined ? {} : { closedAuthority }),
    agendaItems,
    artifacts: [
      ...agendaDocuments(config, id, agendaText, page.hasPacket),
      ...itemArtifacts,
    ],
    raw,
  };
}

/**
 * Reads a meeting's Extras page: translated agendas and handouts.
 *
 * @param ctx Context.
 * @param id Meeting ID.
 * @returns Attachment artifacts and the page's raw payload.
 */
async function readExtras(
  ctx: Ctx,
  id: string,
): Promise<{ artifacts: Artifact[]; raw: RawPayload }> {
  const { config } = ctx;
  const { text, raw } = await fetchText(
    ctx,
    url(config, `/Meeting/Supplementals/{org}?meeting=${id}`),
  );
  const artifacts = parseExtras(text).map((file): Artifact => ({
    type: "attachment",
    title: file.name,
    url: fileUrl(config, file),
    mediaType: "application/pdf",
    extras: { fileId: file.id, section: "Extras" },
  }));
  return { artifacts, raw };
}

/**
 * Meeting status per ADR 0003: `held` only when minutes or a recording prove
 * it, never because the date has passed.
 *
 * @param cancelled Whether the listing marked the meeting cancelled.
 * @param proof Minutes or recording artifacts, undefined where none was found.
 * @returns The status.
 */
function statusOf(
  cancelled: boolean,
  proof: readonly (Artifact | undefined)[],
): MeetingStatus {
  if (cancelled) {
    return "cancelled";
  }
  return proof.some((p) => p !== undefined) ? "held" : "scheduled";
}

/** The BoardBook plugin. */
export default definePlugin<BoardBookConfig>({
  id: PLUGIN_ID,
  version: "3.3.0",
  configSchema,
  tenant: tenantOf,

  async listMeetings(ctx, range) {
    const { config } = ctx;
    const { text, raw } = await fetchText(
      ctx,
      url(config, "/Public/Organization/{org}"),
    );
    const { rows, skipped } = parseListing(text);
    if (skipped > 0) {
      ctx.log.warn("listing rows without a meeting ID", { skipped });
    }
    const reused = reusedRecordings(rows);
    if (reused.size > 0) {
      ctx.log.warn("Ignoring BoardBook recordings shared across dates", {
        meetings: rows
          .filter((r) => r.recording && reused.has(r.recording.url))
          .map((r) => r.id),
      });
    }
    const meetings = rows
      .filter((row) => row.date >= range.from && row.date <= range.to)
      .map((row) => {
        const listing: MeetingListing = {
          ref: formatRef(
            row.recording && reused.has(row.recording.url)
              ? { ...row, recording: undefined }
              : row,
          ),
          title: row.title,
          start: zonedToUtc(`${row.date}T${row.time}`, config.timeZone),
          bodies: bodiesFor(config, row.unit),
        };
        if (row.cancelled) {
          listing.status = "cancelled";
        }
        return listing;
      });
    ctx.log.info("listed meetings", {
      count: meetings.length,
      total: rows.length,
    });
    return { meetings, raw: [raw] };
  },

  detect(pageUrl) {
    const { origin, hostname, pathname } = new URL(pageUrl);
    const org = /^\/Public\/Organization\/(\d+)/iu.exec(pathname)?.[1];
    if (hostname.toLowerCase() !== "meetings.boardbook.org" || !org) {
      return;
    }
    return { organization: Number(org), baseUrl: origin };
  },

  async listBodies(ctx) {
    const { text } = await fetchText(
      ctx,
      url(ctx.config, "/Public/Organization/{org}"),
    );
    return parseBodies(text, ctx.config);
  },

  async getMeeting(ctx, ref) {
    const { config } = ctx;
    const { id, unit, cancelled, recording, draft } = parseRef(ref);
    const agenda = await readAgenda(ctx, id);
    const extras = await readExtras(ctx, id);
    const minutes = await findMinutes(ctx, id, draft);

    const video: Artifact | undefined =
      recording &&
      (!recording.stream || minutes.artifact) &&
      !cancelled &&
      Date.parse(agenda.start) <= ctx.now().getTime()
        ? { type: "video", title: "Video recording", url: recording.url }
        : undefined;
    const [agendaArtifact, ...agendaRest] = agenda.artifacts;
    const artifacts: Artifact[] = [
      agendaArtifact,
      ...(minutes.artifact === undefined ? [] : [minutes.artifact]),
      ...(video ? [video] : []),
      ...agendaRest,
      ...extras.artifacts,
    ];

    return {
      meeting: {
        ref,
        identifiers: [{ scheme: scheme(config, "meeting"), value: id }],
        bodies: bodiesFor(config, unit),
        title: agenda.title,
        status: statusOf(cancelled, [minutes.artifact, video]),
        start: agenda.start,
        timeZone: config.timeZone,
        closed: agenda.closed,
        ...(agenda.closedAuthority === undefined
          ? {}
          : { closedAuthority: agenda.closedAuthority }),
        sourceUrl: agenda.url,
        agendaItems: agenda.agendaItems,
        artifacts,
        ...(agenda.timeNote === undefined
          ? {}
          : { extras: { timeNote: agenda.timeNote } }),
      },
      raw: [agenda.raw, extras.raw, ...minutes.raw],
    };
  },
});
