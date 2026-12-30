/**
 * Reads one page of a meeting listing such as `/meetings/bcc/business`.
 *
 * Listings are newest first, future meetings included, about 20 a page, with
 * `?page=N` (zero-based). Each day is an `<h3>` ("Thursday, December 3,
 * 2026") followed by one row per meeting with its time and link. The page also
 * has a sidebar of other meeting types, so only links under the listing's own
 * path count.
 */
import { parse } from "node-html-parser";

import { childElements, squash } from "./html.ts";

/** One row of a listing. */
export interface ListingRow {
  /** The meeting page path: the ref. */
  path: string;
  title: string;
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  /** Local time, `HH:mm`, when the row gives one. */
  time?: string;
}

/** One listing page. */
export interface ListingPage {
  rows: ListingRow[];
  /** Whether the pager links a next page. */
  hasNext: boolean;
}

const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/**
 * Reads a day heading such as "Thursday, December 3, 2026".
 *
 * @param text The heading.
 * @returns `YYYY-MM-DD`, or undefined if it isn't a date.
 */
function parseDayHeading(text: string): string | undefined {
  const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/u.exec(text);
  if (m === null) {
    return undefined;
  }
  const [, monthName = "", day = "", year = ""] = m;
  const month = months.indexOf(monthName.toLowerCase()) + 1;
  if (month === 0) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/**
 * Reads a row time such as "10:00 am" or "6:45 pm".
 *
 * @param text The cell text.
 * @returns `HH:mm`, or undefined.
 */
function parseTime(text: string): string | undefined {
  const m = /^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/iu.exec(squash(text));
  if (m === null) {
    return undefined;
  }
  const [, h = "", min = "", meridiem = ""] = m;
  const hour = (Number(h) % 12) + (meridiem.toLowerCase() === "p" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${min}`;
}

/** Thrown when a listing page has no meetings to read: the markup changed. */
class ListingFormatError extends Error {
  /** @param url The listing page. */
  constructor(url: string) {
    super(`${url}: listing layout changed: no meetings found`);
    this.name = "ListingFormatError";
  }
}

/**
 * Checks that a page's meetings were read. Listings go back years, so a first
 * page always has some; and rows that can't be read mean the markup changed.
 *
 * @param url The page's URL.
 * @param read How many meetings were read.
 * @param found How many rows the page has.
 * @throws {ListingFormatError} When they weren't.
 */
function requireRows(url: string, read: number, found: number): void {
  if (read === 0 && (found > 0 || !/[?&]page=/u.test(url))) {
    throw new ListingFormatError(url);
  }
}

/**
 * Parses one listing page.
 *
 * @param html The page.
 * @param url The page's URL, for errors.
 * @param prefix The listing path, e.g. `/meetings/bcc/business`.
 * @returns Its rows and whether there's another page.
 */
export function parseListing(
  html: string,
  url: string,
  prefix: string,
): ListingPage {
  const root = parse(html);
  const view = root.querySelector(".view-ccts-meetings");
  const content = view?.querySelector(".view-content");
  if (view === null || view === undefined) {
    throw new ListingFormatError(url);
  }
  const rows: ListingRow[] = [];
  const seen = new Set<string>();
  let date: string | undefined;
  // An empty listing page (past the last one) has a view but no content.
  for (const el of content === null || content === undefined
    ? []
    : childElements(content)) {
    if (el.rawTagName.toLowerCase() === "h3") {
      date = parseDayHeading(squash(el.text));
      continue;
    }
    if (!el.classList.contains("views-row") || date === undefined) {
      continue;
    }
    const link = el.querySelector("a[href]");
    const href = link?.getAttribute("href");
    if (link === null || href === undefined) {
      continue;
    }
    const path = new URL(href, url).pathname;
    if (!path.startsWith(`${prefix}/`) || seen.has(path)) {
      continue;
    }
    seen.add(path);
    const cells = childElements(el);
    const time = cells.length > 0 ? parseTime(cells[0]?.text ?? "") : undefined;
    rows.push({
      path,
      title: squash(link.text),
      date,
      ...(time === undefined ? {} : { time }),
    });
  }
  requireRows(url, rows.length, view.querySelectorAll(".views-row").length);
  const hasNext = view.querySelector(".pager__item--next a[href]") !== null;
  return { rows, hasNext };
}
