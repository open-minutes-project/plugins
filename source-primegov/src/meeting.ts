/**
 * Builds the full meeting record from a listed meeting and its HTML document.
 */
import {
  fetchText,
  zonedToUtc,
  type AgendaItem,
  type Artifact,
  type Meeting,
  type MeetingStatus,
  type RawPayload,
} from "@pma/source-sdk";

import { parseItems } from "./agenda.ts";
import type { PrimeGovMeeting } from "./api.ts";
import { bodyOf, scheme, url, type Ctx } from "./config.ts";
import {
  documentArtifacts,
  documentUrl,
  itemsDocument,
  videoArtifact,
} from "./documents.ts";

/**
 * A listed meeting's start as a UTC instant.
 *
 * @param meeting The listed meeting.
 * @param timeZone The portal's zone.
 * @returns e.g. `2026-11-18T02:00:00Z`.
 */
export function startOf(meeting: PrimeGovMeeting, timeZone: string): string {
  return zonedToUtc(meeting.dateTime.slice(0, 16), timeZone);
}

/**
 * Whether the portal marks a meeting cancelled: by its title ("Cancelled …",
 * or "NO MEETING" on a regular date the body skips, as Multnomah County
 * posts), or by a cancellation notice in place of an agenda.
 *
 * @param meeting The listed meeting.
 * @returns True when cancelled.
 */
export function isCancelled(meeting: PrimeGovMeeting): boolean {
  return (
    /\bcancel+ed\b/iu.test(meeting.title) ||
    /^\s*no meeting\b/iu.test(meeting.title) ||
    meeting.documentList.some((d) => /cancel/iu.test(d.templateName))
  );
}

/**
 * Meeting status per ADR 0003: `held` only when minutes or a recording prove
 * it, never because the date has passed.
 *
 * @param meeting The listed meeting.
 * @param artifacts Its artifacts.
 * @returns The status.
 */
function statusOf(
  meeting: PrimeGovMeeting,
  artifacts: Artifact[],
): MeetingStatus {
  if (isCancelled(meeting)) {
    return "cancelled";
  }
  const proof = artifacts.some(
    (a) => a.type === "minutes" || a.type === "video",
  );
  return proof ? "held" : "scheduled";
}

/**
 * Reads the agenda items, when the meeting has an HTML document.
 *
 * @param ctx Context.
 * @param meeting The listed meeting.
 * @returns Items, their attachments, and the page's raw payload.
 */
async function readItems(
  ctx: Ctx,
  meeting: PrimeGovMeeting,
): Promise<{ items: AgendaItem[]; files: Artifact[]; raw: RawPayload[] }> {
  const doc = itemsDocument(meeting);
  if (doc === undefined) {
    return { items: [], files: [], raw: [] };
  }
  const { config } = ctx;
  const { text, raw } = await fetchText(ctx, documentUrl(config, doc));
  const items: AgendaItem[] = [];
  const files: Artifact[] = [];
  const seen = new Set<string>();
  const entries = parseItems(text);
  // A "NO MEETING" notice has no items, but one that mentions some should.
  if (entries.length === 0 && text.includes("data-itemid")) {
    ctx.log.warn("agenda items found, but none could be read", {
      url: raw.url,
    });
  }
  for (const entry of entries) {
    if (seen.has(entry.id)) {
      continue;
    }
    seen.add(entry.id);
    items.push({
      key: entry.id,
      identifiers: [{ scheme: scheme(config, "item"), value: entry.id }],
      title: entry.title,
      ...(entry.description === undefined
        ? {}
        : { description: entry.description }),
    });
    for (const file of entry.files) {
      files.push({
        type: "attachment",
        title: file.title,
        url: url(config, file.path),
        agendaItemKey: entry.id,
      });
    }
  }
  return { items, files, raw: [raw] };
}

/**
 * The full record of one listed meeting.
 *
 * @param ctx Context.
 * @param ref The ref it was asked for.
 * @param meeting The listed meeting.
 * @returns The meeting and the raw payloads read for it.
 */
export async function buildMeeting(
  ctx: Ctx,
  ref: string,
  meeting: PrimeGovMeeting,
): Promise<{ meeting: Meeting; raw: RawPayload[] }> {
  const { config } = ctx;
  const { items, files, raw } = await readItems(ctx, meeting);
  const video = videoArtifact(meeting);
  const artifacts = [
    ...documentArtifacts(config, meeting),
    ...(video === undefined ? [] : [video]),
    ...files,
  ];
  const location = meeting.location?.trim() ?? "";
  const title = meeting.title.trim();
  return {
    meeting: {
      ref,
      identifiers: [
        { scheme: scheme(config, "meeting"), value: String(meeting.id) },
      ],
      bodies: [bodyOf(config, meeting.committeeId)],
      title,
      status: statusOf(meeting, artifacts),
      start: startOf(meeting, config.timeZone),
      timeZone: config.timeZone,
      ...(location === "" ? {} : { location }),
      // Executive sessions are their own meetings, titled "Executive Session".
      closed: /executive session/iu.test(title),
      sourceUrl: url(config, "/public/portal"),
      agendaItems: items,
      artifacts,
      extras: { meetingTypeId: meeting.meetingTypeId },
    },
    raw,
  };
}
