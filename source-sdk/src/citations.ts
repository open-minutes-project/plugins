/**
 * Helps plugins pass closed-session citations to the host without knowing
 * any state's citation style: the host reads the statutes from this text
 * with the meeting's state profile (`@pma/legal`), and keeps text it can't
 * read as written.
 */

/** A section number followed by a subsection, or a section sign. */
const marker = /§|\d[\d.:-]*\s*\(\s*[0-9a-z]+\s*\)/iu;

/**
 * The sentences of an agenda that cite a statute, for a closed session's
 * `closedAuthority`.
 *
 * @param text Agenda text. Of each line, only the first sentence that cites
 *   a statute is kept, so boilerplate after it (a notice to the media that
 *   cites other law) is left out.
 * @returns The citing sentences, trimmed and joined with " ", or undefined.
 */
export function findCitationText(text: string): string | undefined {
  const found = new Set<string>();
  for (const line of text.split(/\r?\n/u)) {
    const first = line
      .split(/(?<=[\d)][.;])\s+(?=[A-Z])/u)
      .map((s) => s.replaceAll(/\s+/gu, " ").trim())
      .find((s) => marker.test(s));
    if (first !== undefined) {
      found.add(first.length > 300 ? `${first.slice(0, 300)}…` : first);
    }
  }
  return found.size === 0 ? undefined : [...found].join(" ");
}
