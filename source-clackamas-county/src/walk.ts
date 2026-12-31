/**
 * State and helpers shared by the agenda walk: adding items and the documents
 * they link, and reading headings and item text.
 */
import { tidyText } from "@pma/source-sdk";
import type { AgendaItem, Artifact } from "@pma/source-sdk";
import type { HTMLElement } from "node-html-parser";

import { bodyId } from "./bodies.ts";
import { firstContent, isElement, ownLinks, ownText } from "./html.ts";
import { isDocument, resolveHref } from "./links.ts";

/**
 * The text of a `<strong>` (or `<b>`) that opens an element, if it opens with
 * one, looking through a wrapping `<p>`.
 *
 * @param el The element.
 * @returns The heading text, or undefined.
 */
export function leadingHeading(el: HTMLElement): string | undefined {
  let first = firstContent(el);
  if (first !== undefined && isElement(first, "p")) {
    first = firstContent(first);
  }
  if (
    first === undefined ||
    !(isElement(first, "strong") || isElement(first, "b"))
  ) {
    return undefined;
  }
  const text = tidyText(first.text);
  return text === "" ? undefined : text;
}

/**
 * Whether every bit of an item's own text is struck through, which is how the
 * county marks a withdrawn item.
 *
 * @param el The list item.
 * @returns True if withdrawn.
 */
export function isStruck(el: HTMLElement): boolean {
  const struck = el
    .querySelectorAll("s, del, strike")
    .filter((s) => s.closest("li") === el)
    .map((s) => tidyText(s.text))
    .join(" ");
  const own = ownText(el).replaceAll(/[\s.]/gu, "");
  return struck !== "" && struck.replaceAll(/[\s.]/gu, "") === own;
}

/** Walk state shared across one agenda. */
export interface Walk {
  pageUrl: string;
  items: AgendaItem[];
  artifacts: Artifact[];
  bodies: string[];
  seenArtifacts: Set<string>;
  /** The most recent paragraph heading: lists after it are its items. */
  section?: { order?: string; body?: string };
  /** The most recent numbered section ("IV") and subsection ("B"). */
  top?: string;
  sub?: string;
  /** A table row's clock time, for the row's first heading. */
  rowTime?: string;
}

/**
 * Adds an agenda item, keyed by its position, and returns its key.
 *
 * @param walk The walk state.
 * @param item The item without a key.
 * @returns The key given.
 */
export function addItem(walk: Walk, item: Omit<AgendaItem, "key">): string {
  const key = String(walk.items.length + 1);
  walk.items.push({ key, ...item });
  if (item.body !== undefined && !walk.bodies.includes(item.body.value)) {
    walk.bodies.push(item.body.value);
  }
  return key;
}

/**
 * Records the documents an element links, attached to an agenda item.
 *
 * @param walk The walk state.
 * @param el The element whose own links to read.
 * @param key The agenda item key.
 * @param fallbackTitle Title to use for a link with no text.
 * @param body The joint body, if the item is in one's section.
 */
export function addDocuments(
  walk: Walk,
  el: HTMLElement,
  key: string,
  fallbackTitle: string,
  body: string | undefined,
): void {
  for (const a of ownLinks(el)) {
    const url = resolveHref(a.getAttribute("href") ?? "", walk.pageUrl);
    if (url === undefined || !isDocument(url)) {
      continue;
    }
    const href = url.href;
    const dedupKey = `${key} ${href}`;
    if (walk.seenArtifacts.has(dedupKey)) {
      continue;
    }
    walk.seenArtifacts.add(dedupKey);
    const label = tidyText(a.text);
    walk.artifacts.push({
      type: "attachment",
      title: label === "" ? fallbackTitle : label,
      url: href,
      agendaItemKey: key,
      ...(body === undefined ? {} : { body: bodyId(body) }),
    });
  }
}

/**
 * Splits a list item into title and description. Items that open with a link
 * to their document are titled by the link ("Approval of …") and the rest
 * describes it ("Total value is …").
 *
 * @param li The list item.
 * @param pageUrl The meeting page, to resolve the link.
 * @returns Title and optional description.
 */
export function itemText(
  li: HTMLElement,
  pageUrl: string,
): { title: string; description?: string } {
  const text = ownText(li);
  const first = firstContent(li);
  const lead =
    first !== undefined && isElement(first, "s") ? firstContent(first) : first;
  const leadUrl =
    lead !== undefined && isElement(lead, "a")
      ? resolveHref(lead.getAttribute("href") ?? "", pageUrl)
      : undefined;
  if (lead !== undefined && leadUrl !== undefined && isDocument(leadUrl)) {
    const title = tidyText(lead.text);
    if (title !== "" && text.startsWith(title)) {
      const rest = text
        .slice(title.length)
        .replace(/^[\s.,;:–—-]+/u, "")
        .trim();
      return rest === "" ? { title } : { title, description: rest };
    }
  }
  return { title: text };
}

/**
 * Splits a section heading from the text after it, such as the consent
 * agenda's standing explanation.
 *
 * @param el The element that opens with the heading.
 * @param heading The heading text.
 * @returns Title and optional description.
 */
export function headingText(
  el: HTMLElement,
  heading: string,
): { title: string; description?: string } {
  const text = ownText(el);
  const rest = text.startsWith(heading)
    ? text
        .slice(heading.length)
        .replace(/^[\s–—-]+/u, "")
        .trim()
    : "";
  return rest === ""
    ? { title: heading }
    : { title: heading, description: rest };
}
