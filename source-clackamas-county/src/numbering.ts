/**
 * Agenda numbering: the markers ordered lists show, as the county's agendas
 * number their items ("IV", "B", "3").
 */
import type { HTMLElement } from "node-html-parser";

const romanNumerals: readonly [number, string][] = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

/**
 * Formats a number as a Roman numeral.
 *
 * @param n A positive integer.
 * @returns e.g. `"IV"`.
 */
function toRoman(n: number): string {
  let rest = n;
  let out = "";
  for (const [value, numeral] of romanNumerals) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

/**
 * Formats a number as a letter sequence: 1 → A, 26 → Z, 27 → AA.
 *
 * @param n A positive integer.
 * @returns The letters.
 */
function toLetters(n: number): string {
  let rest = n;
  let out = "";
  while (rest > 0) {
    const r = (rest - 1) % 26;
    out = String.fromCodePoint(65 + r) + out;
    rest = Math.floor((rest - 1) / 26);
  }
  return out;
}

/**
 * The letter after another: A → B.
 *
 * @param letter One upper-case letter.
 * @returns The next letter.
 */
export function nextLetter(letter: string): string {
  return String.fromCodePoint((letter.codePointAt(0) ?? 64) + 1);
}

/**
 * The marker a browser would show for an ordered-list item.
 *
 * @param list The `ol`.
 * @param index Zero-based position among its items.
 * @returns e.g. `"II"`, `"B"`, `"3"`.
 */
export function listMarker(list: HTMLElement, index: number): string {
  const start = Math.trunc(Number(list.getAttribute("start") ?? "1"));
  const n = (Number.isNaN(start) ? 1 : start) + index;
  switch (list.getAttribute("type")) {
    case "I": {
      return toRoman(n);
    }
    case "i": {
      return toRoman(n).toLowerCase();
    }
    case "A": {
      return toLetters(n);
    }
    case "a": {
      return toLetters(n).toLowerCase();
    }
    default: {
      return String(n);
    }
  }
}
