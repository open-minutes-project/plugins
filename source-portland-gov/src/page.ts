/**
 * Reads one agenda page and the sessions on it.
 *
 * The page title names the agenda ("December 16-17, 2026 Council agenda");
 * the notes under it start with the meeting place in bold. Each session is a
 * `.relation--type-council-session` block whose `<time datetime>` is the UTC
 * start, followed by an embedded YouTube video, and after the meeting a
 * "Session status" ("Adjourned"), the members in attendance and the clerk's
 * notes. Its agenda items follow (see `items.ts`).
 */
import { tidyText } from "@pma/source-sdk";
import type { Artifact, Meeting, MeetingStatus } from "@pma/source-sdk";
import { parse, type HTMLElement } from "node-html-parser";

import { blockText, fieldItems, fieldText } from "./html.ts";
import { parseItems } from "./items.ts";
import { cancelledPattern } from "./listing.ts";
import { bodyId, COUNCIL, identifier, type AgendaPath } from "./paths.ts";

/** One session on a page, still as markup. */
export interface SessionBlock {
  /** The session's relation ID. */
  id: string;
  /** UTC start. */
  start: string;
  el: HTMLElement;
}

/** An agenda page. */
export interface AgendaPage {
  url: string;
  path: AgendaPath;
  title: string;
  /** City Council, or the committee's name. */
  bodyName: string;
  location?: string;
  /** Minutes the agenda notes link ("Meeting minutes"), for every session. */
  minutes: Artifact[];
  sessions: SessionBlock[];
}

/** A committee's term in its name: "(January 15, 2025 - March 30, 2026)". */
const termPattern = /\s*\([^()]*\d{4}[^()]*\)\s*$/u;

/**
 * The committee's name, from the breadcrumb link to its landing page.
 *
 * @param root The page.
 * @param path The page's path.
 * @param title The page title, as a fallback.
 * @returns e.g. "Public Works Committee".
 */
function bodyName(root: HTMLElement, path: AgendaPath, title: string): string {
  if (path.body === COUNCIL) {
    return "City Council";
  }
  const landing = `/council/agenda/${path.body}`;
  const crumb = root
    .querySelectorAll("a[href]")
    .find((a) => (a.getAttribute("href") ?? "").endsWith(landing));
  const name =
    crumb === undefined
      ? title
          .replace(/^[A-Za-z]+ \d{1,2}(?:-[A-Za-z ]*\d{1,2})?, \d{4}\s*/u, "")
          .replace(/\s*agenda\b.*$/iu, "")
      : tidyText(crumb.text);
  return name.replace(termPattern, "");
}

/**
 * Minutes the agenda notes link, on the city's records site.
 *
 * @param notes The agenda notes field.
 * @param url The page, for relative links.
 * @returns `minutes` artifacts.
 */
function minutesLinks(notes: HTMLElement, url: string): Artifact[] {
  return notes
    .querySelectorAll("a[href]")
    .filter((a) => /\bminutes\b/iu.test(a.text))
    .map((a) => ({
      type: "minutes",
      title: tidyText(a.text),
      url: new URL(a.getAttribute("href") ?? "", url).href,
    }));
}

/**
 * Parses an agenda page.
 *
 * @param html The page.
 * @param url Its URL.
 * @param path What its path says.
 * @returns The page and its sessions.
 * @throws {Error} When there's no page title: the markup changed.
 */
export function parsePage(
  html: string,
  url: string,
  path: AgendaPath,
): AgendaPage {
  const root = parse(html);
  const title = tidyText(root.querySelector("h1")?.text ?? "");
  if (title === "") {
    throw new Error(`${url}: no page title`);
  }
  const notes = root.querySelector(".field--name-field-council-agenda-notes");
  const place = notes?.querySelector("p strong") ?? null;
  const location = place === null ? "" : tidyText(place.text);
  const sessions = root
    .querySelectorAll(".relation--type-council-session")
    .flatMap((el): SessionBlock[] => {
      const id = /^relation-(\d+)$/u.exec(el.getAttribute("id") ?? "")?.[1];
      const datetime = el
        .querySelector("time[datetime]")
        ?.getAttribute("datetime");
      return id === undefined || datetime === undefined
        ? []
        : [{ id, start: new Date(datetime).toISOString(), el }];
    });
  return {
    url,
    path,
    title,
    bodyName: bodyName(root, path, title),
    ...(/\d/u.test(location) ? { location } : {}),
    minutes:
      notes === null || notes === undefined ? [] : minutesLinks(notes, url),
    sessions,
  };
}

/**
 * The session's YouTube video.
 *
 * @param el The session block.
 * @returns A `video` artifact, or undefined.
 */
function video(el: HTMLElement): Artifact | undefined {
  const frame = el.querySelector(
    ".field--name-field-council-session-video iframe[src]",
  );
  const src = frame?.getAttribute("src") ?? "";
  const id = /youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/u.exec(src)?.[1];
  if (frame === null || frame === undefined || id === undefined) {
    return undefined;
  }
  const label = tidyText(frame.getAttribute("title") ?? "").replace(
    /^YouTube \|\s*/u,
    "",
  );
  return {
    type: "video",
    title: label === "" ? "Video" : label,
    url: `https://www.youtube.com/watch?v=${id}`,
    extras: { youtubeId: id },
  };
}

/**
 * The session's agenda as an inline artifact, so the host can tell when it
 * changes. Drupal's per-render view IDs are taken out so an unchanged agenda
 * hashes the same.
 *
 * @param el The session block.
 * @param url The session's place on the page.
 * @returns The artifact.
 */
function agenda(el: HTMLElement, url: string): Artifact {
  const html = el.outerHTML.replaceAll(/\s*js-view-dom-id-[0-9a-f]+/gu, "");
  return {
    type: "agenda",
    title: "Agenda",
    url,
    mediaType: "text/html",
    inline: { mediaType: "text/html", text: html },
  };
}

/**
 * The session's status. "Adjourned" proves it was held; a cancelled agenda or
 * session says so; otherwise a recorded action proves it was held.
 *
 * @param page The agenda page.
 * @param sessionStatus The "Session status" field.
 * @param acted Whether any item has an action or vote.
 * @returns The status.
 */
function status(
  page: AgendaPage,
  sessionStatus: string | undefined,
  acted: boolean,
): MeetingStatus {
  if (/adjourned|recessed/iu.test(sessionStatus ?? "")) {
    return "held";
  }
  // A cancelled agenda's items are marked "Rescheduled": the title wins.
  if (cancelledPattern.test(`${sessionStatus ?? ""} ${page.title}`)) {
    return "cancelled";
  }
  return acted ? "held" : "scheduled";
}

/**
 * Builds the meeting for one session.
 *
 * @param page The agenda page.
 * @param session The session.
 * @param timeZone The city's zone.
 * @returns The meeting, less its ref.
 */
export function sessionMeeting(
  page: AgendaPage,
  session: SessionBlock,
  timeZone: string,
): Omit<Meeting, "ref"> {
  const { el } = session;
  const items = parseItems(el, page.url);
  const sessionStatus = fieldText(el, "field-session-status");
  const notesField = el.querySelector(".field--name-field-session-notes");
  const notes = notesField === null ? "" : blockText(notesField);
  const attendance = fieldItems(el, "field-council-in-attendance");
  const recording = video(el);
  return {
    identifiers: [identifier("session", session.id)],
    bodies: [bodyId(page.path.body)],
    title: page.bodyName,
    status: status(page, sessionStatus, items.acted),
    start: session.start,
    timeZone,
    ...(page.location === undefined ? {} : { location: page.location }),
    closed: false,
    sourceUrl: page.url,
    agendaItems: items.agendaItems,
    artifacts: [
      agenda(el, `${page.url}#relation-${session.id}`),
      ...(recording === undefined ? [] : [recording]),
      ...page.minutes,
      ...items.artifacts,
    ],
    extras: {
      agendaTitle: page.title,
      ...(sessionStatus === undefined ? {} : { sessionStatus }),
      ...(attendance.length === 0 ? {} : { inAttendance: attendance }),
      ...(notes === "" ? {} : { sessionNotes: notes }),
    },
  };
}
