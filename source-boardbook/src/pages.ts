/**
 * Parsers for one meeting's pages on BoardBook: the agenda, the Extras page,
 * and the minutes viewers. Each checks its result with a schema, so a
 * redesign fails loudly instead of importing nothing.
 */
// cspell:ignore agendaitemid documentid
import { tidyText, z } from "@pma/source-sdk";
import { parse, type HTMLElement } from "node-html-parser";

import { parseHeading, type MeetingHeading } from "./text.ts";

/** A file linked from an agenda item or the Extras page. */
export interface BoardBookFile {
  id: string;
  name: string;
}

/** One agenda item as BoardBook shows it. */
export interface AgendaEntry {
  id: string;
  /** Parent item ID, or null at the top level. */
  parentId: string | null;
  /** The item's text: a heading such as "6:50 3. Strategic Plan Renewal". */
  text: string;
  description: string | null;
  files: BoardBookFile[];
}

/** What the agenda page says about a meeting. */
export interface AgendaPage extends MeetingHeading {
  items: AgendaEntry[];
  /** Whether the page offers the agenda packet download. */
  hasPacket: boolean;
}

const fileSchema = z.object({
  id: z.string().regex(/^\d+$/u),
  name: z.string().min(1),
});

const agendaPage = z.object({
  date: z.iso.date(),
  time: z.string().optional(),
  timeNote: z.string().min(1).optional(),
  title: z.string().min(1),
  hasPacket: z.boolean(),
  items: z.array(
    z.object({
      id: z.string().regex(/^\d+$/u),
      parentId: z.string().regex(/^\d+$/u).nullable(),
      text: z.string(),
      description: z.string().min(1).nullable(),
      files: z.array(fileSchema),
    }),
  ),
});

/**
 * Reads the file links inside an element.
 *
 * @param el The element.
 * @returns The files, in page order.
 */
function filesIn(el: HTMLElement): BoardBookFile[] {
  return el.querySelectorAll("a[data-documentid]").map((a) => ({
    id: a.attributes["data-documentid"] ?? "",
    name: tidyText(a.querySelector(".fileNameValue")?.text ?? a.text),
  }));
}

/**
 * Whether a page links to a path for the meeting, e.g. its packet download.
 *
 * @param root The parsed page.
 * @param path The path prefix, e.g. `/Public/DownloadAgenda/`.
 * @param meetingId The meeting.
 * @returns True when such a link exists.
 */
function linksTo(root: HTMLElement, path: string, meetingId: string): boolean {
  return root.querySelectorAll("a[href]").some((a) => {
    const href = a.getAttribute("href") ?? "";
    return href.includes(path) && href.endsWith(`meeting=${meetingId}`);
  });
}

/**
 * Parses `/Public/Agenda/{org}?meeting={id}`.
 *
 * @param html The page.
 * @param meetingId The meeting the page is for, to check the packet link.
 * @returns The heading, items and whether a packet exists.
 */
export function parseAgenda(html: string, meetingId: string): AgendaPage {
  const root = parse(html);
  const heading = root.querySelector("#MeetingHeader");
  if (heading === null) {
    throw new Error("agenda page has no #MeetingHeader");
  }
  const table = root.querySelector(".agenda-items-section");
  if (table === null) {
    throw new Error("agenda page has no .agenda-items-section");
  }
  const items = root
    .querySelectorAll("tr.agenda-item-information[data-agendaitemid]")
    .map((tr): AgendaEntry => {
      const parent = /agenda-item-children-of-(\d+)/u.exec(
        tr.getAttribute("class") ?? "",
      )?.[1];
      const descriptionEl = tr.querySelector("div.Description");
      descriptionEl?.querySelector("strong")?.remove();
      const description = tidyText(descriptionEl?.text ?? "");
      return {
        id: tr.attributes["data-agendaitemid"] ?? "",
        parentId: parent === undefined || parent === "0" ? null : parent,
        text: tidyText(tr.querySelector(".form-check")?.text ?? ""),
        description: description === "" ? null : description,
        files: filesIn(tr),
      };
    });
  // An empty agenda still has two rows: the heading, and a blank one.
  if (items.length === 0 && table.querySelectorAll("tr").length > 2) {
    throw new Error("agenda layout changed: rows found, no items read");
  }
  const hasPacket = linksTo(root, "/Public/DownloadAgenda/", meetingId);
  return agendaPage.parse({
    ...parseHeading(tidyText(heading.text)),
    items,
    hasPacket,
  });
}

/**
 * Parses `/Meeting/Supplementals/{org}?meeting={id}`, the "Extras" page
 * (translated agendas, handouts).
 *
 * @param html The page.
 * @returns The files listed.
 */
export function parseExtras(html: string): BoardBookFile[] {
  const root = parse(html);
  const docType = root.querySelector("#docType")?.getAttribute("value");
  if (docType !== "Extras" && docType !== "Supplemental Resources") {
    throw new Error("not an Extras page");
  }
  return z.array(fileSchema).parse(filesIn(root.querySelector("main") ?? root));
}

/**
 * Parses `/Documents/CustomMinutesForMeeting/{org}?meeting={id}`, the viewer
 * for minutes uploaded as a file.
 *
 * @param html The page.
 * @returns The minutes file's ID.
 */
export function parseCustomMinutes(html: string): string {
  const value = parse(html)
    .querySelector("#NewDocumentViewerDocumentID")
    ?.getAttribute("value");
  return z
    .string()
    .regex(/^\d+$/u, "custom minutes page has no document ID")
    .parse(value);
}

/**
 * Checks whether a page of BoardBook's generated minutes has a download.
 *
 * @param html `/Public/Minutes/{org}?meeting={id}` when it answers directly.
 * @param meetingId The meeting.
 * @returns True when the page offers the minutes download.
 * @throws {Error} When it isn't a minutes page.
 */
export function hasGeneratedMinutes(html: string, meetingId: string): boolean {
  const root = parse(html);
  const title = tidyText(root.querySelector("title")?.text ?? "");
  if (!title.startsWith("Public Meeting Minutes")) {
    throw new Error(`not a minutes page: "${title}"`);
  }
  return linksTo(root, "/Public/DownloadMinutes/", meetingId);
}
