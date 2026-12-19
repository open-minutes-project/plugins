/**
 * Small helpers over node-html-parser for reading portland.gov's Drupal
 * markup.
 */
import { parse, type HTMLElement } from "node-html-parser";

/**
 * Collapses runs of whitespace (including no-break spaces) to one space and
 * trims.
 *
 * @param text Text to tidy.
 * @returns The tidied text.
 */
export function squash(text: string): string {
  return text.replaceAll(/[\s\u00A0]+/gu, " ").trim();
}

/**
 * An element's text with `<br>` and block ends as line breaks, each line
 * squashed, blank lines dropped.
 *
 * @param el The element.
 * @returns Its text, one line per block.
 */
export function blockText(el: HTMLElement): string {
  // Source line breaks are formatting: only tags break lines.
  const html = el.innerHTML
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/<br\s*\/?>/giu, "\n")
    .replaceAll(/<\/(?:p|li|div|h\d|tr)>/giu, "$&\n");
  // Parse again so entities decode the way the rest of the page's text does.
  return parse(html)
    .text.split("\n")
    .map((line) => squash(line))
    .filter((line) => line !== "")
    .join("\n");
}

/**
 * The text of a Drupal field inside an element, by its machine name.
 *
 * @param el The element holding the field.
 * @param name e.g. `field-time-requested`.
 * @returns The field's value text without its label, or undefined.
 */
export function fieldText(el: HTMLElement, name: string): string | undefined {
  const field = el.querySelector(`.field--name-${name}`);
  if (field === null) {
    return undefined;
  }
  const label = squash(field.querySelector(".field__label")?.text ?? "");
  const text = squash(field.text);
  const value = squash(
    text.startsWith(label) ? text.slice(label.length) : text,
  );
  return value === "" ? undefined : value;
}

/**
 * The values of a multi-value Drupal field.
 *
 * @param el The element holding the field.
 * @param name e.g. `field-introduced-by`.
 * @returns Each `.field__item`'s text; empty when the field is absent.
 */
export function fieldItems(el: HTMLElement, name: string): string[] {
  const field = el.querySelector(`.field--name-${name}`);
  return (field?.querySelectorAll(".field__item") ?? [])
    .map((item) => squash(item.text))
    .filter((t) => t !== "");
}
