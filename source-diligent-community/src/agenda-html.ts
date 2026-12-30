/**
 * Parses a portal agenda's HTML into numbered entries. The portal marks each
 * heading and item with an anchor (`AgendaHeading{id}`, `AgendaItem{id}`) at
 * the top of an `<li>`, followed by a table whose first visible cell is the
 * number and whose second holds the title, description and document links.
 * Entries under a heading sit in a nested `<ol>`.
 */
import type { Element } from "domhandler";
import { DomUtils, parseDocument } from "htmlparser2";

import { ancestor, childTag, firstRowCells, text } from "./dom.ts";

/** A document link on an agenda entry. */
export interface AgendaLink {
  /** Absolute URL of the document. */
  url: string;
  /** The link's text, or the file name when the text is empty. */
  title: string;
}

/** One numbered entry on a portal agenda: a heading or an item under one. */
export interface ParsedAgendaEntry {
  /** `heading` or `item`, from the anchor name the portal writes. */
  kind: "heading" | "item";
  /** The portal's numeric ID for the entry. */
  id: string;
  /** Number as printed, e.g. `"2.3"`. */
  order?: string;
  title: string;
  /** Further paragraphs, e.g. the presenter or the purpose. */
  description?: string;
  /** ID of the heading this entry sits under, if any. */
  parentId?: string;
  /** Documents linked from this entry (not from entries under it). */
  links: AgendaLink[];
}

const entryAnchor = /^Agenda(Heading|Item)(\d+)$/u;
const blockTags = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6"]);

/**
 * Whether a link points at a portal document (`/document/…`).
 *
 * @param a An `<a>` element.
 * @returns True for document links, relative or on the portal's host.
 */
function isRelativeDocumentLink(a: Element): boolean {
  return (a.attribs.href ?? "").startsWith("/document/");
}

/**
 * Whether a block's text all comes from document links, i.e. it's an
 * attachment line rather than prose.
 *
 * @param block A paragraph or heading.
 * @returns True when every non-blank text is inside a document link.
 */
function isOnlyDocumentLinks(block: Element): boolean {
  const links = DomUtils.findAll(
    (e) => e.name === "a" && isRelativeDocumentLink(e),
    block.children,
  );
  const linked = links.map((a) => text(a)).join("");
  return (
    links.length > 0 &&
    text(block).replaceAll(" ", "") === linked.replaceAll(" ", "")
  );
}

/**
 * Document links in a cell.
 *
 * @param cell The cell to search.
 * @param baseUrl The portal's base URL, to make links absolute.
 * @returns The links, in order, without duplicates.
 */
function documentLinks(cell: Element, baseUrl: string): AgendaLink[] {
  const origin = new URL(baseUrl).origin;
  const links: AgendaLink[] = [];
  for (const a of DomUtils.findAll((e) => e.name === "a", cell.children)) {
    const href = a.attribs.href ?? "";
    if (!URL.canParse(href, `${baseUrl}/`)) {
      continue;
    }
    const url = new URL(href, `${baseUrl}/`);
    if (
      url.origin !== origin ||
      !url.pathname.startsWith("/document/") ||
      links.some((l) => l.url === url.href)
    ) {
      continue;
    }
    const label = text(a) || (a.attribs.title ?? "").trim();
    links.push({ url: url.href, title: label || url.href });
  }
  return links;
}

/**
 * Whether a block is in a sign-up list of public speakers. Those tables name
 * private people, whom the archive never names, so they're left out; the
 * agenda document still has them.
 *
 * @param block A paragraph or heading.
 * @param cell The entry's body cell.
 * @param title The entry's title, e.g. `Testimony List`.
 * @returns True when the block should be left out.
 */
function isSpeakerList(block: Element, cell: Element, title: string): boolean {
  return (
    /testimony|public comment|speaker/iu.test(title) &&
    ancestor(block, "td") !== cell
  );
}

/**
 * Title, description and links from an entry's body cell.
 *
 * @param cell The cell after the number.
 * @param baseUrl The portal's base URL.
 * @returns The parts, or undefined when the cell has no text.
 */
function readBody(
  cell: Element,
  baseUrl: string,
): Pick<ParsedAgendaEntry, "title" | "description" | "links"> | undefined {
  const blocks = DomUtils.findAll(
    (e) => blockTags.has(e.name) && e.attribs["aria-hidden"] !== "true",
    cell.children,
  ).filter((b) => text(b) !== "");
  const [titleBlock, ...rest] = blocks;
  if (titleBlock === undefined) {
    return undefined;
  }
  // Paragraphs that are only an attachment link are listed as links, not
  // repeated in the description.
  const description = rest
    .filter(
      (b) =>
        !isOnlyDocumentLinks(b) && !isSpeakerList(b, cell, text(titleBlock)),
    )
    .map((b) => text(b));
  return {
    title: text(titleBlock),
    ...(description.length === 0
      ? {}
      : { description: description.join("\n") }),
    links: documentLinks(cell, baseUrl),
  };
}

/**
 * The ID of the nearest enclosing entry.
 *
 * @param li The entry's `<li>`.
 * @param ids IDs of the `<li>`s seen so far.
 * @returns The parent's ID, or undefined at the top level.
 */
function parentEntryId(
  li: Element,
  ids: ReadonlyMap<Element, string>,
): string | undefined {
  let parent = ancestor(li, "li");
  while (parent !== undefined && !ids.has(parent)) {
    parent = ancestor(parent, "li");
  }
  return parent === undefined ? undefined : ids.get(parent);
}

/**
 * Checks that HTML is a document the portal made, not an error page: it marks
 * its documents in their keywords, and an agenda's entries with anchors.
 *
 * @param html The HTML.
 * @param what What it should be, for the error.
 * @throws {Error} When it's something else.
 */
export function requirePortalDocument(html: string, what: string): void {
  if (!/iCompass-Open-Document|name="Agenda(?:Heading|Item)\d/u.test(html)) {
    throw new Error(`${what} isn't a portal document`);
  }
}

/**
 * Parses a portal agenda's HTML into its numbered entries.
 *
 * @param html The agenda's HTML.
 * @param baseUrl The portal's base URL, for absolute document links.
 * @returns The entries in document order.
 */
export function parseAgendaHtml(
  html: string,
  baseUrl: string,
): ParsedAgendaEntry[] {
  const anchors = DomUtils.findAll(
    (e) => e.name === "a" && entryAnchor.test(e.attribs.name ?? ""),
    parseDocument(html).children,
  );
  const ids = new Map<Element, string>();
  const entries: ParsedAgendaEntry[] = [];
  for (const anchor of anchors) {
    const [, kind = "", id = ""] =
      entryAnchor.exec(anchor.attribs.name ?? "") ?? [];
    const li = ancestor(anchor, "li");
    const table = li === undefined ? undefined : childTag(li, "table");
    const [numberCell, bodyCell] =
      table === undefined ? [] : firstRowCells(table);
    const body =
      bodyCell === undefined ? undefined : readBody(bodyCell, baseUrl);
    if (li === undefined || body === undefined) {
      continue;
    }
    ids.set(li, id);
    const order = numberCell === undefined ? "" : text(numberCell);
    const parentId = parentEntryId(li, ids);
    entries.push({
      kind: kind === "Heading" ? "heading" : "item",
      id,
      ...(order === "" ? {} : { order: order.replace(/\.$/u, "") }),
      ...body,
      ...(parentId === undefined ? {} : { parentId }),
    });
  }
  if (anchors.length > 0 && entries.length === 0) {
    throw new Error("agenda layout changed: entries found, none read");
  }
  return entries;
}
