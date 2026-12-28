/**
 * Reads the dates and times Granicus pages write out as text.
 */

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

const datePattern = String.raw`([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})`;
const timePattern = String.raw`(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b`;
/** A time, or the start of a range that gives a.m. or p.m. once: `5-6pm`. */
const startPattern = String.raw`(?<![\d:])(?<hour>\d{1,2})(?::(?<minute>\d{2}))?\s*(?:(?<half>[ap])\.?\s?m\b|(?:[-–—]|to\b)\s*(?<endHour>\d{1,2})(?::\d{2})?\s*(?<endHalf>[ap])\.?\s?m\b)`;
const deadline =
  /\b(?:deadline|sign(?:ed|ing)?[ -]?up|register|submit|by|before|until)\b/iu;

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
 * The start time a match of `startPattern` gives.
 *
 * @param groups The match's named groups.
 * @returns `HH:mm`, or undefined when out of range.
 */
function startOfRange(
  groups: Record<string, string | undefined>,
): string | undefined {
  const { hour = "", minute, half, endHour, endHalf = "" } = groups;
  if (half !== undefined) {
    return clockOf(hour, minute, half);
  }
  // In "11-1 p.m." the start is in the other half of the day.
  const crosses = Number(hour) % 12 > Number(endHour) % 12;
  const same = endHalf.toLowerCase();
  return clockOf(hour, minute, crosses ? (same === "p" ? "a" : "p") : same);
}

/**
 * Whether text names a day other than the meeting's, with or without a year.
 *
 * @param text e.g. `Continued from July 11` or `Postponed to 1-8-15`.
 * @param date The meeting's date, `YYYY-MM-DD`.
 * @returns True when it does.
 */
function namesOtherDay(text: string, date: string): boolean {
  const written = Array.from(
    text.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2})\b(?!:)/giu),
    (m) => isoOf(m[1]!, m[2]!, date.slice(0, 4)),
  );
  const numeric = Array.from(
    text.matchAll(/\b(\d{1,2})(?:\/(\d{1,2})\b|-(\d{1,2})-\d{2,4}\b)/gu),
    (m) =>
      `${date.slice(0, 4)}-${m[1]!.padStart(2, "0")}-${(m[2] ?? m[3]!).padStart(2, "0")}`,
  );
  return [...written, ...numeric].some((d) => d !== undefined && d !== date);
}

/**
 * The time a heading schedules for a date, as in "REGULAR MEETING - Thursday,
 * July 18, 2019 @ 9:30 a.m.". A time without the meeting's own date is
 * ignored: it may be one item's time, or a sign-up deadline.
 *
 * @param text The heading.
 * @param date The meeting's date, `YYYY-MM-DD`.
 * @param section Whether it's a section's heading. Only there may words come
 *   between the date and the time, or the time come first: an item can name
 *   the date for another reason.
 * @returns `HH:mm`, or undefined.
 */
export function scheduledTime(
  text: string,
  date: string,
  section = false,
): string | undefined {
  const line = tidy(text);
  const separator = String.raw`(?:@|\bat\b|[-–—,])`;
  const patterns = [
    String.raw`${datePattern}\s*${separator}?\s*${startPattern}`,
  ];
  if (section) {
    patterns.push(
      String.raw`${datePattern}(?<between>.{0,80}?)${separator}\s*${startPattern}`,
      String.raw`^${startPattern}[^@]{0,20}?\bon (?:[a-z]+[.,]* )?${datePattern}`,
    );
  }
  for (const pattern of patterns) {
    const m = new RegExp(pattern, "iu").exec(line);
    const groups = m?.groups ?? {};
    const between = groups["between"] ?? "";
    // The date's groups are the unnamed ones: first, or last after a time.
    const at = pattern.startsWith("^") ? 6 : 1;
    if (
      m &&
      isoOf(m[at]!, m[at + 1]!, m[at + 2]!) === date &&
      !deadline.test(between) &&
      !namesOtherDay(between, date)
    ) {
      return startOfRange(groups);
    }
  }
  return undefined;
}

/**
 * Minutes since midnight.
 *
 * @param time `HH:mm`.
 * @returns The minutes.
 */
function minutesOfDay(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

/**
 * The time a section's heading gives without a full date, as in "Time: 3:30 -
 * 5:00 p.m.". It counts only in the hour up to the agenda heading's time,
 * which is about when the meeting started.
 *
 * @param text The section's heading.
 * @param date The meeting's date, `YYYY-MM-DD`.
 * @param started The agenda heading's time, `HH:mm`.
 * @returns `HH:mm`, or undefined.
 */
export function sectionTime(
  text: string,
  date: string,
  started: string,
): string | undefined {
  const line = tidy(text);
  if (
    deadline.test(line) ||
    /\badjourn/iu.test(line) ||
    namesOtherDay(line, date)
  ) {
    return undefined;
  }
  const groups = new RegExp(startPattern, "iu").exec(line)?.groups;
  const time = groups && startOfRange(groups);
  if (time === undefined) {
    return undefined;
  }
  const early = minutesOfDay(started) - minutesOfDay(time);
  return early >= 0 && early <= 60 ? time : undefined;
}
