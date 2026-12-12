/**
 * Small helpers over node-html-parser for reading the county's Drupal markup.
 */
import { HTMLElement, NodeType, type Node } from "node-html-parser";

/**
 * Collapses runs of whitespace (including no-break spaces) to one space and
 * trims.
 *
 * @param text Text to tidy.
 * @returns The tidied text.
 */
export function squash(text: string): string {
  return text.replaceAll(/[\s ]+/gu, " ").trim();
}

/**
 * Whether a node is an element, optionally with the given tag name.
 *
 * @param node The node.
 * @param tag Lower-case tag name to match, if any.
 * @returns True for a matching element.
 */
export function isElement(node: Node, tag?: string): node is HTMLElement {
  return (
    node.nodeType === NodeType.ELEMENT_NODE &&
    node instanceof HTMLElement &&
    (tag === undefined || node.rawTagName.toLowerCase() === tag)
  );
}

/**
 * Child elements of a node, skipping text and comments.
 *
 * @param node The parent.
 * @returns Its element children in order.
 */
export function childElements(node: HTMLElement): HTMLElement[] {
  return node.childNodes.filter((c) => isElement(c));
}

/**
 * Whether a node is only whitespace text.
 *
 * @param node The node.
 * @returns True for blank text nodes and comments.
 */
function isBlank(node: Node): boolean {
  return node.nodeType !== NodeType.ELEMENT_NODE && squash(node.text) === "";
}

/**
 * The first meaningful child of an element, skipping blank text.
 *
 * @param node The parent.
 * @returns The first non-blank child, if any.
 */
export function firstContent(node: HTMLElement): Node | undefined {
  return node.childNodes.find((c) => !isBlank(c));
}

/**
 * The element's own text, leaving out nested lists, so a list item's text
 * doesn't include its sub-items.
 *
 * @param node The element.
 * @returns Its squashed text without nested `ol`/`ul` content.
 */
export function ownText(node: HTMLElement): string {
  const parts: string[] = [];
  const visit = (n: Node): void => {
    if (isElement(n, "ol") || isElement(n, "ul")) {
      return;
    }
    if (isElement(n)) {
      if (n.rawTagName.toLowerCase() === "br") {
        parts.push(" ");
      }
      for (const c of n.childNodes) {
        visit(c);
      }
      return;
    }
    parts.push(n.text);
  };
  for (const c of node.childNodes) {
    visit(c);
  }
  return squash(parts.join(""));
}

/**
 * Links in an element's own content, leaving out nested lists.
 *
 * @param node The element.
 * @returns The `a[href]` elements in document order.
 */
export function ownLinks(node: HTMLElement): HTMLElement[] {
  const links: HTMLElement[] = [];
  const visit = (n: HTMLElement): void => {
    for (const c of childElements(n)) {
      const tag = c.rawTagName.toLowerCase();
      if (tag === "ol" || tag === "ul") {
        continue;
      }
      if (tag === "a" && c.getAttribute("href") !== undefined) {
        links.push(c);
      } else {
        visit(c);
      }
    }
  };
  visit(node);
  return links;
}
