/**
 * Reads one meeting page (`/meetings/{group}/{type}/{YYYY-MM-DD[-N]}`).
 *
 * Every meeting is the same Drupal content type, so the title, start time and
 * body are always in the same place. Materials come in one of two layouts,
 * detected from the markup rather than the date:
 *
 * - **Inline** (business meetings from 2025-10-16, C4 and policy sessions
 *   since): a "Meeting materials" panel at the top of the body links
 *   `#agenda`, `#minutes`, documents and a YouTube video. The agenda and
 *   minutes are HTML sections of the page under `<h2 id="agenda">` and
 *   `<h2 id="minutes">` ("Draft minutes" until approved).
 * - **Fields** (2012 to 2025-10-09): artifacts are Drupal link fields
 *   (`.field--name-field-ccts-{agenda,minutes,packet,video,audio}`), and from
 *   about 2013 the body text is the agenda.
 */
import { tidyText } from "@pma/source-sdk";
import type { Artifact, Meeting, MeetingStatus } from "@pma/source-sdk";
import { parse, type HTMLElement, type Node } from "node-html-parser";

import { parseAgenda } from "./agenda.ts";
import { bodyId, jointBodiesInTitle } from "./bodies.ts";
import { isElement } from "./html.ts";
import {
  fieldArtifacts,
  location,
  materialArtifacts,
  panelColumn,
  sections,
  toHtml,
} from "./materials.ts";

/** What the page parser needs besides the HTML. */
export interface PageInput {
  ref: string;
  /** The page's absolute URL. */
  url: string;
  html: string;
  /** Code of the body whose listing this meeting is in, e.g. `"bcc"`. */
  body: string;
  timeZone: string;
}

/** The meeting, less what the caller fills in. */
export type ParsedPage = Omit<Meeting, "ref">;

/** A page the parser can't read: the site's markup changed. */
class PageFormatError extends Error {
  /**
   * @param url The page.
   * @param what What was missing.
   */
  constructor(url: string, what: string) {
    super(`${url}: ${what}`);
    this.name = "PageFormatError";
  }
}

const cancelledPattern =
  /\bcancel+ed\b|\bthere will be no\b|\bno (?:board )?meetings?\b|\bin recess\b/iu;
const rescheduledPattern = /\b(?:rescheduled?|postponed)\b/iu;
const closedPattern = /^executive sessions?\b/iu;
const authorityPattern =
  /ORS\s+192\.660\s*\(\d+\)(?:\s*\([a-z]\))?(?:(?:,\s*|\s+and\s+|\s*&\s*)\([a-z]\))*/giu;

/** What the body field holds. */
interface BodyContent {
  layout: "inline" | "fields";
  agendaItems: Meeting["agendaItems"];
  artifacts: Artifact[];
  /** Joint bodies with agenda sections. */
  bodies: string[];
  location?: string;
}

/**
 * Reads the body field: the materials panel and sections (inline layout) or
 * the body-text agenda (field layout).
 *
 * @param body The body field.
 * @param pageUrl The meeting page.
 * @returns Its agenda, artifacts and joint bodies.
 */
function readBody(body: HTMLElement, pageUrl: string): BodyContent {
  const { preamble, byId } = sections(body);
  const materials = panelColumn(body, "Meeting materials");
  const inline = materials !== undefined || byId.has("agenda");
  // Field layout: the body is the agenda, less the "attend" box.
  const agendaNodes: Node[] = inline
    ? (byId.get("agenda")?.nodes ?? [])
    : preamble.filter((n) => !(isElement(n) && n.classList.contains("panel")));
  const agenda = parseAgenda(agendaNodes, pageUrl);
  const artifacts = inline ? materialArtifacts(materials, byId, pageUrl) : [];
  if (!inline && agenda.items.length > 0) {
    artifacts.push({
      type: "agenda",
      title: "Agenda",
      url: pageUrl,
      inline: { mediaType: "text/html", text: toHtml(agendaNodes) },
    });
  }
  artifacts.push(...agenda.artifacts);
  const place = location(body);
  return {
    layout: inline ? "inline" : "fields",
    agendaItems: agenda.items,
    artifacts,
    bodies: agenda.bodies,
    ...(place === undefined ? {} : { location: place }),
  };
}

/**
 * Meeting status per ADR 0003. Cancellations and recesses are said in the
 * title; `held` needs minutes or a recording, never just a past date.
 *
 * @param title The meeting title.
 * @param artifacts Its artifacts.
 * @returns The status.
 */
function toStatus(
  title: string,
  artifacts: readonly Artifact[],
): MeetingStatus {
  if (cancelledPattern.test(title)) {
    return "cancelled";
  }
  if (rescheduledPattern.test(title)) {
    return "rescheduled";
  }
  const proof = artifacts.some(
    (a) => a.type === "minutes" || a.type === "video" || a.type === "audio",
  );
  return proof ? "held" : "scheduled";
}

/**
 * The statutes an executive session cites, e.g. "ORS 192.660(2)(e)".
 *
 * @param text The page body text.
 * @returns Each citation once, joined with "; ", or undefined if none.
 */
function closedAuthority(text: string): string | undefined {
  const found = new Set(
    [...tidyText(text).matchAll(authorityPattern)].map((m) => tidyText(m[0])),
  );
  return found.size === 0 ? undefined : [...found].join("; ");
}

/**
 * Drops repeats of the same file for the same agenda item.
 *
 * @param artifacts Artifacts in page order.
 * @returns The first of each.
 */
function uniqueArtifacts(artifacts: readonly Artifact[]): Artifact[] {
  const seen = new Set<string>();
  return artifacts.filter((a) => {
    const key = `${a.agendaItemKey ?? ""} ${a.url}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * Parses a meeting page.
 *
 * @param input The page and its context.
 * @returns The meeting record without `ref`.
 */
export function parsePage(input: PageInput): ParsedPage {
  const root = parse(input.html);
  const article = root.querySelector("article.ccts-meeting");
  const h1 = root.querySelector("h1.page-header");
  const time = article
    ?.querySelector(".field--name-field-ccts-start-date time")
    ?.getAttribute("datetime");
  if (article === null || h1 === null || time === undefined) {
    throw new PageFormatError(input.url, "no meeting article, title or time");
  }
  const start = new Date(time);
  if (Number.isNaN(start.getTime())) {
    throw new PageFormatError(input.url, `unreadable start time "${time}"`);
  }
  const title = tidyText(h1.text);
  const bodyField = article.querySelector(".field--name-body");
  const content: BodyContent =
    bodyField === null
      ? { layout: "fields", agendaItems: [], artifacts: [], bodies: [] }
      : readBody(bodyField, input.url);
  const artifacts = uniqueArtifacts([
    ...content.artifacts,
    ...fieldArtifacts(article, input.url),
  ]);
  const bodies = [
    ...new Set([input.body, ...jointBodiesInTitle(title), ...content.bodies]),
  ];
  const closed = closedPattern.test(title);
  const authority = closed ? closedAuthority(bodyField?.text ?? "") : undefined;

  return {
    identifiers: [{ scheme: "clackamas-county:path", value: input.ref }],
    bodies: bodies.map((code) => bodyId(code)),
    title,
    status: toStatus(title, artifacts),
    start: start.toISOString(),
    timeZone: input.timeZone,
    ...(content.location === undefined ? {} : { location: content.location }),
    closed,
    ...(authority === undefined ? {} : { closedAuthority: authority }),
    sourceUrl: input.url,
    agendaItems: content.agendaItems,
    artifacts,
    extras: { layout: content.layout },
  };
}
