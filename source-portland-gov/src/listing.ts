/**
 * Reads the agenda listing, `/council/agenda/all?committee=All&page=N`.
 *
 * It lists every agenda of City Council and its committees, newest first, 20
 * a page, as links titled "December 16-17, 2026 Council agenda" or
 * "November 10, 2026 Public Works Committee agenda - CANCELLED". Upcoming
 * agendas appear once published (the Friday before). A `committee` filter
 * names every committee, past ones too, by a numeric ID.
 */
import { parse } from "node-html-parser";

import { squash } from "./html.ts";
import { parseAgendaPath, type AgendaPath } from "./paths.ts";

/** One agenda in the listing. */
export interface ListingRow extends AgendaPath {
  title: string;
  /** Whether the title says the agenda's meetings are cancelled. */
  cancelled: boolean;
}

/** One committee in the listing's filter. */
export interface CommitteeOption {
  /** The filter's numeric ID. */
  id: string;
  name: string;
}

/** One listing page. */
export interface ListingPage {
  rows: ListingRow[];
  /** Whether the pager links a next page. */
  hasNext: boolean;
  committees: CommitteeOption[];
}

/** Matches a title that says the meetings won't happen. */
export const cancelledPattern = /\bcancel+ed\b/iu;

/**
 * The listing URL for one page.
 *
 * @param baseUrl The site, without a trailing slash.
 * @param page Zero-based page number.
 * @param committee The filter's committee ID, or `All`.
 * @returns The URL.
 */
export function listingUrl(
  baseUrl: string,
  page: number,
  committee = "All",
): string {
  const query = `committee=${committee}${page === 0 ? "" : `&page=${page}`}`;
  return `${baseUrl}/council/agenda/all?${query}`;
}

/**
 * Parses one listing page.
 *
 * @param html The page.
 * @param url The page's URL, for errors and relative links.
 * @returns Its rows, the committee filter, and whether there's another page.
 * @throws {Error} When the page has no committee filter: the markup changed.
 */
export function parseListing(html: string, url: string): ListingPage {
  const root = parse(html);
  const main = root.querySelector("main") ?? root;
  const select = main.querySelector('select[name="committee"]');
  if (select === null) {
    throw new Error(`${url}: no agenda listing found`);
  }
  const committees = select
    .querySelectorAll("option")
    .map((o) => ({ id: o.getAttribute("value") ?? "", name: squash(o.text) }))
    .filter((o) => /^\d+$/u.test(o.id));
  const rows: ListingRow[] = [];
  const seen = new Set<string>();
  for (const link of main.querySelectorAll(".views-row a[href]")) {
    const path = parseAgendaPath(
      new URL(link.getAttribute("href") ?? "", url).pathname,
    );
    if (path === undefined || seen.has(path.path)) {
      continue;
    }
    seen.add(path.path);
    const title = squash(link.text);
    rows.push({ ...path, title, cancelled: cancelledPattern.test(title) });
  }
  // The pager's link reads "Next page ›" (its first part visually hidden).
  const hasNext = main
    .querySelectorAll("a[href]")
    .some((a) => /\bnext page\b/iu.test(squash(a.text)));
  return { rows, hasNext, committees };
}
