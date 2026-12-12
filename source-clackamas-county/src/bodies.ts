/**
 * Bodies that meet jointly with the Board of County Commissioners. They have
 * no meeting listings of their own: their business is a section of a Board
 * meeting ("HOUSING AUTHORITY CONSENT AGENDA") or named in its title
 * ("Executive Sessions: BCC, WES and NCPRD").
 */
import type { ExternalIdentifier } from "@pma/source-sdk";

/** Plugin ID, also the prefix of every identifier scheme it emits. */
export const PLUGIN_ID = "clackamas-county";

/**
 * Codes for the joint bodies, in the order meetings list them. Acronyms match
 * case-sensitively, so a person named Wes isn't a sewer district.
 */
export const jointBodies = [
  {
    code: "housing-authority",
    patterns: [/\bhousing authority\b/iu, /\bHACC\b/u],
  },
  {
    code: "wes",
    patterns: [/\bwater environment services\b/iu, /\bWES\b/u],
  },
  {
    code: "ncprd",
    patterns: [/\bnorth clackamas parks\b/iu, /\bNCPRD\b/u],
  },
] as const;

/**
 * Identifier for one of the county's bodies. Each source's configuration maps
 * these to bodies in the app.
 *
 * @param code e.g. `"bcc"`, `"c4"`, `"wes"`.
 * @returns The external identifier.
 */
export function bodyId(code: string): ExternalIdentifier {
  return { scheme: `${PLUGIN_ID}:body`, value: code };
}

/**
 * Finds the joint body a section heading or title names.
 *
 * @param text A heading such as "WATER ENVIRONMENT SERVICES CONSENT AGENDA".
 * @returns The body's code, or undefined for the Board's own sections.
 */
export function matchJointBody(text: string): string | undefined {
  return jointBodies.find((b) => b.patterns.some((p) => p.test(text)))?.code;
}

/**
 * Every joint body a meeting title names, e.g. both WES and NCPRD in
 * "Executive Sessions: BCC, WES and NCPRD".
 *
 * @param title The meeting title.
 * @returns Body codes, in the order of {@link jointBodies}.
 */
export function jointBodiesInTitle(title: string): string[] {
  return jointBodies
    .filter((b) => b.patterns.some((p) => p.test(title)))
    .map((b) => b.code);
}
