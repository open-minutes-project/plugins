/**
 * Time zone helpers built on `Intl`, which Workers and Node both provide.
 * Sources usually publish local wall-clock times; records store UTC plus the
 * IANA zone.
 */

const localPattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/u;

/**
 * Offset of a zone from UTC at an instant, in minutes (west is negative).
 *
 * @param epochMs The instant.
 * @param timeZone IANA zone name.
 * @returns Minutes to add to UTC to get local time.
 */
function offsetMinutes(epochMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(epochMs));
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((asUtc - Math.floor(epochMs / 1000) * 1000) / 60_000);
}

/**
 * Converts a local wall-clock time in a zone to a UTC instant. Ambiguous
 * times resolve like Temporal's `compatible` option: in a DST overlap the
 * earlier instant wins, and a time in a DST gap moves forward by the gap.
 *
 * @param local `YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss`.
 * @param timeZone IANA zone name, e.g. `America/Los_Angeles`.
 * @returns ISO 8601 UTC instant, e.g. `2026-12-03T18:00:00.000Z`.
 */
export function zonedToUtc(local: string, timeZone: string): string {
  const m = localPattern.exec(local);
  if (m === null) {
    throw new RangeError(`not a local date-time: "${local}"`);
  }
  const [, y, mo, d, h, mi, s] = m;
  const wall = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s ?? 0),
  );
  // Try the offsets in force a day either side; keep the earliest that maps
  // back to the same wall time.
  const candidates = [
    offsetMinutes(wall - 86_400_000, timeZone),
    offsetMinutes(wall + 86_400_000, timeZone),
  ].map((offset) => wall - offset * 60_000);
  const exact = candidates
    .filter((t) => t + offsetMinutes(t, timeZone) * 60_000 === wall)
    .toSorted((a, b) => a - b);
  const chosen = exact[0] ?? Math.max(...candidates);
  return new Date(chosen).toISOString();
}

/**
 * The local calendar date of an instant in a zone.
 *
 * @param instant An ISO 8601 instant.
 * @param timeZone IANA zone name.
 * @returns `YYYY-MM-DD`.
 */
export function localDate(instant: string, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
}

/**
 * The start of a meeting on a local date, marked when its time isn't known.
 *
 * @param date `YYYY-MM-DD`.
 * @param time `HH:mm`, or undefined when the source gives none.
 * @param timeZone IANA zone name.
 * @returns The fields to spread into a meeting or listing: the start, which is
 *   local midnight when the time is unknown, and `startTimeUnknown` then.
 */
export function startAt(
  date: string,
  time: string | undefined,
  timeZone: string,
): { start: string; startTimeUnknown?: true } {
  return time === undefined
    ? { start: zonedToUtc(`${date}T00:00`, timeZone), startTimeUnknown: true }
    : { start: zonedToUtc(`${date}T${time}`, timeZone) };
}

/**
 * Whether an instant is the start of its local date.
 *
 * @param instant An ISO 8601 instant.
 * @param timeZone IANA zone name.
 * @returns True at local midnight.
 */
export function isLocalMidnight(instant: string, timeZone: string): boolean {
  const midnight = zonedToUtc(
    `${localDate(instant, timeZone)}T00:00`,
    timeZone,
  );
  return Date.parse(midnight) === Date.parse(instant);
}
