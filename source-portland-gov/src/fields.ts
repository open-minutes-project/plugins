/**
 * Reads the Drupal fields of an agenda item.
 */
import { tidyText } from "@pma/source-sdk";
import type { Extras } from "@pma/source-sdk";
import type { HTMLElement } from "node-html-parser";

import { blockText } from "./html.ts";

/** One extras value. */
export type JsonValue = Extras[string];

/**
 * Every labelled field in an element, by its visible label.
 *
 * @param el The item.
 * @returns Label → value; multi-value fields ("Introduced by") are arrays.
 */
export function labelledFields(
  el: HTMLElement,
): Record<string, string | string[]> {
  const fields: Record<string, string | string[]> = {};
  for (const field of el.querySelectorAll(".field--label-inline")) {
    const label = tidyText(field.querySelector(".field__label")?.text ?? "");
    if (label === "") {
      continue;
    }
    const items = field.querySelector(".field__items");
    if (items === null) {
      const text = tidyText(field.text);
      fields[label] = tidyText(text.slice(text.indexOf(label) + label.length));
    } else {
      fields[label] = items
        .querySelectorAll(".field__item")
        .map((i) => tidyText(i.text));
    }
  }
  return fields;
}

/**
 * Reads a roll call: "Aye (11): Clark, Green, …", "Absent (1): Novick".
 *
 * @param el The item.
 * @returns Vote → names, or undefined without one.
 */
export function votes(el: HTMLElement): Record<string, string[]> | undefined {
  const field = el.querySelector(".field--name-field-votes");
  if (field === null) {
    return undefined;
  }
  const result: Record<string, string[]> = {};
  for (const strong of field.querySelectorAll("li > strong")) {
    const vote = tidyText(strong.text).replace(/\s*\(\d+\):?$/u, "");
    const names = (strong.parentNode?.querySelectorAll("ul li") ?? []).map(
      (li) => tidyText(li.text),
    );
    result[vote] = names;
  }
  return result;
}

/**
 * The text of a long-text field, one line per paragraph.
 *
 * @param el The item.
 * @param name The field's machine name.
 * @returns Its text, or undefined.
 */
export function longText(el: HTMLElement, name: string): string | undefined {
  const field = el.querySelector(`.field--name-${name}`);
  const text = field === null ? "" : blockText(field);
  return text === "" ? undefined : text;
}

/**
 * Drops undefined and empty values so extras stay small and stable.
 *
 * @param values Candidate extras.
 * @returns The ones with content.
 */
export function compact(
  values: Record<string, JsonValue | undefined>,
): Record<string, JsonValue> {
  return Object.fromEntries(
    Object.entries(values).filter(
      (e): e is [string, JsonValue] =>
        e[1] !== undefined &&
        !(Array.isArray(e[1]) && e[1].length === 0) &&
        !(typeof e[1] === "object" && Object.keys(e[1] ?? {}).length === 0),
    ),
  );
}
