/**
 * Reads agenda items from a meeting's HTML document on the portal
 * (`/Portal/Meeting?meetingTemplateId=…`). PrimeGov builds these pages from the
 * clerk's Word template, so headings and numbering vary by government; only
 * the items PrimeGov itself tracks (`td.agenda-item` with a `data-itemid`) are
 * read, with their attachments.
 */
import { z } from "@pma/source-sdk";
import { parse, type HTMLElement } from "node-html-parser";

const fileSchema = z.object({
  title: z.string().min(1),
  /** Path on the portal, e.g. `/api/compilemeetingattachmenthistory/…`. */
  path: z.string().startsWith("/"),
});

const entrySchema = z.object({
  id: z.string().regex(/^\d+$/u),
  title: z.string().min(1),
  description: z.string().min(1).optional(),
  files: z.array(fileSchema),
});

/** A file attached to an agenda item. */
export type ItemFile = z.infer<typeof fileSchema>;

/** One agenda item as the HTML document shows it. */
export type ItemEntry = z.infer<typeof entrySchema>;

/**
 * Collapses whitespace (including non-breaking spaces) and trims.
 *
 * @param text Text from the page.
 * @returns The tidied text.
 */
export function tidy(text: string): string {
  return text.replaceAll(/[\s\u00A0\u200B]+/gu, " ").trim();
}

/**
 * The attachments listed under an item.
 *
 * @param cell The item's cell.
 * @returns Its files, in page order.
 */
function filesOf(cell: HTMLElement): ItemFile[] {
  return cell
    .querySelectorAll(".item_contents a[href]")
    .map((a) => ({
      title: tidy(a.text) || tidy(a.getAttribute("title") ?? ""),
      path: a.getAttribute("href") ?? "",
    }))
    .filter((f) => f.path.includes("historyattachment") && f.title !== "");
}

/**
 * Reads one item cell: its first paragraph is the title, the rest (presenter,
 * department, time allowed, motion) its description.
 *
 * @param cell A `td.agenda-item`.
 * @returns The item.
 */
function readItem(cell: HTMLElement): ItemEntry {
  const lines = cell.childNodes
    .filter((n): n is HTMLElement => n instanceof Object && "tagName" in n)
    .filter((el) => el.tagName === "P")
    .map((p) => tidy(p.text))
    .filter((t) => t !== "");
  const [title = "", ...rest] = lines;
  return {
    id: cell.attributes["data-itemid"] ?? "",
    title,
    ...(rest.length > 0 ? { description: rest.join("\n") } : {}),
    files: filesOf(cell),
  };
}

/**
 * Reads the agenda items of a meeting's HTML document.
 *
 * @param html The page.
 * @returns The items, in page order; items without a title are skipped.
 * @throws {Error} When the page isn't a meeting document.
 */
export function parseItems(html: string): ItemEntry[] {
  const root = parse(html);
  const cells = root.querySelectorAll("td.agenda-item[data-itemid]");
  // The portal answers a missing document with an error page and status 200.
  if (cells.length === 0 && root.querySelector("#MeetingContents") === null) {
    throw new Error("not a meeting document: no #MeetingContents");
  }
  const entries = cells
    .map((cell) => readItem(cell))
    .filter((e) => e.title !== "");
  return z.array(entrySchema).parse(entries);
}
