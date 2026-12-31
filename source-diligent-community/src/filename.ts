/**
 * Parses Document Library file names such as
 * `01-16-24 City Council Work Session Agenda Packet.` or
 * `7_15_2025 City Council - Regular Session Agenda Packet.` into a meeting
 * date, session and document kind.
 */
import { calendarDate, tidyText } from "@pma/source-sdk";

/** Which session of a body's meeting day a file belongs to. */
export type LibrarySession = "work" | "regular" | "special" | "meeting";

/** The kind of document, mapped to artifact types. */
export type LibraryKind = "packet" | "minutes" | "agenda";

/** What a file name says. */
export interface ParsedFileName {
  /** Local meeting date, `YYYY-MM-DD`. */
  date: string;
  session: LibrarySession;
  kind: LibraryKind;
  /** Other bodies named in "(Joint with …)", in order. */
  jointWith: string[];
  /** The file's title, tidied: whitespace collapsed, trailing dots dropped. */
  label: string;
}

/** Human labels for each session, used in meeting titles. */
export const SESSION_LABELS: Record<LibrarySession, string> = {
  work: "Work Session",
  regular: "Regular Session",
  special: "Special Meeting",
  meeting: "Meeting",
};

const datePrefix = /^(\d{1,2})[-_.](\d{1,2})[-_.](\d{4}|\d{2})\s+(.+)$/u;

/**
 * Parses a Document Library file title (without its extension).
 *
 * @param title The file's title as the library lists it.
 * @returns What it says, or undefined if it doesn't follow the pattern.
 */
export function parseLibraryFileName(
  title: string,
): ParsedFileName | undefined {
  const label = tidyText(title).replace(/[\s.]+$/u, "");
  const match = datePrefix.exec(label);
  if (match === null) {
    return undefined;
  }
  const [, m = "", d = "", y = "", rest = ""] = match;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const date = calendarDate(year, Number(m), Number(d));
  if (date === undefined) {
    return undefined;
  }

  let kind: LibraryKind;
  if (/\bagenda packet\b/iu.test(rest)) {
    kind = "packet";
  } else if (/\bminutes/iu.test(rest)) {
    kind = "minutes";
  } else if (/\bagenda\b/iu.test(rest)) {
    kind = "agenda";
  } else {
    return undefined;
  }

  let session: LibrarySession = "meeting";
  if (/\bwork session\b/iu.test(rest)) {
    session = "work";
  } else if (/\bregular (?:session|meeting)\b/iu.test(rest)) {
    session = "regular";
  } else if (/\bspecial (?:session|meeting)\b/iu.test(rest)) {
    session = "special";
  }

  const jointWith = [...rest.matchAll(/\(\s*joint with ([^)]+?)\s*\)/giu)]
    .flatMap((j) => (j[1] ?? "").split(/\s*[,&]\s*/u))
    .map((name) => name.trim())
    .filter((name) => name !== "");

  return { date, session, kind, jointWith, label };
}
