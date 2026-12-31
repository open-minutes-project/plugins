/**
 * Reads an agenda written as page HTML into agenda items, the documents each
 * item links, and the joint bodies whose sections appear.
 *
 * The county has written agendas three ways on the same content type:
 *
 * - From 2025-10-16, nested ordered lists: `<ol type="I">` sections whose
 *   `<strong>` heading names the section, with `<ol type="A">` items (and a
 *   further `<ol>` under consent-agenda departments).
 * - Before that, back to about 2022, the same nested lists without the inline
 *   panel around them.
 * - Earlier, flat paragraphs: `<p><strong>I. PRESENTATION</strong></p>`
 *   headings, each followed by an `<ol>` of items.
 *
 * One walk handles all three: paragraph headings open a section, and lists
 * nest under the most recent one.
 */
// cspell:ignore IVXLC
import { tidyText } from "@pma/source-sdk";
import type { AgendaItem, Artifact } from "@pma/source-sdk";
import type { HTMLElement, Node } from "node-html-parser";

import { bodyId, matchJointBody } from "./bodies.ts";
import { childElements, isElement } from "./html.ts";
import { listMarker, nextLetter } from "./numbering.ts";
import {
  addDocuments,
  addItem,
  headingText,
  isStruck,
  itemText,
  leadingHeading,
  type Walk,
} from "./walk.ts";

/** What an agenda yields. */
export interface ParsedAgenda {
  items: AgendaItem[];
  /** Documents linked from items, each pointing at its item. */
  artifacts: Artifact[];
  /** Joint bodies with a section of their own, in order of appearance. */
  bodies: string[];
}

/** Paragraph headings that are notes, not agenda entries. */
const notePattern = /^(?:note|update|updated|revised)\b/iu;

/** A heading that opens with a clock time, as C4 agendas do. */
const timePattern = /^(\d{1,2}:\d{2}\s*[AP]\.?M\.?)\s+(.+)$/iu;

/** A heading's own numbering, e.g. "IV." or "A." before the title. */
const headingNumberPattern = /^([IVXLC]+|[A-Z])\.\s+(.+)$/u;

/**
 * Walks one list and its nested lists.
 *
 * @param walk The walk state.
 * @param list The `ol` or `ul`.
 * @param prefix Order of the enclosing item, if any.
 * @param inherited The joint body of the enclosing section, if any.
 * @param topLevel Whether this list holds the agenda's sections.
 */
function walkList(
  walk: Walk,
  list: HTMLElement,
  prefix: string | undefined,
  inherited: string | undefined,
  topLevel: boolean,
): void {
  const ordered = list.rawTagName.toLowerCase() === "ol";
  const entries = childElements(list).filter((c) => isElement(c, "li"));
  for (const [i, li] of entries.entries()) {
    const marker = ordered ? listMarker(list, i) : undefined;
    const order =
      marker === undefined
        ? undefined
        : prefix === undefined
          ? marker
          : `${prefix}.${marker}`;
    const heading = leadingHeading(li);
    const { title, description } =
      heading === undefined
        ? itemText(li, walk.pageUrl)
        : headingText(li, heading);
    if (title === "") {
      continue;
    }
    const matched = heading === undefined ? undefined : matchJointBody(heading);
    const body = matched ?? (topLevel ? undefined : inherited);
    const withdrawn = heading === undefined && isStruck(li);
    const key = addItem(walk, {
      ...(order === undefined ? {} : { order }),
      title,
      ...(description === undefined ? {} : { description }),
      ...(body === undefined ? {} : { body: bodyId(body) }),
      ...(withdrawn ? { extras: { withdrawn: true } } : {}),
    });
    addDocuments(walk, li, key, title, body);
    for (const nested of li.querySelectorAll("ol, ul")) {
      // Only lists directly under this item; deeper ones recurse.
      if (nested.parentNode?.closest("li") === li) {
        walkList(walk, nested, order ?? prefix, body, false);
      }
    }
  }
}

/**
 * Numbers a paragraph heading. "A." right after "IV." (or after "IV.A.") is a
 * subsection, "IV.B"; a letter out of sequence, such as "V." after "IV.G.",
 * is a section of its own.
 *
 * @param walk The walk state, updated with the new position.
 * @param number The heading's own number, if any.
 * @returns The order, and whether it's a subsection.
 */
function numberHeading(
  walk: Walk,
  number: string | undefined,
): { order: string | undefined; subsection: boolean } {
  const { top, sub } = walk;
  const subsection =
    number !== undefined &&
    top !== undefined &&
    number === (sub === undefined ? "A" : nextLetter(sub));
  if (subsection) {
    walk.sub = number;
    return { order: `${top}.${number}`, subsection };
  }
  if (number === undefined) {
    delete walk.top;
  } else {
    walk.top = number;
  }
  delete walk.sub;
  return { order: number, subsection };
}

/**
 * Adds a paragraph (or table cell) heading as an agenda item and makes it
 * the section for lists that follow.
 *
 * @param walk The walk state.
 * @param node The element that opens with a `<strong>` heading.
 */
function addHeading(walk: Walk, node: HTMLElement): void {
  const text = leadingHeading(node);
  if (text === undefined || notePattern.test(text)) {
    return;
  }
  const timed = timePattern.exec(text);
  const time = timed?.[1] ?? walk.rowTime;
  delete walk.rowTime;
  const withoutTime = timed?.[2] ?? text;
  const numbered = headingNumberPattern.exec(withoutTime);
  const title = numbered?.[2] ?? withoutTime;
  const { order, subsection } = numberHeading(walk, numbered?.[1]);
  const body =
    matchJointBody(title) ?? (subsection ? walk.section?.body : undefined);
  const { description } = headingText(node, text);
  const key = addItem(walk, {
    ...(order === undefined ? {} : { order }),
    title,
    ...(description === undefined ? {} : { description }),
    ...(body === undefined ? {} : { body: bodyId(body) }),
    ...(time === undefined ? {} : { extras: { time } }),
  });
  addDocuments(walk, node, key, title, body);
  walk.section = {
    ...(order === undefined ? {} : { order }),
    ...(body === undefined ? {} : { body }),
  };
}

/**
 * Reads a C4-style table agenda: a time column and a topic column.
 *
 * @param walk The walk state.
 * @param table The table.
 */
function visitTable(walk: Walk, table: HTMLElement): void {
  for (const row of table.querySelectorAll("tr")) {
    const [timeCell, topic] = childElements(row).filter((c) =>
      isElement(c, "td"),
    );
    if (timeCell === undefined || topic === undefined) {
      continue;
    }
    const time = tidyText(timeCell.text);
    if (time !== "") {
      walk.rowTime = time;
    }
    const blocks = childElements(topic).some((c) =>
      ["p", "ul", "ol", "div"].includes(c.rawTagName.toLowerCase()),
    );
    if (blocks) {
      for (const child of topic.childNodes) {
        visit(walk, child);
      }
    } else {
      addHeading(walk, topic);
    }
    delete walk.rowTime;
  }
}

/**
 * Reads one top-level agenda node.
 *
 * @param walk The walk state.
 * @param node The node.
 */
function visit(walk: Walk, node: Node): void {
  if (!isElement(node)) {
    return;
  }
  const tag = node.rawTagName.toLowerCase();
  if (tag === "p" || /^h[3-6]$/u.test(tag)) {
    addHeading(walk, node);
  } else if (tag === "ol" || tag === "ul") {
    const topLevel = node.getAttribute("type") === "I";
    if (topLevel) {
      delete walk.section;
      delete walk.top;
      delete walk.sub;
    }
    walkList(walk, node, walk.section?.order, walk.section?.body, topLevel);
  } else if (tag === "table") {
    visitTable(walk, node);
  } else if (tag === "div") {
    for (const child of node.childNodes) {
      visit(walk, child);
    }
  }
}

/**
 * Parses agenda HTML.
 *
 * @param nodes The agenda's top-level nodes, in order.
 * @param pageUrl The meeting page, to resolve relative links.
 * @returns Items, their documents, and the joint bodies with sections.
 */
export function parseAgenda(
  nodes: readonly Node[],
  pageUrl: string,
): ParsedAgenda {
  const walk: Walk = {
    pageUrl,
    items: [],
    artifacts: [],
    bodies: [],
    seenArtifacts: new Set(),
  };
  for (const node of nodes) {
    visit(walk, node);
  }
  return { items: walk.items, artifacts: walk.artifacts, bodies: walk.bodies };
}
