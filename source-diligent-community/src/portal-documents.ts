/**
 * Turns a portal meeting's documents into artifacts: the HTML agenda (and
 * its items), the agenda packet, the minutes, and the Zoom recording and
 * transcript linked from the minutes.
 */
import {
  fetchText,
  z,
  type Artifact,
  type PluginContext,
  type RawPayload,
} from "@pma/source-sdk";

import { parseAgendaHtml, requirePortalDocument } from "./agenda-html.ts";
import { agendaRecords, type AgendaRecords } from "./agenda.ts";
import { documentUrl, scheme, type DiligentConfig } from "./config.ts";
import { findRecordingLinks, type RecordingLink } from "./recordings.ts";

/**
 * Document types seen on the portal: 1 the HTML agenda, 4 the agenda packet,
 * 53 the approved minutes, 10 the minutes before approval. `Html` on approved
 * minutes is the ID of their HTML rendering.
 */
export const apiDocuments = z.object({
  Documents: z.array(
    z.object({
      Id: z.int(),
      DocumentType: z.int(),
      Format: z.string(),
      Html: z.string().nullable(),
      Name: z.string(),
    }),
  ),
});
type ApiDocument = z.infer<typeof apiDocuments>["Documents"][number];

/** Everything read from a meeting's documents. */
export interface MeetingDocuments {
  artifacts: Artifact[];
  agenda: AgendaRecords;
  /** Minutes exist, which proves the meeting was held. */
  hasMinutes: boolean;
  /** Responses read beyond `meetingDocuments` itself. */
  raw: RawPayload[];
}

/**
 * The recording and its transcript as artifacts. Zoom's share page plays a
 * WebVTT audio transcript beside the video; it has no URL of its own, so
 * it's fetched through the share page when the recording is archived.
 *
 * @param rec The recording link.
 * @param sequence Its position among the meeting's recordings.
 * @returns The video and transcript artifacts.
 */
function recordingArtifacts(rec: RecordingLink, sequence: number): Artifact[] {
  const zoom = {
    platform: "zoom",
    // The city warns these links expire after Zoom's retention period.
    expires: true,
    ...(rec.passcode === undefined ? {} : { passcode: rec.passcode }),
  };
  return [
    { type: "video", title: rec.title, url: rec.url, sequence, extras: zoom },
    {
      type: "transcript",
      title: `${rec.title} transcript`,
      url: rec.url,
      sequence,
      origin: "platform_captions",
      mediaType: "text/vtt",
      extras: { ...zoom, via: "zoom-share-page" },
    },
  ];
}

/**
 * The minutes artifact, plus the recordings linked from the minutes' HTML
 * rendering.
 *
 * @param ctx Plugin context.
 * @param doc The minutes document.
 * @param raw Where to keep the HTML response.
 * @returns Minutes, video and transcript artifacts.
 */
async function minutesArtifacts(
  ctx: PluginContext<DiligentConfig>,
  doc: ApiDocument,
  raw: RawPayload[],
): Promise<Artifact[]> {
  const { baseUrl } = ctx.config;
  // Type 53 reaches the portal only after approval.
  const minutes: Artifact = {
    type: "minutes",
    title: "Minutes",
    url: documentUrl(baseUrl, doc.Id),
    mediaType: "application/pdf",
    stage: "approved",
  };
  if (doc.Html === null || !/^\d+$/u.test(doc.Html)) {
    ctx.log.warn("minutes have no HTML rendering; recording not read", {
      document: doc.Id,
    });
    return [minutes];
  }
  const html = await fetchText(ctx, documentUrl(baseUrl, doc.Html));
  requirePortalDocument(html.text, `minutes ${doc.Html}`);
  raw.push(html.raw);
  return [
    minutes,
    ...findRecordingLinks(html.text).flatMap((rec, n) =>
      recordingArtifacts(rec, n),
    ),
  ];
}

/**
 * The minutes before approval, until the approved ones replace them.
 *
 * @param docs The `meetingDocuments` list.
 * @param url The draft's URL.
 * @returns The draft minutes, or nothing once approved ones exist.
 */
function draftMinutes(docs: ApiDocument[], url: string): Artifact[] {
  return docs.some((d) => d.DocumentType === 53)
    ? []
    : [
        {
          type: "minutes",
          title: "Draft minutes",
          url,
          mediaType: "application/pdf",
          stage: "draft",
        },
      ];
}

/**
 * Reads the items of the HTML agenda.
 *
 * @param ctx Plugin context.
 * @param doc The agenda document.
 * @returns Its items and attachments.
 */
function readAgenda(
  ctx: PluginContext<DiligentConfig>,
  doc: ApiDocument,
): AgendaRecords {
  const html = doc.Html ?? "";
  if (html !== "") {
    requirePortalDocument(html, `agenda ${doc.Id}`);
  }
  const entries = parseAgendaHtml(html, ctx.config.baseUrl);
  if (entries.length === 0) {
    ctx.log.warn("agenda has no entries to read", { document: doc.Id });
  }
  return agendaRecords(entries, (kind) => scheme(ctx.config, kind));
}

/**
 * Reads a portal meeting's documents.
 *
 * @param ctx Plugin context.
 * @param docs The `meetingDocuments` list.
 * @returns Artifacts, agenda items, and extra raw payloads.
 */
export async function readDocuments(
  ctx: PluginContext<DiligentConfig>,
  docs: ApiDocument[],
): Promise<MeetingDocuments> {
  const { baseUrl } = ctx.config;
  const raw: RawPayload[] = [];
  const artifacts: Artifact[] = [];
  let agenda: AgendaRecords = { items: [], attachments: [] };
  let hasMinutes = false;

  for (const doc of docs) {
    const url = documentUrl(baseUrl, doc.Id);
    if (doc.DocumentType === 1) {
      const mediaType = "text/html";
      artifacts.push({ type: "agenda", title: "Agenda", url, mediaType });
      agenda = readAgenda(ctx, doc);
    } else if (doc.DocumentType === 4) {
      const mediaType = "application/pdf";
      artifacts.push({
        type: "packet",
        title: "Agenda Packet",
        url,
        mediaType,
      });
    } else if (doc.DocumentType === 53) {
      hasMinutes = true;
      // oxlint-disable-next-line no-await-in-loop -- at most one minutes document
      artifacts.push(...(await minutesArtifacts(ctx, doc, raw)));
    } else if (doc.DocumentType === 10) {
      hasMinutes = true;
      artifacts.push(...draftMinutes(docs, url));
    } else {
      ctx.log.warn("unknown document type; kept as an attachment", {
        document: doc.Id,
        documentType: doc.DocumentType,
      });
      artifacts.push({ type: "attachment", title: doc.Name, url });
    }
  }
  return {
    artifacts: [...artifacts, ...agenda.attachments],
    agenda,
    hasMinutes,
    raw,
  };
}
