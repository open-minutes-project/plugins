/**
 * Turns CivicClerk events into meeting records.
 */
import {
  zonedToUtc,
  type Artifact,
  type ArtifactType,
  type Meeting,
  type MeetingListing,
  type MeetingStatus,
} from "@pma/source-sdk";

import { fileUrl, localStart, type ApiEvent, type ApiFile } from "./api.ts";
import {
  categoryBody,
  portalBase,
  scheme,
  type CivicClerkConfig,
} from "./config.ts";

const cancelled = /\bcancel+ed\b/iu;
const cancelledSuffix = /\s*[-–:]\s*cancel+ed\s*$/iu;

/** Artifact types by the portal's file type labels. */
const fileTypes: ReadonlyMap<string, ArtifactType> = new Map([
  ["agenda", "agenda"],
  ["agenda packet", "packet"],
  ["minutes", "minutes"],
]);

/**
 * Whether the portal marks an event cancelled, in its name, description or
 * agenda name.
 *
 * @param event The event.
 * @returns True when cancelled.
 */
export function isCancelled(event: ApiEvent): boolean {
  return [event.eventName, event.eventDescription, event.agendaName].some(
    (text) => text !== null && text !== undefined && cancelled.test(text),
  );
}

/**
 * The event's title, without a trailing "- CANCELLED" (status says so).
 *
 * @param event The event.
 * @returns The title.
 */
function title(event: ApiEvent): string {
  return event.eventName.replace(cancelledSuffix, "").trim();
}

/**
 * The event's recording, from its external media URL or YouTube video ID.
 *
 * @param event The event.
 * @returns The recording's URL, if any.
 */
function videoUrl(event: ApiEvent): string | undefined {
  const external = event.externalMediaUrl?.trim() ?? "";
  if (/^https?:\/\//iu.test(external)) {
    return external;
  }
  const youtube = event.youtubeVideoId?.trim() ?? "";
  return youtube === ""
    ? undefined
    : `https://www.youtube.com/watch?v=${encodeURIComponent(youtube)}`;
}

/**
 * The event's published files, in the portal's order.
 *
 * @param event The event.
 * @returns The files.
 */
function files(event: ApiEvent): ApiFile[] {
  return (event.publishedFiles ?? []).toSorted(
    (a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.fileId - b.fileId,
  );
}

/**
 * Whether an event has nothing published: no files and no recording.
 *
 * @param event The event.
 * @returns True when empty.
 */
export function isEmpty(event: ApiEvent): boolean {
  return files(event).length === 0 && videoUrl(event) === undefined;
}

/**
 * One published file as an artifact.
 *
 * @param config Settings.
 * @param file The file.
 * @returns The artifact.
 */
function fileArtifact(config: CivicClerkConfig, file: ApiFile): Artifact {
  const type = fileTypes.get(file.type.trim().toLowerCase()) ?? "attachment";
  const name = file.name?.trim() ?? "";
  const artifact: Artifact = {
    type,
    title: name === "" ? file.type : name,
    url: fileUrl(config, file.fileId),
    mediaType: "application/pdf",
    extras: { fileId: file.fileId, fileType: file.type },
  };
  if (type === "minutes" && /\bdraft\b/iu.test(name)) {
    artifact.stage = "draft";
  }
  return artifact;
}

/**
 * A trimmed address part.
 *
 * @param s The part, possibly missing.
 * @returns The trimmed text, empty when missing.
 */
function clean(s: string | null | undefined): string {
  return s?.trim() ?? "";
}

/**
 * The event's location, from its address parts.
 *
 * @param event The event.
 * @returns One line, or undefined when there is none.
 */
function location(event: ApiEvent): string | undefined {
  const l = event.eventLocation;
  if (!l) {
    return undefined;
  }
  const stateZip = [clean(l.state), clean(l.zipCode)]
    .filter((s) => s !== "")
    .join(" ");
  const parts = [
    clean(l.address1),
    clean(l.address2),
    clean(l.city),
    stateZip,
  ].filter((s) => s !== "");
  return parts.length === 0 ? undefined : parts.join(", ");
}

/**
 * The listing for an event.
 *
 * @param config Settings.
 * @param event The event.
 * @returns The listing; its ref is the event ID.
 */
export function eventListing(
  config: CivicClerkConfig,
  event: ApiEvent,
): MeetingListing {
  const listing: MeetingListing = {
    ref: String(event.id),
    title: title(event),
    start: zonedToUtc(localStart(event), config.timeZone),
    bodies: [categoryBody(event.eventCategoryId)],
  };
  if (isCancelled(event)) {
    listing.status = "cancelled";
  }
  return listing;
}

/**
 * The full meeting record for an event.
 *
 * @param config Settings.
 * @param event The event.
 * @returns The meeting.
 */
export function eventMeeting(
  config: CivicClerkConfig,
  event: ApiEvent,
): Meeting {
  const artifacts = files(event).map((f) => fileArtifact(config, f));
  const video = videoUrl(event);
  if (video !== undefined) {
    artifacts.push({ type: "video", title: "Video", url: video });
  }
  // Minutes or a recording prove the meeting happened; a date doesn't.
  let status: MeetingStatus = artifacts.some(
    (a) => a.type === "minutes" || a.type === "video",
  )
    ? "held"
    : "scheduled";
  if (isCancelled(event)) {
    status = "cancelled";
  }
  const where = location(event);
  return {
    ref: String(event.id),
    identifiers: [{ scheme: scheme(config, "event"), value: String(event.id) }],
    bodies: [categoryBody(event.eventCategoryId)],
    title: title(event),
    status,
    start: zonedToUtc(localStart(event), config.timeZone),
    timeZone: config.timeZone,
    ...(where === undefined ? {} : { location: where }),
    closed: false,
    sourceUrl: `${portalBase(config)}/event/${event.id}/files`,
    agendaItems: [],
    artifacts,
    extras: {
      categoryId: event.eventCategoryId,
      ...(event.categoryName ? { categoryName: event.categoryName } : {}),
      ...(event.agendaId ? { agendaId: event.agendaId } : {}),
    },
  };
}
