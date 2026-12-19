/**
 * Text helpers shared by the page parsers.
 */

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Collapses whitespace (including non-breaking spaces) and trims.
 *
 * @param text Text from the page.
 * @returns The tidied text.
 */
export function tidy(text: string): string {
  return text.replaceAll(/[\s ​]+/gu, " ").trim();
}

/** A meeting heading split into its parts. */
export interface MeetingHeading {
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  /** Local time, `HH:MM` (24-hour); `00:00` when the heading gives none. */
  time: string;
  /**
   * The heading's words for the time when they're more than a clock time,
   * e.g. "Directly After Executive Session".
   */
  timeNote?: string | undefined;
  title: string;
}

/**
 * Zero-pads a number to two digits.
 *
 * @param n The number.
 * @returns E.g. `"07"`.
 */
function pad(n: number | string): string {
  return String(n).padStart(2, "0");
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
function clockTime(when: string): string | undefined {
  const groups = clockPattern.exec(when)?.groups;
  if (groups === undefined) {
    return undefined;
  }
  let hour = Number(groups.hour) % 12;
  if (groups.meridiem?.toLowerCase() === "p") {
    hour += 12;
  }
  return `${pad(hour)}:${groups.minute ?? ""}`;
}

/**
 * Splits BoardBook's meeting heading, e.g. "November 19, 2026 at 6:00 PM -
 * North Clackamas School Board". Headings whose time is free text keep those
 * words in `timeNote`; with no clock time at all the time is `00:00`.
 *
 * @param text The heading text, already tidied.
 * @returns Its date, time and title.
 */
export function parseHeading(text: string): MeetingHeading {
  const groups = headingPattern.exec(text)?.groups;
  const month = months.indexOf(groups?.month ?? "") + 1;
  if (groups === undefined || month === 0) {
    throw new Error(`unrecognized meeting heading "${text}"`);
  }
  const when = (groups.when ?? "").replace(/^at /iu, "");
  const time = clockTime(when);
  const plain = time !== undefined && clockPattern.exec(when)?.[0] === when;
  return {
    date: `${groups.year}-${pad(month)}-${pad(groups.day ?? "")}`,
    time: time ?? "00:00",
    ...(when === "" || plain ? {} : { timeNote: when }),
    title: groups.title ?? "",
  };
}
