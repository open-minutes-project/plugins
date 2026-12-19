/**
 * Meeting refs: the listing year and the meeting ID, e.g. `2026/918`. PrimeGov
 * has no endpoint for one meeting, so `getMeeting` reads that year's listing.
 */

/** A parsed ref. */
export interface MeetingRef {
  year: number;
  id: number;
}

/**
 * Formats a ref.
 *
 * @param ref Year and ID.
 * @returns e.g. `2026/918`.
 */
export function formatRef(ref: MeetingRef): string {
  return `${ref.year}/${ref.id}`;
}

/**
 * Parses a ref.
 *
 * @param ref e.g. `2026/918`.
 * @returns Year and ID.
 */
export function parseRef(ref: string): MeetingRef {
  const match = /^(\d{4})\/(\d+)$/u.exec(ref);
  if (!match) {
    throw new Error(`invalid ref: "${ref}"`);
  }
  return { year: Number(match[1]), id: Number(match[2]) };
}
