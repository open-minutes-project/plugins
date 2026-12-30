/**
 * Parser for BoardBook's organization page, `/Public/Organization/{org}`:
 * every meeting the organization has published, newest first.
 */
import { tidyText, z, type BodyListing } from "@pma/source-sdk";
import { parse, type HTMLElement } from "node-html-parser";

import { bodiesFor, type BoardBookConfig } from "./config.ts";
import { parseHeading, type MeetingHeading } from "./text.ts";

/** One row of the organization's meeting listing. */
export interface ListingRow extends MeetingHeading {
  id: string;
  cancelled: boolean;
  /** The committee ("unit") the row belongs to, or null for the board. */
  unit: string | null;
  meetingType: string | null;
  /** Link labels in the row's Details column, e.g. "Agenda", "Minutes". */
  links: string[];
}

const listingRow = z.object({
  id: z.string().regex(/^\d+$/u),
  date: z.iso.date(),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/u)
    .optional(),
  timeNote: z.string().min(1).optional(),
  title: z.string().min(1),
  cancelled: z.boolean(),
  unit: z.string().regex(/^\d+$/u).nullable(),
  meetingType: z.string().min(1).nullable(),
  links: z.array(z.string()),
});

/**
 * Reads the meeting ID from any link in an element.
 *
 * @param el The element.
 * @returns The ID, or undefined when no link carries one.
 */
function meetingIdIn(el: HTMLElement): string | undefined {
  for (const a of el.querySelectorAll("a[href]")) {
    const id = /[?&]meeting=(\d+)/u.exec(a.getAttribute("href") ?? "")?.[1];
    if (id !== undefined) {
      return id;
    }
  }
  return undefined;
}

/**
 * Parses `/Public/Organization/{org}`: every meeting, newest first.
 *
 * @param html The page.
 * @returns One entry per row, and the number of rows skipped for having no
 *   meeting ID.
 */
export function parseListing(html: string): {
  rows: ListingRow[];
  skipped: number;
} {
  const table = parse(html).querySelector("#PublicMeetingsTable");
  if (table === null) {
    throw new Error("listing has no #PublicMeetingsTable");
  }
  const rows: ListingRow[] = [];
  let skipped = 0;
  for (const tr of table.querySelectorAll("tbody > tr")) {
    const id = meetingIdIn(tr);
    if (id === undefined) {
      skipped += 1;
      continue;
    }
    const cells = tr.querySelectorAll("td");
    const headingCell = cells[0]?.querySelector("div");
    if (headingCell === null || headingCell === undefined) {
      throw new Error(`listing row for meeting ${id} has no heading`);
    }
    const cancelled =
      headingCell.querySelector(".meeting-is-cancelled") !== null;
    for (const flag of headingCell.querySelectorAll(".meeting-is-cancelled")) {
      flag.remove();
    }
    const typeText = tidyText(cells[0]?.querySelectorAll("div")[1]?.text ?? "");
    const meetingType = typeText.replace(/^Meeting Type:\s*/u, "");
    const classes = (tr.getAttribute("class") ?? "").split(/\s+/u);
    const unit = classes.includes("row-for-board")
      ? null
      : (classes
          .map((c) => /^row-for-unit-(\d+)$/u.exec(c)?.[1])
          .find((u) => u !== undefined) ?? null);
    const links = (cells[2]?.querySelectorAll("a") ?? []).map((a) =>
      tidyText(a.text),
    );
    rows.push(
      listingRow.parse({
        id,
        ...parseHeading(tidyText(headingCell.text)),
        cancelled,
        unit,
        meetingType: meetingType === "" ? null : meetingType,
        links,
      }),
    );
  }
  return { rows, skipped };
}

/**
 * The organization's bodies from its page: the board, named by the page's
 * heading, and each committee in the committee filter.
 *
 * @param html The organization page.
 * @param config Settings.
 * @returns The board first, then committees.
 */
export function parseBodies(
  html: string,
  config: BoardBookConfig,
): BodyListing[] {
  const root = parse(html);
  const heading = tidyText(root.querySelector("h1")?.text ?? "");
  const board = heading.replace(/\s+Public View$/u, "") || "Board";
  const units = root
    .querySelectorAll("#displayMeetingForUnit option")
    .map((o) => ({ id: o.getAttribute("value") ?? "", name: tidyText(o.text) }))
    .filter((u) => /^\d+$/u.test(u.id));
  return [
    { identifier: bodiesFor(config, null)[0]!, name: board },
    ...units.map((u) => ({
      identifier: bodiesFor(config, u.id)[0]!,
      name: u.name,
    })),
  ];
}
