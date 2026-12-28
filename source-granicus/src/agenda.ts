/**
 * Reads a generated agenda (`GeneratedAgendaViewer.php`): a centered heading
 * with the date and a time, then items as small tables. What belongs to an
 * item (sub-items and attachments) is in the `blockquote` after it.
 */
import { z } from "@pma/source-sdk";
import { HTMLElement, parse } from "node-html-parser";

import { parseDate, parseTime, tidy } from "./text.ts";

const itemSchema = z.object({
  /** Unique within the agenda. */
  key: z.string().min(1),
  /** Granicus's ID, on items linked to a point in the recording. */
  metaId: z.string().regex(/^\d+$/u).optional(),
  /** e.g. `R.1`, or `III.a` for a lettered sub-item. */
  order: z.string().min(1).optional(),
  title: z.string().min(1),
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
});

/** One agenda item. */
export type AgendaEntry = z.infer<typeof itemSchema>;

/** A file attached to an agenda. */
export type AgendaFile = z.infer<typeof fileSchema>;

/** What a generated agenda says. */
export type Agenda = z.infer<typeof agendaSchema>;

/** Items and files found so far. */
interface Found {
  baseUrl: string;
  items: AgendaEntry[];
  files: AgendaFile[];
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
  const own = tidy(label).replace(/\.$/u, "");
  if (own === "") {
    return undefined;
  }
  return /^[a-z]$/u.test(own) && parent?.order !== undefined
    ? `${parent.order}.${own}`
    : own;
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
  const title = tidy(cell?.text ?? "");
  if (!label || !cell || title === "") {
    return undefined;
  }
  const name = cell.querySelector("a[name]")?.getAttribute("name") ?? "";
  const metaId = /^agenda(\d+)$/u.exec(name)?.[1];
  const order = orderOf(label.text, parent);
  const item: AgendaEntry = {
    key: metaId ?? `item-${found.items.length + 1}`,
    title,
    ...(metaId === undefined ? {} : { metaId }),
    ...(order === undefined ? {} : { order }),
  };
  found.items.push(item);
  return item;
}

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
  for (const child of node.children) {
    if (child.tagName === "TABLE") {
      last = readItem(child, parent, found) ?? last;
    } else if (child.tagName === "BLOCKQUOTE") {
      walk(child, last, found);
    } else {
      for (const a of child.querySelectorAll('a[name^="document"]')) {
        found.files.push({
          title: tidy(a.text) || "Attachment",
          url: new URL(a.getAttribute("href") ?? "", found.baseUrl).href,
          ...(parent === undefined ? {} : { itemKey: parent.key }),
        });
      }
    }
  }
}

/**
 * Reads a generated agenda.
 *
 * @param html The page.
 * @param baseUrl The site's origin.
 * @returns Its date, time, items and attached files.
 */
export function parseAgenda(html: string, baseUrl: string): Agenda {
  const root = parse(html);
  const heading = root.querySelector("center");
  const lines = (heading?.structuredText ?? "").split("\n");
  const found: Found = { baseUrl, items: [], files: [] };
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
    time: lines.map((l) => parseTime(l)).find((t) => t !== undefined),
    items: found.items,
    files: found.files,
  });
}
