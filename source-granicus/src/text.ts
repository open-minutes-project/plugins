/**
 * Reads the dates and times Granicus pages write out as text.
 */

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

const datePattern = String.raw`([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})`;
const timePattern = String.raw`(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b`;

/**
 * Collapses whitespace (including non-breaking spaces) and trims.
 *
 * @param text Text from a page.
 * @returns The tidied text.
 */
export function tidy(text: string): string {
  return text.replaceAll(/[\s\u00A0\u200B]+/gu, " ").trim();
}

/**
 * Turns the parts of a written date into an ISO date.
 *
 * @param month Month name, full or short.
 * @param day Day of the month.
 * @param year Four digits.
 * @returns `YYYY-MM-DD`, or undefined when `month` isn't a month.
 */
function isoOf(month: string, day: string, year: string): string | undefined {
  const index = months.indexOf(month.slice(0, 3).toLowerCase());
  return index === -1
    ? undefined
    : `${year}-${String(index + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/**
 * Turns the parts of a 12-hour time into a 24-hour one.
 *
 * @param hour 1 to 12.
 * @param minute Two digits; the hour exactly when left out.
 * @param half `a` or `p`.
 * @returns `HH:mm`, or undefined when out of range.
 */
function clockOf(
  hour: string,
  minute: string | undefined,
  half: string,
): string | undefined {
  const h = Number(hour);
  if (h < 1 || h > 12 || Number(minute ?? 0) > 59) {
    return undefined;
  }
  const h24 = (h % 12) + (half.toLowerCase() === "p" ? 12 : 0);
  return `${String(h24).padStart(2, "0")}:${minute ?? "00"}`;
}

/**
 * Reads text that is a date and nothing else.
 *
 * @param text e.g. `Dec  3, 2026` or `July 18, 2019`.
 * @returns `YYYY-MM-DD`, or undefined.
 */
export function parseDate(text: string): string | undefined {
  const m = new RegExp(`^${datePattern}$`, "u").exec(tidy(text));
  return m ? isoOf(m[1]!, m[2]!, m[3]!) : undefined;
}

/**
 * Reads text that is a time and nothing else.
 *
 * @param text e.g. `09:39 a.m.`.
 * @returns `HH:mm`, or undefined.
 */
export function parseTime(text: string): string | undefined {
  const m = new RegExp(String.raw`^${timePattern}\.?$`, "iu").exec(tidy(text));
  return m ? clockOf(m[1]!, m[2], m[3]!) : undefined;
}

/**
 * The time a heading schedules for a date, as in "REGULAR MEETING - Thursday,
 * July 18, 2019 @ 9:30 a.m.". A time without the meeting's own date beside it
 * is ignored: it may be one item's time, or a sign-up deadline.
 *
 * @param text The heading.
 * @param date The meeting's date, `YYYY-MM-DD`.
 * @returns `HH:mm`, or undefined.
 */
export function scheduledTime(text: string, date: string): string | undefined {
  const m = new RegExp(
    String.raw`${datePattern}\s*(?:@|at\b|[-–—,])?\s*${timePattern}`,
    "iu",
  ).exec(tidy(text));
  return m && isoOf(m[1]!, m[2]!, m[3]!) === date
    ? clockOf(m[4]!, m[5], m[6]!)
    : undefined;
}
