/**
 * Finds the Zoom cloud recording linked at the end of portal minutes.
 */
import { DomUtils, parseDocument } from "htmlparser2";

import { ancestor, text } from "./dom.ts";

/** A Zoom cloud recording linked from minutes. */
export interface RecordingLink {
  url: string;
  /** The link text, e.g. "Meeting Recording". */
  title: string;
  /** The passcode printed next to the link, if any. */
  passcode?: string;
}

/**
 * A recording's label: the link text, unless it's empty or just the URL.
 *
 * @param linkText The link's text.
 * @returns The label.
 */
function recordingTitle(linkText: string): string {
  return linkText === "" || /^https?:\/\//iu.test(linkText)
    ? "Meeting Recording"
    : linkText;
}

/**
 * Whether a URL is a Zoom cloud recording (`…zoom.us/rec/…`). Zoom meeting
 * links (`/j/…`) are invitations, not recordings.
 *
 * @param url The URL.
 * @returns True for recordings.
 */
function isZoomRecording(url: URL): boolean {
  return (
    /(?:^|\.)zoom\.us$/u.test(url.hostname) && url.pathname.startsWith("/rec/")
  );
}

/**
 * Finds Zoom cloud recording links in minutes HTML.
 *
 * @param html The minutes' HTML.
 * @returns The recordings, in order, without duplicates.
 */
export function findRecordingLinks(html: string): RecordingLink[] {
  const doc = parseDocument(html);
  const links: RecordingLink[] = [];
  for (const a of DomUtils.findAll((e) => e.name === "a", doc.children)) {
    const href = a.attribs.href?.trim() ?? "";
    const url = URL.canParse(href) ? new URL(href) : undefined;
    if (
      url === undefined ||
      !isZoomRecording(url) ||
      links.some((l) => l.url === url.href)
    ) {
      continue;
    }
    // A passcode, when there is one, is printed in the link's paragraph or
    // the one after it.
    const block = ancestor(a, "p") ?? a;
    const next = DomUtils.nextElementSibling(block);
    const around = text(next === null ? [block] : [block, next]);
    const passcode = /passcode:?\s*(\S+)/iu.exec(around)?.[1];
    links.push({
      url: url.href,
      title: recordingTitle(text(a)),
      ...(passcode === undefined ? {} : { passcode }),
    });
  }
  return links;
}
