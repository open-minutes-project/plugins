/**
 * Reads a meeting page's materials in either layout (see page.ts): the inline
 * "Meeting materials" panel with HTML agenda and minutes sections, or the
 * older Drupal link fields.
 */
import { tidyText } from "@pma/source-sdk";
import type { Artifact, ArtifactType } from "@pma/source-sdk";
import { parse, type HTMLElement, type Node } from "node-html-parser";

import { isElement, ownText } from "./html.ts";
import {
  isDocument,
  parseYouTube,
  resolveHref,
  typeFromLabel,
  videoExtras,
} from "./links.ts";

/** Draft minutes headings say so; anything else is taken as approved. */
const draftPattern = /\bdraft\b/iu;

/** A page section under `<h2 id=…>`. */
export interface Section {
  heading: string;
  nodes: Node[];
}

/**
 * Splits the body into its preamble and `<h2 id=…>` sections.
 *
 * @param body The body field.
 * @returns Nodes before the first `h2`, and each section's heading and nodes.
 */
export function sections(body: HTMLElement): {
  preamble: Node[];
  byId: Map<string, Section>;
} {
  const preamble: Node[] = [];
  const byId = new Map<string, Section>();
  let current: Node[] = preamble;
  for (const node of body.childNodes) {
    if (isElement(node, "h2")) {
      const id = node.getAttribute("id") ?? tidyText(node.text).toLowerCase();
      const section: Section = { heading: tidyText(node.text), nodes: [] };
      byId.set(id, section);
      current = section.nodes;
    } else {
      current.push(node);
    }
  }
  return { preamble, byId };
}

/**
 * Serializes nodes as HTML, for an inline artifact the host hashes.
 *
 * @param nodes The nodes.
 * @returns Their HTML, trimmed.
 */
export function toHtml(nodes: readonly Node[]): string {
  return nodes
    .map((n) => n.toString())
    .join("")
    .trim();
}

/**
 * Finds a panel column by the bold label at its top.
 *
 * @param scope Where to look.
 * @param label e.g. "Meeting materials".
 * @returns The column, if present.
 */
export function panelColumn(
  scope: HTMLElement,
  label: string,
): HTMLElement | undefined {
  return scope
    .querySelectorAll(".panel-body [class*='col-']")
    .find((col) =>
      col
        .querySelectorAll("strong")
        .some((s) => tidyText(s.text).toLowerCase() === label.toLowerCase()),
    );
}

/**
 * Makes an artifact for a linked file, typing YouTube links as video.
 *
 * @param type The artifact type.
 * @param title The page's label for it.
 * @param url The resolved link.
 * @returns The artifact.
 */
function linkArtifact(type: ArtifactType, title: string, url: URL): Artifact {
  const youTube = parseYouTube(url);
  const isVideo = type === "video" || youTube !== undefined;
  return {
    type: isVideo ? "video" : type,
    title,
    url: url.href,
    ...(type === "audio" ? { mediaType: "audio/mpeg" } : {}),
    ...(youTube === undefined ? {} : { extras: videoExtras(youTube) }),
  };
}

/**
 * Reads where the meeting is held from the "Attend the meeting" panel
 * (inline layout) or the "Attend in person" box (field layout).
 *
 * @param body The body field.
 * @returns The place, if the page gives one.
 */
export function location(body: HTMLElement): string | undefined {
  const attend = panelColumn(body, "Attend the meeting");
  if (attend !== undefined) {
    const place = attend
      .querySelectorAll("li")
      .find((li) => !/zoom|youtube|webinar/iu.test(li.toString()));
    return place === undefined ? undefined : ownText(place) || undefined;
  }
  const inPerson = body
    .querySelectorAll("p")
    .find((p) => /^attend in person\b/iu.test(tidyText(p.text)));
  if (inPerson !== undefined) {
    const lines = inPerson.innerHTML
      .split(/<br\s*\/?>/iu)
      .slice(1)
      .map((line) => tidyText(parse(line).text).replace(/\s*\bmap$/u, ""))
      .filter((line) => line !== "");
    return lines.length === 0 ? undefined : lines.join(", ");
  }
  return undefined;
}

/**
 * An inline artifact for a section of the page, such as `#minutes`.
 *
 * @param pageUrl The meeting page.
 * @param id The section's ID.
 * @param section The section.
 * @param label The materials panel's label for it.
 * @returns The artifact, or undefined if the section is empty or not an
 *   agenda or minutes.
 */
function sectionArtifact(
  pageUrl: string,
  id: string,
  section: Section | undefined,
  label: string,
): Artifact | undefined {
  if (section === undefined || section.nodes.length === 0) {
    return undefined;
  }
  const type = typeFromLabel(label || section.heading, new URL(pageUrl));
  if (type !== "agenda" && type !== "minutes") {
    return undefined;
  }
  return {
    type,
    title: section.heading,
    url: `${pageUrl}#${id}`,
    ...(type === "minutes"
      ? { stage: draftPattern.test(section.heading) ? "draft" : "approved" }
      : {}),
    inline: { mediaType: "text/html", text: toHtml(section.nodes) },
  };
}

/**
 * Reads the inline layout's "Meeting materials" links.
 *
 * @param materials The panel column.
 * @param byId The page's sections.
 * @param pageUrl The meeting page.
 * @returns Artifacts in panel order.
 */
export function materialArtifacts(
  materials: HTMLElement | undefined,
  byId: ReadonlyMap<string, Section>,
  pageUrl: string,
): Artifact[] {
  const artifacts: Artifact[] = [];
  for (const a of materials?.querySelectorAll("a[href]") ?? []) {
    const href = a.getAttribute("href") ?? "";
    const label = tidyText(a.text);
    if (href.startsWith("#")) {
      const id = href.slice(1);
      const artifact = sectionArtifact(pageUrl, id, byId.get(id), label);
      if (artifact !== undefined) {
        artifacts.push(artifact);
      }
      continue;
    }
    const url = resolveHref(href, pageUrl);
    if (
      url !== undefined &&
      (isDocument(url) || parseYouTube(url) !== undefined)
    ) {
      artifacts.push(linkArtifact(typeFromLabel(label, url), label, url));
    }
  }
  return artifacts;
}

/** The field layout's link fields, by artifact type. */
const linkFields = ["agenda", "packet", "minutes", "video", "audio"] as const;

/**
 * Reads the field layout's link fields. Inline pages don't have them, but
 * reading them regardless means a page mixing both loses nothing.
 *
 * @param article The meeting article.
 * @param pageUrl The meeting page.
 * @returns Artifacts in field order.
 */
export function fieldArtifacts(
  article: HTMLElement,
  pageUrl: string,
): Artifact[] {
  const artifacts: Artifact[] = [];
  for (const kind of linkFields) {
    const links = article.querySelectorAll(
      `.field--name-field-ccts-${kind} a[href]`,
    );
    for (const [i, a] of links.entries()) {
      const url = resolveHref(a.getAttribute("href") ?? "", pageUrl);
      if (url === undefined) {
        continue;
      }
      artifacts.push({
        ...linkArtifact(kind, tidyText(a.text) || kind, url),
        ...(links.length > 1 ? { sequence: i } : {}),
      });
    }
  }
  return artifacts;
}
