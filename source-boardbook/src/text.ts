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
  /** Local time, `HH:MM` (24-hour). */
  time: string;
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

const headingPattern =
  /^(?<month>[A-Z][a-z]+) (?<day>\d{1,2}), (?<year>\d{4}) at (?<hour>\d{1,2}):(?<minute>\d{2}) (?<meridiem>AM|PM) - (?<title>.+)$/u;

/**
 * Splits BoardBook's meeting heading, e.g. "November 19, 2026 at 6:00 PM -
 * North Clackamas School Board".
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
  let hour = Number(groups.hour) % 12;
  if (groups.meridiem === "PM") {
    hour += 12;
  }
  return {
    date: `${groups.year}-${pad(month)}-${pad(groups.day ?? "")}`,
    time: `${pad(hour)}:${groups.minute ?? ""}`,
    title: groups.title ?? "",
  };
}
