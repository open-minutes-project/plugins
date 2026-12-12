/**
 * Pure helpers that turn a Document Library folder's grouped files into
 * meeting fields: start time, title, bodies and artifacts.
 */
import type { Artifact } from "@pma/source-sdk";

import { documentUrl, type LibraryFolderConfig } from "./config.ts";
import { SESSION_LABELS, type LibrarySession } from "./filename.ts";
import type { LibraryFile } from "./library-folders.ts";

/**
 * Local start time for a session, from the folder's settings.
 *
 * @param folder The folder's settings.
 * @param session The session.
 * @returns `HH:MM`, or undefined when not configured.
 */
export function startTime(
  folder: LibraryFolderConfig,
  session: LibrarySession,
): string | undefined {
  const times = folder.times;
  if (times === undefined || session === "meeting") {
    return times?.default;
  }
  return times[session] ?? times.default;
}

/**
 * The year a folder covers, when its path starts with one.
 *
 * @param folder The folder's settings.
 * @returns The year, or undefined.
 */
export function folderYear(folder: LibraryFolderConfig): number | undefined {
  const first = folder.path.split("/")[0]?.trim() ?? "";
  return /^\d{4}$/u.test(first) ? Number(first) : undefined;
}

/**
 * Bodies named as joint parties in any of a group's file names.
 *
 * @param files The group's files.
 * @returns Names, in order, without duplicates.
 */
export function jointBodies(files: LibraryFile[]): string[] {
  return [...new Set(files.flatMap((f) => f.parsed.jointWith))];
}

/**
 * Meeting title for a group of files, from the folder's name (the body as
 * the library writes it) and the session.
 *
 * @param folder The folder's settings.
 * @param files The group's files.
 * @param session The session.
 * @returns e.g. `City Council Work Session (Joint with Parks Advisory Committee)`.
 */
export function meetingTitle(
  folder: LibraryFolderConfig,
  files: LibraryFile[],
  session: LibrarySession,
): string {
  const body = folder.path.split("/").at(-1)?.trim() ?? folder.path;
  const base =
    session === "meeting" ? body : `${body} ${SESSION_LABELS[session]}`;
  const joint = jointBodies(files);
  return joint.length === 0 ? base : `${base} (Joint with ${joint.join(", ")})`;
}

/**
 * Artifacts for a group's files. Files are numbered only when a kind
 * repeats, e.g. a packet in two parts.
 *
 * @param baseUrl The portal's base URL.
 * @param files The group's files, in order.
 * @returns One artifact per file.
 */
export function libraryArtifacts(
  baseUrl: string,
  files: LibraryFile[],
): Artifact[] {
  const perKind = Map.groupBy(files, (f) => f.parsed.kind);
  return files.map(({ entry, parsed }) => {
    const sameKind = perKind.get(parsed.kind) ?? [];
    const artifact: Artifact = {
      type: parsed.kind,
      title: parsed.label,
      url: documentUrl(baseUrl, entry.guid),
    };
    if (sameKind.length > 1) {
      artifact.sequence = sameKind.findIndex((f) => f.entry === entry);
    }
    if (entry.extension.toLowerCase() === ".pdf") {
      artifact.mediaType = "application/pdf";
    }
    if (parsed.kind === "minutes") {
      // Library minutes were posted after the fact, once approved.
      artifact.stage = "approved";
    }
    return artifact;
  });
}
