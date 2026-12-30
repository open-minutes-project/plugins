/**
 * Small helpers over node-html-parser for reading portland.gov's Drupal
 * markup.
 */
import { tidyText } from "@pma/source-sdk";
import { parse, type HTMLElement } from "node-html-parser";

/**
 * An element's text with `<br>` and block ends as line breaks, each line
 * tidied, blank lines dropped.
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
    .map((line) => tidyText(line))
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
  const label = tidyText(field.querySelector(".field__label")?.text ?? "");
  const text = tidyText(field.text);
  const value = tidyText(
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
    .map((item) => tidyText(item.text))
    .filter((t) => t !== "");
}
