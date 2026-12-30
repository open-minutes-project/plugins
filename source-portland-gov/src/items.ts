/**
 * Reads one session's agenda items.
 *
 * A session's items are a flat run of `<h3>` section headings ("Consent
 * agenda", "Regular agenda") and `.relation--type-agenda-item` blocks. An item
 * either embeds a council document (title link, type in parentheses, then
 * labelled fields: "Document number", "Introduced by", "City department",
 * "Ordinance number") or carries only a note. After the meeting the clerk
 * adds the "Council action", its notes, and the roll call.
 */
import {
  findCitationText,
  type AgendaItem,
  type Artifact,
} from "@pma/source-sdk";
import type { HTMLElement } from "node-html-parser";

import { compact, labelledFields, longText, votes } from "./fields.ts";
import { squash } from "./html.ts";
import { identifier } from "./paths.ts";

/** The items of one session and what links from them. */
export interface SessionItems {
  agendaItems: AgendaItem[];
  artifacts: Artifact[];
  /** Whether any item has a recorded action or vote: the session was held. */
  acted: boolean;
}

const executivePattern = /\bexecutive session\b/iu;
const documentNumberPattern = /^\d{4}-\d+$/u;

/**
 * Links an item publishes besides its document: draft minutes, exhibits.
 *
 * @param el The item.
 * @param pageUrl The agenda page, for relative links.
 * @returns Absolute http(s) links with their text, testimony sign-ups left
 *   out.
 */
function extraLinks(
  el: HTMLElement,
  pageUrl: string,
): { url: string; title: string }[] {
  const selector =
    ".field--name-field-agenda-item-additional a[href], .field--name-field-agenda-item-note a[href]";
  return el.querySelectorAll(selector).flatMap((a) => {
    const url = new URL(a.getAttribute("href") ?? "", pageUrl);
    const title = squash(a.text);
    return /^https?:$/u.test(url.protocol) &&
      !url.pathname.includes("testimony-registration") &&
      title !== ""
      ? [{ url: url.href, title }]
      : [];
  });
}

/** What an item's embedded council document says. */
interface ItemDocument {
  title: string;
  url: string;
  type?: string;
}

/**
 * Reads the council document an item embeds.
 *
 * @param el The item.
 * @param pageUrl The agenda page, for relative links.
 * @returns The document, or undefined for note-only items.
 */
function itemDocument(
  el: HTMLElement,
  pageUrl: string,
): ItemDocument | undefined {
  const heading = el.querySelector(".council-document__title");
  const link = heading?.querySelector("a[href]");
  if (heading === null || heading === undefined || link === null) {
    return undefined;
  }
  const title = squash(link?.text ?? "");
  const type = /\(([^()]+)\)\s*$/u.exec(squash(heading.text))?.[1];
  return {
    title,
    url: new URL(link?.getAttribute("href") ?? "", pageUrl).href,
    ...(type === undefined ? {} : { type }),
  };
}

/**
 * The item's matter, when its document has a council document number such as
 * `2026-447` (public communications are numbered by date instead).
 *
 * @param number The "Document number" field.
 * @param doc The embedded document.
 * @returns `{ matter }` or nothing.
 */
function itemMatter(
  number: string | string[] | undefined,
  doc: ItemDocument | undefined,
): Pick<AgendaItem, "matter"> {
  if (typeof number !== "string" || !documentNumberPattern.test(number)) {
    return {};
  }
  return {
    matter: {
      identifiers: [identifier("document", number)],
      ...(doc === undefined ? {} : { title: doc.title }),
    },
  };
}

/**
 * The item's documents as attachments.
 *
 * @param el The item.
 * @param doc The embedded council document.
 * @param key The item's key.
 * @param pageUrl The agenda page.
 * @returns Attachments pointing at the item.
 */
function itemArtifacts(
  el: HTMLElement,
  doc: ItemDocument | undefined,
  key: string,
  pageUrl: string,
): Artifact[] {
  const links = [
    ...(doc === undefined ? [] : [{ url: doc.url, title: doc.title }]),
    ...extraLinks(el, pageUrl),
  ];
  return links.map((link): Artifact => ({
    type: "attachment",
    title: link.title,
    url: link.url,
    agendaItemKey: key,
  }));
}

/** One item and its artifacts. */
interface ParsedItem {
  item: AgendaItem;
  artifacts: Artifact[];
  acted: boolean;
}

/**
 * Reads one agenda item.
 *
 * @param el The `.relation--type-agenda-item` block.
 * @param section The heading it falls under, if any.
 * @param pageUrl The agenda page.
 * @returns The item, its documents, and whether it was acted on.
 */
function parseItem(
  el: HTMLElement,
  section: string | undefined,
  pageUrl: string,
): ParsedItem {
  const key = (el.getAttribute("id") ?? "").replace(/^relation-/u, "");
  const order = squash(el.querySelector("h4")?.text ?? "");
  const doc = itemDocument(el, pageUrl);
  const note = longText(el, "field-agenda-item-note");
  const additional = longText(el, "field-agenda-item-additional");
  const fields = labelledFields(el);
  const roll = votes(el);
  const title =
    doc?.title ??
    note ??
    additional?.split("\n")[0] ??
    section ??
    `Item ${order}`;
  const description = [doc === undefined ? undefined : note, additional]
    .filter((t) => t !== undefined && t !== title)
    .join("\n");
  const closed = executivePattern.test(`${section ?? ""} ${title}`);
  const authority = closed ? findCitationText(squash(el.text)) : undefined;
  const item: AgendaItem = {
    key,
    ...(order === "" ? {} : { order }),
    title,
    ...(description === "" ? {} : { description }),
    ...(closed ? { closed } : {}),
    ...(authority === undefined ? {} : { closedAuthority: authority }),
    ...itemMatter(fields["Document number"], doc),
  };
  const extras = compact({
    section,
    documentType: doc?.type,
    fields,
    actionNotes: longText(el, "field-disposition-notes"),
    votes: roll,
  });
  if (Object.keys(extras).length > 0) {
    item.extras = extras;
  }
  const artifacts = itemArtifacts(el, doc, key, pageUrl);
  return { item, artifacts, acted: "Council action" in fields || !!roll };
}

/**
 * Reads a session's agenda items.
 *
 * @param session The `.relation--type-council-session` block.
 * @param pageUrl The agenda page.
 * @returns Items in agenda order, their documents, and whether any was acted
 *   on.
 */
export function parseItems(
  session: HTMLElement,
  pageUrl: string,
): SessionItems {
  const view = session.querySelector(".view-admin-agenda-items");
  const result: SessionItems = { agendaItems: [], artifacts: [], acted: false };
  let section: string | undefined;
  for (const el of view?.childNodes ?? []) {
    if (!("rawTagName" in el)) {
      continue;
    }
    const element = el as HTMLElement;
    if (element.rawTagName?.toLowerCase() === "h3") {
      section = squash(element.text);
    } else if (element.classList?.contains("relation--type-agenda-item")) {
      const parsed = parseItem(element, section, pageUrl);
      result.agendaItems.push(parsed.item);
      result.artifacts.push(...parsed.artifacts);
      result.acted ||= parsed.acted;
    }
  }
  if (view && result.agendaItems.length === 0 && squash(view.text) !== "") {
    throw new Error(`${pageUrl}: agenda layout changed: no items read`);
  }
  return result;
}
