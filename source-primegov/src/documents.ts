/**
 * Turns a listed meeting's compiled documents and video into artifacts.
 */
// cspell:ignore openxmlformats officedocument wordprocessingml
import type { Artifact, ArtifactType } from "@pma/source-sdk";

import type { PrimeGovDocument, PrimeGovMeeting } from "./api.ts";
import { url, type PrimeGovConfig } from "./config.ts";

/** `compileOutputType` values. */
export const OUTPUT = { pdf: 1, word: 2, html: 3 } as const;

const mediaTypes: Record<number, string> = {
  [OUTPUT.pdf]: "application/pdf",
  [OUTPUT.word]:
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  [OUTPUT.html]: "text/html",
};

/**
 * The artifact type a document's template name stands for.
 *
 * @param name e.g. "Agenda", "HTML Packet", "Minutes", "Action Summary".
 * @returns The type; templates the app has no type for are attachments.
 */
export function typeOf(name: string): ArtifactType {
  if (/packet/iu.test(name)) {
    return "packet";
  }
  if (/minutes/iu.test(name)) {
    return "minutes";
  }
  if (/agenda/iu.test(name) && !/cancel/iu.test(name)) {
    return "agenda";
  }
  return "attachment";
}

/**
 * Where the portal serves a document, as its own pages link it.
 *
 * @param config Settings.
 * @param doc The document.
 * @returns The URL.
 */
export function documentUrl(
  config: PrimeGovConfig,
  doc: PrimeGovDocument,
): string {
  if (doc.link !== null && doc.link !== "") {
    return new URL(doc.link, config.baseUrl).href;
  }
  const param =
    doc.templateId === null || doc.templateId <= 0
      ? `compiledMeetingDocumentFileId=${doc.id}`
      : `meetingTemplateId=${doc.templateId}`;
  if (doc.compileOutputType === OUTPUT.html) {
    return url(config, `/Portal/Meeting?${param}`);
  }
  return url(
    config,
    `/Public/CompiledDocument?${param}&compileOutputType=${doc.compileOutputType}`,
  );
}

/**
 * Whether a document is the HTML copy of a file the meeting also has as a
 * PDF or Word file (same template). Only the file is kept as an artifact.
 *
 * @param doc The document.
 * @param all Every document of the meeting.
 * @returns True for an HTML duplicate.
 */
function isHtmlCopy(doc: PrimeGovDocument, all: PrimeGovDocument[]): boolean {
  return (
    doc.compileOutputType === OUTPUT.html &&
    all.some(
      (other) =>
        other !== doc &&
        other.templateId === doc.templateId &&
        other.compileOutputType !== OUTPUT.html,
    )
  );
}

/**
 * The meeting's documents as artifacts.
 *
 * @param config Settings.
 * @param meeting The listed meeting.
 * @returns One artifact per document, HTML copies left out.
 */
export function documentArtifacts(
  config: PrimeGovConfig,
  meeting: PrimeGovMeeting,
): Artifact[] {
  return meeting.documentList
    .filter((doc) => !isHtmlCopy(doc, meeting.documentList))
    .map((doc): Artifact => {
      const artifact: Artifact = {
        type: typeOf(doc.templateName),
        title: doc.templateName.trim(),
        url: documentUrl(config, doc),
        extras: { documentId: doc.id, templateId: doc.templateId },
      };
      const mediaType = mediaTypes[doc.compileOutputType];
      if (mediaType !== undefined) {
        artifact.mediaType = mediaType;
      }
      return artifact;
    });
}

/**
 * The meeting's recording, when the portal links one. Swagit "events" links
 * are the live-stream page for a meeting that has no posted video (closed
 * sessions, cancelled meetings), so they aren't recordings.
 *
 * @param meeting The listed meeting.
 * @returns The video artifact, or undefined.
 */
export function videoArtifact(meeting: PrimeGovMeeting): Artifact | undefined {
  const href = meeting.videoUrl?.trim() ?? "";
  if (href === "" || meeting.swagitId?.startsWith("events/") === true) {
    return undefined;
  }
  if (!/^https?:\/\//iu.test(href)) {
    return undefined;
  }
  return { type: "video", title: "Video", url: href };
}

/**
 * The HTML document to read agenda items from: the agenda, else the packet,
 * else the minutes.
 *
 * @param meeting The listed meeting.
 * @returns The document, or undefined when there is no HTML document.
 */
export function itemsDocument(
  meeting: PrimeGovMeeting,
): PrimeGovDocument | undefined {
  const html = meeting.documentList.filter(
    (d) => d.compileOutputType === OUTPUT.html && d.link === null,
  );
  for (const type of ["agenda", "packet", "minutes"] as const) {
    const doc = html.find((d) => typeOf(d.templateName) === type);
    if (doc !== undefined) {
      return doc;
    }
  }
  return undefined;
}
