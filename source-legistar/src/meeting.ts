/**
 * Turns a Legistar event and its items into a meeting's parts: start time,
 * status, agenda items and artifacts.
 */
import {
  findCitationText,
  zonedToUtc,
  type AgendaItem,
  type Artifact,
  type MeetingStatus,
} from "@pma/source-sdk";

import type {
  LegistarAttachment,
  LegistarEvent,
  LegistarEventItem,
} from "./api.ts";
import { scheme, type LegistarConfig } from "./config.ts";

/**
 * Reads Legistar's `EventTime` as a 24-hour time.
 *
 * @param time e.g. `2:00 PM`, `9:30 a.m.`, or null.
 * @returns e.g. `14:00`, or undefined when there's no readable time.
 */
export function parseTime(time: string | null | undefined): string | undefined {
  const m = /^\s*(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?\s*$/iu.exec(time ?? "");
  if (m === null) {
    return undefined;
  }
  const [, h, min, half] = m;
  const hour = (Number(h) % 12) + (half!.toLowerCase() === "p" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${min}`;
}

/**
 * The event's start as a UTC instant. An event with no readable time starts
 * at local midnight; the date is what matters for listing.
 *
 * @param event The event.
 * @param timeZone The client's zone.
 * @returns ISO 8601 UTC instant.
 */
export function startOf(event: LegistarEvent, timeZone: string): string {
  const date = event.EventDate.slice(0, 10);
  return zonedToUtc(
    `${date}T${parseTime(event.EventTime) ?? "00:00"}`,
    timeZone,
  );
}

/**
 * The event's local date.
 *
 * @param event The event.
 * @returns `YYYY-MM-DD`.
 */
export function dateOf(event: LegistarEvent): string {
  return event.EventDate.slice(0, 10);
}

/**
 * Where clerks mark a cancelled meeting. Legistar has no field for it, so
 * they write it in the comment, location or agenda status.
 *
 * @param event The event.
 * @returns The fields to search, joined.
 */
function notes(event: LegistarEvent): string {
  return [
    event.EventComment,
    event.EventLocation,
    event.EventAgendaStatusName,
  ].join("\n");
}

/**
 * A `http(s)` URL, or undefined.
 *
 * @param value A field that may hold a URL.
 * @returns The trimmed URL.
 */
export function httpOrUndefined(
  value: string | null | undefined,
): string | undefined {
  const v = value?.trim() ?? "";
  return /^https?:\/\/\S+$/iu.test(v) ? v : undefined;
}

/**
 * Status from what the listing alone says: whether it's cancelled.
 *
 * @param event The event.
 * @returns The status, or undefined when the listing doesn't say.
 */
export function listedStatus(event: LegistarEvent): MeetingStatus | undefined {
  const n = notes(event);
  // "Rescheduled" isn't read: clerks write it on the new meeting too
  // ("rescheduled from December 3").
  return /\bcancel+ed\b/iu.test(n) ? "cancelled" : undefined;
}

/**
 * Meeting status per ADR 0003: `held` only when minutes or a recording prove
 * it, never because the date has passed.
 *
 * @param event The event.
 * @returns The status.
 */
export function statusOf(event: LegistarEvent): MeetingStatus {
  const listed = listedStatus(event);
  if (listed !== undefined) {
    return listed;
  }
  const proof = [event.EventMinutesFile, event.EventVideoPath].some(
    (v) => httpOrUndefined(v) !== undefined,
  );
  return proof ? "held" : "scheduled";
}

/**
 * The agenda, minutes and recording.
 *
 * @param event The event.
 * @returns Their artifacts, in that order.
 */
export function eventArtifacts(event: LegistarEvent): Artifact[] {
  const out: Artifact[] = [];
  const agenda = httpOrUndefined(event.EventAgendaFile);
  if (agenda !== undefined) {
    out.push({
      type: "agenda",
      title: "Agenda",
      url: agenda,
      mediaType: "application/pdf",
    });
  }
  const minutes = httpOrUndefined(event.EventMinutesFile);
  if (minutes !== undefined) {
    const final = /^final$/iu.test(event.EventMinutesStatusName?.trim() ?? "");
    out.push({
      type: "minutes",
      title: final ? "Minutes" : "Draft minutes",
      url: minutes,
      mediaType: "application/pdf",
      stage: final ? "approved" : "draft",
    });
  }
  const video = httpOrUndefined(event.EventVideoPath);
  if (video !== undefined) {
    out.push({ type: "video", title: "Video", url: video });
  }
  return out;
}

/**
 * Platform fields worth keeping on an agenda item.
 *
 * @param item The event item.
 * @returns Extras, without empty values.
 */
function itemExtras(item: LegistarEventItem): Record<string, string | boolean> {
  const fields = {
    matterFile: item.EventItemMatterFile,
    matterType: item.EventItemMatterType,
    matterStatus: item.EventItemMatterStatus,
    action: item.EventItemActionName,
    result: item.EventItemPassedFlagName,
    tally: item.EventItemTally,
    mover: item.EventItemMover,
    seconder: item.EventItemSeconder,
  };
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    const t = v?.trim();
    if (t) {
      out[k] = t;
    }
  }
  if (item.EventItemConsent === 1) {
    out.consent = true;
  }
  return out;
}

/**
 * One event item as an agenda item, or undefined when it has no title.
 *
 * @param config Settings.
 * @param item The event item.
 * @returns The agenda item.
 */
export function toAgendaItem(
  config: LegistarConfig,
  item: LegistarEventItem,
): AgendaItem | undefined {
  const title = item.EventItemTitle?.replaceAll(/\s+/gu, " ").trim();
  if (!title) {
    return undefined;
  }
  const order = item.EventItemAgendaNumber?.trim();
  const note = item.EventItemAgendaNote?.trim();
  const closed = /\bexecutive session\b/iu.test(title);
  const authority = closed ? findCitationText(title) : undefined;
  const extras = itemExtras(item);
  const matterId = item.EventItemMatterId;
  const matterName = item.EventItemMatterName?.trim();
  return {
    key: String(item.EventItemId),
    identifiers: [
      { scheme: scheme(config, "event-item"), value: String(item.EventItemId) },
    ],
    ...(order ? { order } : {}),
    title,
    ...(note ? { description: note } : {}),
    ...(closed ? { closed } : {}),
    ...(authority === undefined ? {} : { closedAuthority: authority }),
    ...(matterId === null || matterId === undefined
      ? {}
      : {
          matter: {
            identifiers: [
              { scheme: scheme(config, "matter"), value: String(matterId) },
            ],
            ...(matterName ? { title: matterName } : {}),
          },
        }),
    ...(Object.keys(extras).length === 0 ? {} : { extras }),
  };
}

/**
 * Where an event item sorts: its agenda position, or after every agenda item
 * when it's only on the minutes.
 *
 * @param i The event item.
 * @returns A sort key.
 */
function sequenceOf(i: LegistarEventItem): number {
  return i.EventItemAgendaSequence ?? 1e6 + (i.EventItemMinutesSequence ?? 0);
}

/**
 * Event items in agenda order; items only on the minutes go last.
 *
 * @param items The event items.
 * @returns A sorted copy.
 */
export function inAgendaOrder(
  items: readonly LegistarEventItem[],
): LegistarEventItem[] {
  return items.toSorted(
    (a, b) => sequenceOf(a) - sequenceOf(b) || a.EventItemId - b.EventItemId,
  );
}

/**
 * A matter attachment as an artifact of its agenda item.
 *
 * @param a The attachment.
 * @param key The agenda item's key.
 * @returns The artifact, or undefined without a link.
 */
export function attachmentArtifact(
  a: LegistarAttachment,
  key: string,
): Artifact | undefined {
  const url = httpOrUndefined(a.MatterAttachmentHyperlink);
  if (url === undefined) {
    return undefined;
  }
  const title =
    a.MatterAttachmentName?.trim() ||
    a.MatterAttachmentFileName?.trim() ||
    "Attachment";
  return {
    type: "attachment",
    title,
    url,
    agendaItemKey: key,
    ...(/\.pdf$/iu.test(a.MatterAttachmentFileName ?? "")
      ? { mediaType: "application/pdf" }
      : {}),
    extras: { attachmentId: a.MatterAttachmentId },
  };
}
