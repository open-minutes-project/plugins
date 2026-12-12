/**
 * Small helpers over htmlparser2's DOM, for the HTML that Diligent Community
 * generates from Word documents (via Aspose).
 */
import { isTag, type ChildNode, type Element } from "domhandler";
import { DomUtils } from "htmlparser2";

const invisible = new RegExp("[\\u200B-\\u200D\\uFEFF]", "gu");

/**
 * Text of a node with runs of whitespace (including non-breaking spaces)
 * collapsed and zero-width characters removed.
 *
 * @param node The node or nodes.
 * @returns Trimmed text.
 */
export function text(node: ChildNode | ChildNode[]): string {
  return DomUtils.textContent(node)
    .replaceAll(invisible, "")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

/**
 * Nearest ancestor with the given tag.
 *
 * @param node Where to start.
 * @param tag Tag name, lower case.
 * @returns The ancestor, or undefined.
 */
export function ancestor(node: ChildNode, tag: string): Element | undefined {
  let current = node.parent;
  while (current !== null) {
    if (isTag(current) && current.name === tag) {
      return current;
    }
    current = current.parent;
  }
  return undefined;
}

/**
 * The first child element of `parent` with the given tag.
 *
 * @param parent The parent element.
 * @param tag Tag name, lower case.
 * @returns The child, or undefined.
 */
export function childTag(parent: Element, tag: string): Element | undefined {
  return parent.children.find((c): c is Element => isTag(c) && c.name === tag);
}

/**
 * The visible `<td>` cells of the first row inside `table`. Spacer cells are
 * `aria-hidden`; older agendas put one before the number.
 *
 * @param table A `<table>` element.
 * @returns Its first row's visible cells.
 */
export function firstRowCells(table: Element): Element[] {
  const row = DomUtils.findOne((e) => e.name === "tr", table.children, true);
  return row === null
    ? []
    : row.children.filter(
        (c): c is Element =>
          isTag(c) && c.name === "td" && c.attribs["aria-hidden"] !== "true",
      );
}
