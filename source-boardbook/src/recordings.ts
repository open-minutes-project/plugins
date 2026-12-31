import { tidyText } from "@pma/source-sdk";
import type { HTMLElement } from "node-html-parser";

/** A stream announcement requires separate evidence the meeting happened. */
export interface Recording {
  url: string;
  stream: boolean;
}

/**
 * Normalizes individual videos to the host's channel matcher URL, or a
 * district-hosted MP4. Never follow a link supplied by the listing.
 * @param href Published link or decoded ref parameter.
 * @returns A stable recording URL, or undefined for channels and other pages.
 */
export function recordingUrl(href: string): string | undefined {
  const url = URL.parse(href);
  if (
    !url ||
    !/^https?:$/u.test(url.protocol) ||
    url.username ||
    url.password
  ) {
    return undefined;
  }
  const host = url.host.replace(/^(?:www|m)\./u, "");
  let id: string | null | undefined;
  if (host === "youtu.be") {
    id = /^\/([\w-]+)\/?$/u.exec(url.pathname)?.[1];
  } else if (host === "youtube.com") {
    id =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : /^\/(?:live|embed|shorts)\/([\w-]+)\/?$/u.exec(url.pathname)?.[1];
  } else if (/\.mp4$/iu.test(url.pathname)) {
    return url.href;
  }
  return id && /^[\w-]{11}$/u.test(id)
    ? `https://www.youtube.com/watch?v=${id}`
    : undefined;
}

/**
 * BoardBook has separate recording and stream links. Some districts also
 * describe a broadcast in the meeting notes, before it takes place.
 * @param cells The listing row's columns.
 * @returns The explicitly recorded video or a broadcast to check against minutes.
 */
export function findRecording(cells: HTMLElement[]): Recording | undefined {
  for (const a of cells[1]?.querySelectorAll("a[href]") ?? []) {
    if (/^(?:video recording|recorded meeting url)$/iu.test(tidyText(a.text))) {
      const url = recordingUrl(a.getAttribute("href") ?? "");
      if (url) return { url, stream: false };
    }
  }
  for (const note of cells[0]?.querySelectorAll(".checkForUrls") ?? []) {
    if (!/live[- ]streamed via youtube/iu.test(tidyText(note.text))) continue;
    for (const a of note.querySelectorAll("a[href]")) {
      const url = recordingUrl(a.getAttribute("href") ?? "");
      if (url?.startsWith("https://www.youtube.com/watch?"))
        return { url, stream: true };
    }
  }
  return undefined;
}

/**
 * A district can reuse a broadcast for several sessions on one day. A link
 * repeated across dates is ambiguous even when only one date is in range.
 * @param rows Entire organization listing.
 * @returns Links that should be left to the host's channel matcher.
 */
export function reusedRecordings(
  rows: { date: string; recording?: Recording | undefined }[],
): Set<string> {
  const dates = new Map<string, string>();
  const reused = new Set<string>();
  for (const { date, recording } of rows) {
    if (!recording) continue;
    if (dates.has(recording.url) && dates.get(recording.url) !== date)
      reused.add(recording.url);
    dates.set(recording.url, date);
  }
  return reused;
}
