/**
 * Reads the headings both of the page parsers meet.
 */

import { clockTime, writtenDate } from "@pma/source-sdk";

/** A meeting heading split into its parts. */
export interface MeetingHeading {
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  /** Local time, `HH:MM` (24-hour), when the heading gives one. */
  time?: string | undefined;
  /**
   * The heading's words for the time when they're more than a clock time,
   * e.g. "Directly After Executive Session".
   */
  timeNote?: string | undefined;
  title: string;
}

// The date, then the time as the district wrote it (usually "at 6:00 PM",
// sometimes free text such as "Directly After Executive Session"), then the
// title after the first " - ".
const headingPattern =
  /^(?<month>[A-Z][a-z]+) (?<day>\d{1,2}), (?<year>\d{4})(?: (?<when>.*?))? - (?<title>.+)$/u;

const clockPattern =
  /(?<hour>\d{1,2}):(?<minute>\d{2}) ?(?<meridiem>[ap])\.?m\.?(?![a-z])/iu;

/**
 * Reads the first 12-hour clock time in a heading's time words.
 *
 * @param when The words, e.g. "at 6:00 PM" or "5:30 pm OR directly following".
 * @returns `HH:MM` (24-hour), or undefined when there's none.
 */
function timeIn(when: string): string | undefined {
  const groups = clockPattern.exec(when)?.groups;
  return groups === undefined
    ? undefined
    : clockTime(groups.hour ?? "", groups.minute, groups.meridiem ?? "");
}

/**
 * Splits BoardBook's meeting heading, e.g. "November 19, 2026 at 6:00 PM -
 * North Clackamas School Board". Headings whose time is free text keep those
 * words in `timeNote`; with no clock time at all there's no `time`.
 *
 * @param text The heading text, already tidied.
 * @returns Its date, time and title.
 */
export function parseHeading(text: string): MeetingHeading {
  const groups = headingPattern.exec(text)?.groups;
  const date =
    groups &&
    writtenDate(groups.month ?? "", groups.day ?? "", groups.year ?? "");
  if (groups === undefined || date === undefined) {
    throw new Error(`unrecognized meeting heading "${text}"`);
  }
  const when = (groups.when ?? "").replace(/^at /iu, "");
  const time = timeIn(when);
  const plain = time !== undefined && clockPattern.exec(when)?.[0] === when;
  return {
    date,
    ...(time === undefined ? {} : { time }),
    ...(when === "" || plain ? {} : { timeNote: when }),
    title: groups.title ?? "",
  };
}
