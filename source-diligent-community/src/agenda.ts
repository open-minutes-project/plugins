/**
 * Turns parsed agenda entries into agenda items and attachment artifacts,
 * marking executive sessions closed with the statutes they cite.
 */
import {
  findCitationText,
  type AgendaItem,
  type Artifact,
} from "@pma/source-sdk";

import type { ParsedAgendaEntry } from "./agenda-html.ts";

/**
 * Whether an agenda entry is an executive (closed) session.
 *
 * @param title The entry's title.
 * @returns True for "Executive Session …" entries.
 */
export function isExecutiveSession(title: string): boolean {
  return /^executive session\b/iu.test(title);
}

/**
 * Whether an agenda entry only opens or closes a meeting, so it doesn't make
 * a meeting that is otherwise an executive session an open one.
 *
 * @param title The entry's title.
 * @returns True for "Call to Order", "Roll Call" and "Adjourn".
 */
function isProcedural(title: string): boolean {
  return /^(?:call to order|roll call|adjourn|adjournment)[.:]?$/iu.test(title);
}

/**
 * The words an executive session uses to cite its authority, for the host to
 * read in the meeting's state style (e.g. `ORS 192.660(2)(e)`).
 *
 * @param texts The entry's title and description.
 * @returns The citing sentences, in order, without duplicates.
 */
export function citedStatutes(...texts: (string | undefined)[]): string[] {
  const found: string[] = [];
  for (const t of texts) {
    const cite = findCitationText(t ?? "");
    if (cite !== undefined && !found.includes(cite)) {
      found.push(cite);
    }
  }
  return found;
}

/** Agenda items and attachments for one meeting. */
export interface AgendaRecords {
  items: AgendaItem[];
  attachments: Artifact[];
  /**
   * Statutes cited when every top-level section is an executive session (apart
   * from calling to order and adjourning), so the meeting as a whole is closed. Undefined for an open meeting.
   */
  wholeMeetingClosed?: string[];
}

/**
 * One agenda item. Entries under an executive session are closed too; the
 * session itself carries the statutes as `closedAuthority`.
 *
 * @param schemeOf The portal's identifier scheme for a kind of record.
 * @param e The parsed entry.
 * @param closed Statutes when the entry is closed, else undefined.
 * @param own Whether the entry is the executive session itself.
 * @returns The agenda item.
 */
function toItem(
  schemeOf: (kind: string) => string,
  e: ParsedAgendaEntry,
  closed: string[] | undefined,
  own: boolean,
): AgendaItem {
  return {
    key: `${e.kind === "heading" ? "h" : "i"}${e.id}`,
    identifiers: [{ scheme: schemeOf(`agenda-${e.kind}`), value: e.id }],
    ...(e.order === undefined ? {} : { order: e.order }),
    title: e.title,
    ...(e.description === undefined ? {} : { description: e.description }),
    ...(closed === undefined ? {} : { closed: true }),
    ...(own && closed !== undefined && closed.length > 0
      ? { closedAuthority: closed.join(" ") }
      : {}),
  };
}

/**
 * Converts parsed agenda entries to agenda items and their attachments.
 *
 * @param entries The parsed agenda.
 * @param schemeOf The portal's identifier scheme for a kind of record.
 * @returns Items, attachments, and whether the whole meeting is closed.
 */
export function agendaRecords(
  entries: ParsedAgendaEntry[],
  schemeOf: (kind: string) => string,
): AgendaRecords {
  const closedIds = new Map<string, string[]>();
  const items: AgendaItem[] = [];
  const attachments: Artifact[] = [];
  const topLevel: (string[] | undefined)[] = [];

  for (const e of entries) {
    const own = isExecutiveSession(e.title)
      ? citedStatutes(e.title, e.description)
      : undefined;
    const closed =
      own ?? (e.parentId === undefined ? undefined : closedIds.get(e.parentId));
    if (closed !== undefined) {
      closedIds.set(e.id, closed);
    }
    if (e.parentId === undefined && !isProcedural(e.title)) {
      topLevel.push(own);
    }
    const item = toItem(schemeOf, e, closed, own !== undefined);
    items.push(item);
    attachments.push(
      ...e.links.map((link): Artifact => ({
        type: "attachment",
        title: link.title,
        url: link.url,
        agendaItemKey: item.key,
      })),
    );
  }
  // Usually an executive session closes part of an open meeting; only when
  // every section is one is the meeting itself closed.
  const allClosed =
    topLevel.length > 0 && topLevel.every((s) => s !== undefined);
  return {
    items,
    attachments,
    ...(allClosed ? { wholeMeetingClosed: topLevel.flat() } : {}),
  };
}
