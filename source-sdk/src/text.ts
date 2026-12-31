/**
 * Text from a page, tidied the same way by every plugin.
 */

/** Zero-width characters, which sites leave behind and nobody sees. */
const invisible = new RegExp("[\\u200B-\\u200D\\uFEFF]", "gu");

/**
 * Drops zero-width characters, collapses whitespace (non-breaking spaces and
 * line breaks included) to single spaces, and trims.
 *
 * @param text Text from a page.
 * @returns One tidy line.
 */
export function tidyText(text: string): string {
  return text.replaceAll(invisible, "").replaceAll(/\s+/gu, " ").trim();
}
