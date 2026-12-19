/**
 * Agenda page paths, refs and identifiers.
 *
 * Council agendas live at `/council/agenda/{YYYY}/{M}/{D}` and committee
 * agendas at `/council/agenda/{committee}/{YYYY}/{M}/{D}`, with a `-0`, `-1`
 * suffix when a second agenda falls on the same day. One agenda page can hold
 * several sessions (a Wednesday evening and the Thursday afternoon after), so a
 * meeting is one session: its ref is the page path plus the session's Drupal
 * relation ID, `/council/agenda/2026/12/16#26617`.
 */
import type { ExternalIdentifier } from "@pma/source-sdk";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "portland-gov";

/** Body code for City Council's own agendas, which have no committee slug. */
export const COUNCIL = "council";

const agendaPath =
  /^\/council\/agenda\/(?:([a-z0-9]+(?:-[a-z0-9]+)*)\/)?(\d{4})\/(\d{1,2})\/(\d{1,2})(?:-\d+)?$/u;

const refPattern = /^(\/council\/agenda\/[a-z0-9/-]+)#(\d+)$/u;

/** What an agenda page's path says. */
export interface AgendaPath {
  path: string;
  /** `council`, or the committee's slug such as `public-works-committee`. */
  body: string;
  /** The page's (first session's) local date, `YYYY-MM-DD`. */
  date: string;
}

/**
 * Reads an agenda page path.
 *
 * @param path A path such as `/council/agenda/committee-whole/2026/12/16`.
 * @returns What it says, or undefined if it isn't an agenda page.
 */
export function parseAgendaPath(path: string): AgendaPath | undefined {
  const m = agendaPath.exec(path);
  if (m === null) {
    return undefined;
  }
  const [, slug, year = "", month = "", day = ""] = m;
  // "all" and the committee landing pages aren't dated, so never match.
  return {
    path,
    body: slug ?? COUNCIL,
    date: `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`,
  };
}

/** A meeting ref, split. */
export interface SessionRef {
  /** The agenda page path. */
  path: AgendaPath;
  /** The session's relation ID on that page. */
  session: string;
}

/**
 * Builds a meeting ref.
 *
 * @param path The agenda page path.
 * @param session The session's relation ID.
 * @returns `{path}#{session}`.
 */
export function formatRef(path: string, session: string): string {
  return `${path}#${session}`;
}

/**
 * Reads a meeting ref.
 *
 * @param ref A ref from {@link formatRef}.
 * @returns Its parts.
 * @throws {Error} If it isn't one.
 */
export function parseRef(ref: string): SessionRef {
  const m = refPattern.exec(ref);
  const path = m === null ? undefined : parseAgendaPath(m[1] ?? "");
  if (m === null || path === undefined) {
    throw new Error(`not a Portland session ref: ${JSON.stringify(ref)}`);
  }
  return { path, session: m[2] ?? "" };
}

/**
 * Identifier for City Council or one of its committees.
 *
 * @param code `council` or a committee slug.
 * @returns The external identifier.
 */
export function bodyId(code: string): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:body`, value: code };
}

/**
 * A plain identifier in this plugin's namespace.
 *
 * @param kind e.g. `session` or `document`.
 * @param value The value.
 * @returns The external identifier.
 */
export function identifier(kind: string, value: string): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:${kind}`, value };
}
