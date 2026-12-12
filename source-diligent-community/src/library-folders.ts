/**
 * Reads Document Library folders: lists them through the portal's
 * `/api/documents` endpoint, finds configured folders by path, and groups
 * their files into meetings by the date and session in each file name.
 */
import {
  fetchJson,
  z,
  type PluginContext,
  type RawPayload,
} from "@pma/source-sdk";

import type { DiligentConfig, LibraryFolderConfig } from "./config.ts";
import { parseLibraryFileName, type ParsedFileName } from "./filename.ts";

const apiFolder = z.array(
  z.object({
    guid: z.uuid(),
    folder: z.boolean(),
    title: z.string(),
    /** With its dot, e.g. `.pdf`; empty for folders. */
    extension: z.string(),
  }),
);

/** One entry of a library folder. */
export type ApiEntry = z.infer<typeof apiFolder>[number];

/** One file whose name parsed. */
export interface LibraryFile {
  entry: ApiEntry;
  parsed: ParsedFileName;
}

/**
 * Collapses whitespace, case and trailing dots, for matching titles.
 *
 * @param s A title.
 * @returns The normalized title.
 */
function normalize(s: string): string {
  return s.replaceAll(/\s+/gu, " ").trim().replace(/\.+$/u, "").toLowerCase();
}

/** Reads library folders, keeping each listing once and its raw payload. */
export class LibraryReader {
  readonly raw: RawPayload[] = [];
  readonly #listings = new Map<string, ApiEntry[]>();
  readonly #ctx: PluginContext<DiligentConfig>;

  /** @param ctx Plugin context. */
  constructor(ctx: PluginContext<DiligentConfig>) {
    this.#ctx = ctx;
  }

  /**
   * Lists one folder (the root when `guid` is undefined).
   *
   * @param guid The folder's GUID.
   * @returns Its entries.
   */
  async list(guid?: string): Promise<ApiEntry[]> {
    const key = guid ?? "";
    const known = this.#listings.get(key);
    if (known !== undefined) {
      return known;
    }
    const { baseUrl } = this.#ctx.config;
    const url =
      guid === undefined
        ? `${baseUrl}/api/documents?type=1`
        : `${baseUrl}/api/documents?type=1&id=${guid}`;
    const { data, raw } = await fetchJson(this.#ctx, url);
    const entries = apiFolder.parse(data);
    this.raw.push(raw);
    this.#listings.set(key, entries);
    return entries;
  }

  /**
   * Finds a folder by its path of titles from the root.
   *
   * @param path e.g. `2024/City Council`.
   * @returns The folder's GUID.
   */
  async resolve(path: string): Promise<string> {
    let guid: string | undefined;
    for (const segment of path.split("/").map((s) => s.trim())) {
      // oxlint-disable-next-line no-await-in-loop -- each level needs its parent
      const entries = await this.list(guid);
      const next = entries.find(
        (e) => e.folder && normalize(e.title) === normalize(segment),
      );
      if (next === undefined) {
        throw new Error(`Document Library folder not found: "${path}"`);
      }
      guid = next.guid;
    }
    if (guid === undefined) {
      throw new Error(`empty Document Library path`);
    }
    return guid;
  }
}

/**
 * Parses a folder's files and groups them by date and session. Files that
 * don't parse go to `onUnreadable` (listing reports them as import errors, so
 * they aren't skipped silently), unless the folder's settings ignore them.
 *
 * @param folder The folder's settings.
 * @param entries The folder's listing.
 * @param onUnreadable Called with each file whose name doesn't parse.
 * @returns Files grouped by `{date}:{session}`.
 */
export function groupFiles(
  folder: LibraryFolderConfig,
  entries: ApiEntry[],
  onUnreadable?: (file: { folder: string; file: string; guid: string }) => void,
): Map<string, LibraryFile[]> {
  const ignored = new Set((folder.ignore ?? []).map((t) => normalize(t)));
  const groups = new Map<string, LibraryFile[]>();
  for (const entry of entries) {
    if (entry.folder) {
      continue;
    }
    // `extension` includes its dot, e.g. ".pdf".
    const fileName = `${entry.title}${entry.extension}`;
    if (
      ignored.has(normalize(entry.title)) ||
      ignored.has(normalize(fileName))
    ) {
      continue;
    }
    const parsed = parseLibraryFileName(entry.title);
    if (parsed === undefined) {
      onUnreadable?.({ folder: folder.path, file: fileName, guid: entry.guid });
      continue;
    }
    const key = `${parsed.date}:${parsed.session}`;
    groups.set(key, [...(groups.get(key) ?? []), { entry, parsed }]);
  }
  return groups;
}
