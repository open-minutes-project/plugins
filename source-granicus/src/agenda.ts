/**
 * Reads a generated agenda (`GeneratedAgendaViewer.php`): a centered heading
 * with the date and a time, then items as small tables, or as bold, underlined
 * text when they have no number. What belongs to an item (sub-items and
 * attachments) is in the `blockquote` after it.
 */
import { readClockTime, tidyText, z } from "@pma/source-sdk";
import { HTMLElement, parse, TextNode } from "node-html-parser";

import { parseDate } from "./text.ts";

const itemSchema = z.object({
  /** Unique within the agenda. */
  key: z.string().min(1),
  /** Granicus's ID, on items linked to a point in the recording. */
  metaId: z.string().regex(/^\d+$/u).optional(),
  /** e.g. `R.1`, or `III.a` for a lettered sub-item. */
  order: z.string().min(1).optional(),
  title: z.string().min(1),
  /** Set on a section's heading: at the top level, and `II` or unnumbered. */
  section: z.literal(true).optional(),
});

const fileSchema = z.object({
  title: z.string().min(1),
  url: z.url(),
  /** The item it's attached to; none for the agenda's own files. */
  itemKey: z.string().min(1).optional(),
});

const agendaSchema = z.object({
  /** The heading's date, `YYYY-MM-DD`. */
  date: z.iso.date(),
  /** The heading's time, `HH:mm`. */
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/u)
    .optional(),
  items: z.array(itemSchema),
  files: z.array(fileSchema),
  /** Text after the heading that is neither an item nor a file. */
  unread: z.array(z.string().min(1)),
});

/** One agenda item. */
export type AgendaEntry = z.infer<typeof itemSchema>;

/** A file attached to an agenda. */
export type AgendaFile = z.infer<typeof fileSchema>;

/** What a generated agenda says. */
export type Agenda = z.infer<typeof agendaSchema>;

/** What was found so far. */
interface Found {
  baseUrl: string;
  items: AgendaEntry[];
  files: AgendaFile[];
  unread: string[];
}

/**
 * An item's number. Sub-items lettered a, b, c take their parent's number too,
 * since every section starts again at a.
 *
 * @param label The number as printed, e.g. `III.`, `a.` or `R.1`.
 * @param parent The item it's under.
 * @returns e.g. `III`, `III.a` or `R.1`; undefined when there's no number.
 */
export function orderOf(
  label: string,
  parent: AgendaEntry | undefined,
): string | undefined {
  const own = tidyText(label).replace(/\.$/u, "");
  if (own === "") {
    return undefined;
  }
  return /^[a-z]$/u.test(own) && parent?.order !== undefined
    ? `${parent.order}.${own}`
    : own;
}

/**
 * Notes text that isn't read, if there is any.
 *
 * @param text The text.
 * @param found Where it's noted.
 */
function leaveUnread(text: string, found: Found): void {
  const rest = tidyText(text);
  if (rest !== "") {
    found.unread.push(rest);
  }
}

/**
 * Adds an item.
 *
 * @param cell What holds its title.
 * @param order Its number, if it has one.
 * @param parent The item it's under.
 * @param found Where it goes.
 * @returns The item.
 */
function addItem(
  cell: HTMLElement,
  order: string | undefined,
  parent: AgendaEntry | undefined,
  found: Found,
): AgendaEntry {
  const name = cell.querySelector("a[name]")?.getAttribute("name") ?? "";
  const metaId = /^agenda(\d+)$/u.exec(name)?.[1];
  const item: AgendaEntry = {
    key: metaId ?? `item-${found.items.length + 1}`,
    title: tidyText(cell.text),
  };
  if (metaId !== undefined) {
    item.metaId = metaId;
  }
  if (order !== undefined) {
    item.order = order;
  }
  // cspell:ignore IVXL
  if (parent === undefined && /^[IVXL]*$/u.test(order ?? "")) {
    item.section = true;
  }
  found.items.push(item);
  return item;
}

/**
 * Reads an item's table.
 *
 * @param table The table.
 * @param parent The item it's under.
 * @param found Where the item goes.
 * @returns The item, or undefined for a table that isn't one.
 */
function readItem(
  table: HTMLElement,
  parent: AgendaEntry | undefined,
  found: Found,
): AgendaEntry | undefined {
  const label = table.querySelector("td.numberspace");
  const cell = label?.nextElementSibling;
  if (!label || !cell || tidyText(cell.text) === "") {
    leaveUnread(table.text, found);
    return undefined;
  }
  const rest = tidyText(table.text)
    .replace(tidyText(label.text), "")
    .replace(tidyText(cell.text), "");
  leaveUnread(rest, found);
  return addItem(cell, orderOf(label.text, parent), parent, found);
}

/**
 * Reads a block that isn't a table: attached files, or an item without a
 * number, which is all bold and underlined.
 *
 * @param block The block.
 * @param parent The item it's under.
 * @param found Where files and the item go.
 * @returns The item, or undefined when the block isn't one.
 */
function readBlock(
  block: HTMLElement,
  parent: AgendaEntry | undefined,
  found: Found,
): AgendaEntry | undefined {
  const links = block.querySelectorAll('a[name^="document"]');
  const text = tidyText(block.text);
  if (links.length === 0) {
    const bold = block.querySelector("strong u, b u, u strong, u b");
    if (text !== "" && bold && tidyText(bold.text) === text) {
      return addItem(block, undefined, parent, found);
    }
    leaveUnread(text, found);
    return undefined;
  }
  let rest = text;
  for (const a of links) {
    rest = rest.replace(tidyText(a.text), "");
    found.files.push({
      title: tidyText(a.text) || "Attachment",
      url: new URL(a.getAttribute("href") ?? "", found.baseUrl).href,
      ...(parent === undefined ? {} : { itemKey: parent.key }),
    });
  }
  leaveUnread(rest, found);
  return undefined;
}

/** What's around an agenda's items: the heading is read on its own. */
const around = new Set(["CENTER", "SCRIPT", "STYLE"]);

/**
 * Reads the items and files directly under a node, and what's under each.
 *
 * @param node The agenda, or the `blockquote` after an item.
 * @param parent The item it's under.
 * @param found Where items and files go.
 */
function walk(
  node: HTMLElement,
  parent: AgendaEntry | undefined,
  found: Found,
): void {
  let last = parent;
  for (const child of node.childNodes) {
    if (!(child instanceof HTMLElement)) {
      if (child instanceof TextNode) {
        leaveUnread(child.text, found);
      }
    } else if (child.tagName === "TABLE") {
      last = readItem(child, parent, found) ?? last;
    } else if (child.tagName === "BLOCKQUOTE") {
      walk(child, last, found);
    } else if (!around.has(child.tagName)) {
      last = readBlock(child, parent, found) ?? last;
    }
  }
}

/**
 * Reads a generated agenda.
 *
 * @param html The page.
 * @param baseUrl The site's origin.
 * @returns Its date, time, items and attached files, and any text left unread.
 */
export function parseAgenda(html: string, baseUrl: string): Agenda {
  const root = parse(html);
  const heading = root.querySelector("center");
  const lines = (heading?.structuredText ?? "").split("\n");
  const found: Found = { baseUrl, items: [], files: [], unread: [] };
  walk(root, undefined, found);
  const itemTables = root.querySelectorAll("td.numberspace").length;
  const links = root.querySelectorAll('a[name^="document"]').length;
  if (itemTables > 0 && found.items.length === 0) {
    throw new Error("agenda layout changed: items found but none read");
  }
  if (links !== found.files.length) {
    throw new Error("agenda layout changed: attachments outside any item");
  }
  return agendaSchema.parse({
    date: lines.map((l) => parseDate(l)).find((d) => d !== undefined),
    time: lines.map((l) => readClockTime(l)).find((t) => t !== undefined),
    items: found.items,
    files: found.files,
    unread: found.unread,
  });
}
