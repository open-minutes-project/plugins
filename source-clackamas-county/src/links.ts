/**
 * Classifies and normalizes links found on meeting pages: county documents,
 * YouTube recordings, and the rest (which are ignored).
 */
// cspell:ignore youtu
import type { ArtifactType, Extras } from "@pma/source-sdk";

/** Hosts that serve county documents. `dochub` is the old name of `docs`. */
const docHosts = new Set([
  "docs.clackamas.us",
  "dochub.clackamas.us",
  "mediastream.clackamas.us",
]);

/** The county site, whose `/node/…` short links redirect to documents. */
const siteHosts = new Set(["www.clackamas.us", "clackamas.us"]);

/**
 * Resolves an `href` against the page and normalizes document hosts, so the
 * same file is one URL whichever host a page used. Pages before 2025 link
 * `dochub.clackamas.us`, which serves the same UUIDs as `docs.clackamas.us`.
 *
 * @param href The link as written.
 * @param pageUrl The page it's on.
 * @returns The absolute URL, or undefined if it can't be parsed or isn't web.
 */
export function resolveHref(href: string, pageUrl: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(href.trim(), pageUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return undefined;
  }
  if (url.hostname === "dochub.clackamas.us") {
    url.hostname = "docs.clackamas.us";
  }
  if (url.hostname === "docs.clackamas.us") {
    url.protocol = "https:";
  }
  return url;
}

/**
 * Whether a link points at a document file (a PDF, an MP3, or a short link
 * that redirects to one), as opposed to a page or another site.
 *
 * @param url The resolved link.
 * @returns True for county documents.
 */
export function isDocument(url: URL): boolean {
  if (docHosts.has(url.hostname)) {
    return true;
  }
  if (siteHosts.has(url.hostname)) {
    return (
      url.pathname.startsWith("/node/") ||
      url.pathname.startsWith("/sites/default/files/")
    );
  }
  return false;
}

/** A YouTube recording link: its video ID and start offset. */
export interface YouTubeLink {
  id: string;
  startSeconds?: number;
}

const youTubeIdPattern = /^[\w-]{11}$/u;

/**
 * Parses a link to one YouTube video. Channel and live-stream links aren't
 * videos and return undefined.
 *
 * @param url The resolved link.
 * @returns The video ID and offset, if it is one.
 */
export function parseYouTube(url: URL): YouTubeLink | undefined {
  const host = url.hostname.replace(/^(?:www|m)\./u, "");
  let id: string | undefined;
  if (host === "youtu.be") {
    id = url.pathname.slice(1);
  } else if (host === "youtube.com" && url.pathname === "/watch") {
    id = url.searchParams.get("v") ?? undefined;
  } else if (host === "youtube.com" && url.pathname.startsWith("/live/")) {
    id = url.pathname.slice("/live/".length);
  }
  if (id === undefined || !youTubeIdPattern.test(id)) {
    return undefined;
  }
  const t = url.searchParams.get("t") ?? url.searchParams.get("start");
  const seconds = t === null ? undefined : parseOffset(t);
  return seconds === undefined ? { id } : { id, startSeconds: seconds };
}

/**
 * Reads a YouTube `t` value such as `7309s`, `7309` or `2h1m49s`.
 *
 * @param t The value.
 * @returns Seconds, or undefined if unreadable.
 */
function parseOffset(t: string): number | undefined {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/u.exec(t);
  if (m === null || t === "") {
    return undefined;
  }
  const [, h = "0", min = "0", s = "0"] = m;
  return Number(h) * 3600 + Number(min) * 60 + Number(s);
}

/**
 * Extras to keep with a video artifact.
 *
 * @param link The parsed YouTube link.
 * @returns `youtubeId`, and `startSeconds` when the video covers several
 *   sessions and this one starts partway in.
 */
export function videoExtras(link: YouTubeLink): Extras {
  return link.startSeconds === undefined
    ? { youtubeId: link.id }
    : { youtubeId: link.id, startSeconds: link.startSeconds };
}

/**
 * Guesses an artifact type from the label a page gives a material link.
 *
 * @param label The link text, e.g. "packet" or "draft minutes".
 * @param url The resolved link.
 * @returns The artifact type.
 */
export function typeFromLabel(label: string, url: URL): ArtifactType {
  const l = label.toLowerCase();
  if (parseYouTube(url) !== undefined || /\bvideo\b/u.test(l)) {
    return "video";
  }
  if (/\baudio\b/u.test(l) || url.pathname.endsWith(".mp3")) {
    return "audio";
  }
  if (/\bminutes\b/u.test(l)) {
    return "minutes";
  }
  if (/\bpacket\b/u.test(l)) {
    return "packet";
  }
  if (/\bagenda\b/u.test(l)) {
    return "agenda";
  }
  return "attachment";
}
