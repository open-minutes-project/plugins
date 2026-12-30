/**
 * Dates and times as people write them ("December 3, 2026", "10:00 a.m."), and
 * calendar arithmetic. Each reader returns undefined for what it can't read,
 * so a plugin decides whether that's an error.
 */
import { tidyText } from "./text.ts";

const months =
  "january february march april may june july august september october november december".split(
    " ",
  );

/**
 * Zero-pads a number to two digits.
 *
 * @param n The number.
 * @returns E.g. `"07"`.
 */
function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Builds a date from numbers.
 *
 * @param year Four-digit year.
 * @param month 1 to 12.
 * @param day 1 to 31.
 * @returns `YYYY-MM-DD`, or undefined when there's no such day.
 */
export function calendarDate(
  year: number,
  month: number,
  day: number,
): string | undefined {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
    ? d.toISOString().slice(0, 10)
    : undefined;
}

/**
 * Builds a date from the parts of a written one.
 *
 * @param month The month's English name, in full or cut to three letters or
 *   more, in any case.
 * @param day Day of the month.
 * @param year Four digits.
 * @returns `YYYY-MM-DD`, or undefined when there's no such month or day.
 */
export function writtenDate(
  month: string,
  day: string,
  year: string,
): string | undefined {
  const name = month.toLowerCase();
  const index = months.findIndex((m) => name.length > 2 && m.startsWith(name));
  return index === -1
    ? undefined
    : calendarDate(Number(year), index + 1, Number(day));
}

/**
 * A calendar date some days away.
 *
 * @param date `YYYY-MM-DD`.
 * @param days Days to add; negative to go back.
 * @returns `YYYY-MM-DD`.
 */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Turns the parts of a 12-hour time into a 24-hour one.
 *
 * @param hour 1 to 12.
 * @param minute Two digits; the hour exactly when left out.
 * @param half `a` or `p`, in either case.
 * @returns `HH:mm`, or undefined when out of range.
 */
export function clockTime(
  hour: string,
  minute: string | undefined,
  half: string,
): string | undefined {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (h < 1 || h > 12 || m > 59) {
    return undefined;
  }
  return `${pad((h % 12) + (half.toLowerCase() === "p" ? 12 : 0))}:${pad(m)}`;
}

/**
 * Reads text that is a 12-hour time and nothing else.
 *
 * @param text E.g. `2:00 PM`, `9:30 a.m.` or `12 pm`.
 * @returns `HH:mm`, or undefined.
 */
export function readClockTime(text: string): string | undefined {
  const m = /^(\d{1,2})(?::(\d{2}))?\s?([ap])\.?\s?m\.?$/iu.exec(
    tidyText(text),
  );
  return m === null ? undefined : clockTime(m[1]!, m[2], m[3]!);
}
