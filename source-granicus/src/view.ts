/**
 * Reads a view page (`ViewPublisher.php?view_id=N`): one table row per
 * meeting, for the whole archive. The page can be 10 MB, mostly whitespace,
 * so rows are cut out of the text and only the ones asked for are parsed.
 */
import { tidyText, z } from "@pma/source-sdk";
import { parse, type HTMLElement } from "node-html-parser";

import { parseDate } from "./text.ts";

/** A past meeting's row, not parsed yet. */
export interface ArchiveRow {
  clipId: string;
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  html: string;
}

/** A view page, cut into rows. */
export interface ViewPage {
  rows: ArchiveRow[];
  /** Upcoming meetings on the page. They have no ID, so they aren't read. */
  upcoming: number;
}

const documentSchema = z.object({
  title: z.string().min(1),
  url: z.url(),
});

/** One of a meeting's minutes. */
export type MinutesDocument = z.infer<typeof documentSchema>;

const clipSchema = z.object({
  clipId: z.string().regex(/^\d+$/u),
  date: z.iso.date(),
  title: z.string().min(1),
  /** Whole minutes; 0 for a recording under a minute or none at all. */
  durationMinutes: z.int().nonnegative(),
  agendaUrl: z.url().optional(),
  /** Usually one; a joint hearing can have one per body. */
  minutes: z.array(documentSchema),
  mp3Url: z.url().optional(),
  mp4Url: z.url().optional(),
});

/** What a row says about its meeting. */
export type Clip = z.infer<typeof clipSchema>;

/**
 * Reads the ID and date of a past meeting's row.
 *
 * @param html The row.
 * @returns The row.
 */
function readRow(html: string): ArchiveRow {
  const ids = new Set(
    Array.from(html.matchAll(/[?&;]clip_id=(\d+)/gu), (m) => m[1]!),
  );
  const [clipId] = ids;
  if (clipId === undefined || ids.size > 1) {
    throw new Error(
      `view page layout changed: a row has ${ids.size} clip IDs, not 1`,
    );
  }
  const cell = /<td[^>]*headers="Date\b[^>]*>(.*?)<\/td>/su.exec(html)?.[1];
  // A hidden sort key (the date's local midnight) comes before the date.
  const text = (cell ?? "")
    .replace(/<span[^>]*>\d*<\/span>/u, "")
    .replaceAll("&nbsp;", " ");
  const date = parseDate(text);
  if (date === undefined) {
    throw new Error(
      `view page layout changed: no date for clip ${clipId}: "${tidyText(text)}"`,
    );
  }
  return { clipId, date, html };
}

/**
 * Cuts a view page into its rows.
 *
 * @param page The page's HTML.
 * @returns Every past meeting, newest first as listed, and how many upcoming
 *   ones there are. A clip listed twice is kept once.
 */
export function readView(page: string): ViewPage {
  const rows = new Map<string, ArchiveRow>();
  let upcoming = 0;
  let start = page.indexOf("<tr");
  while (start !== -1) {
    const close = page.indexOf("</tr>", start);
    const end = close === -1 ? page.length : close;
    const html = page.slice(start, end);
    if (html.includes('headers="EventName"')) {
      upcoming += 1;
    } else if (html.includes('headers="Name"')) {
      const row = readRow(html);
      if (!rows.has(row.clipId)) {
        rows.set(row.clipId, row);
      }
    } else if (html.includes("clip_id=")) {
      throw new Error("view page layout changed: a row has no name cell");
    }
    start = page.indexOf("<tr", end);
  }
  if (rows.size === 0) {
    throw new Error("view page layout changed: no past meetings found");
  }
  return { rows: [...rows.values()], upcoming };
}

/**
 * The page's own title.
 *
 * @param page The page's HTML.
 * @returns e.g. `Board Meetings | Multnomah County`.
 */
export function viewTitle(page: string): string {
  const html = /<title>.*?<\/title>/isu.exec(page)?.[0] ?? "";
  const title = tidyText(parse(html).text);
  if (title === "") {
    throw new Error("view page layout changed: no title");
  }
  return title;
}

/**
 * Reads a duration cell.
 *
 * @param text e.g. `01h 55m`.
 * @returns Whole minutes, or undefined when it isn't a duration.
 */
export function parseDuration(text: string): number | undefined {
  const m = /^(\d+)h (\d+)m$/u.exec(tidyText(text));
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

/**
 * The first link in a row whose address matches.
 *
 * @param row The row.
 * @param pattern What the address looks like.
 * @param baseUrl The site, to complete `//host/…` addresses.
 * @returns The absolute address, or undefined.
 */
function link(
  row: HTMLElement,
  pattern: RegExp,
  baseUrl: string,
): string | undefined {
  const href = row
    .querySelectorAll("a[href]")
    .map((a) => a.getAttribute("href") ?? "")
    .find((h) => pattern.test(h));
  return href === undefined ? undefined : new URL(href, baseUrl).href;
}

const minutesPattern = /\/MinutesViewer\.php\?/u;

/**
 * A row's minutes. One document is a link; several are the options of a
 * drop-down menu, labelled with each document's name.
 *
 * @param row The row.
 * @param baseUrl The site, to complete `//host/…` addresses.
 * @returns Each document, in page order.
 */
function minutesOf(row: HTMLElement, baseUrl: string): MinutesDocument[] {
  const single = link(row, minutesPattern, baseUrl);
  const documents =
    single === undefined ? [] : [{ title: "Minutes", url: single }];
  for (const menu of row.querySelectorAll("select")) {
    const options = menu
      .querySelectorAll("option")
      .map((o) => ({
        title: tidyText(o.text) || "Minutes",
        value: tidyText(o.getAttribute("value") ?? ""),
      }))
      // A prompt such as "Select a document" has no address.
      .filter((o) => o.value.includes("/"));
    if (
      options.length === 0 ||
      options.some((o) => !minutesPattern.test(o.value))
    ) {
      throw new Error("view page layout changed: a menu isn't of minutes");
    }
    for (const { title, value } of options) {
      documents.push({ title, url: new URL(value, baseUrl).href });
    }
  }
  return documents;
}

/**
 * Parses one row.
 *
 * @param row The row, from {@link readView}.
 * @param baseUrl The site's origin.
 * @returns What it says about its meeting.
 */
export function readClip(row: ArchiveRow, baseUrl: string): Clip {
  const tr = parse(row.html);
  const cell = (name: string): string =>
    tr.querySelector(`td[headers^="${name}"]`)?.text ?? "";
  return clipSchema.parse({
    clipId: row.clipId,
    date: row.date,
    title: tidyText(cell("Name")),
    durationMinutes: parseDuration(cell("Duration")),
    agendaUrl: link(tr, /\/AgendaViewer\.php\?/u, baseUrl),
    minutes: minutesOf(tr, baseUrl),
    mp3Url: link(tr, /\.mp3$/iu, baseUrl),
    mp4Url: link(tr, /\.mp4$/iu, baseUrl),
  });
}
