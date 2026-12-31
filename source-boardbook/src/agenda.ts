/**
 * Normalizing BoardBook agenda entries to agenda items and artifacts.
 */
import type { AgendaItem, Artifact } from "@pma/source-sdk";

import { fileUrl, scheme, url, type BoardBookConfig } from "./config.ts";
import type { AgendaEntry } from "./pages.ts";

/**
 * Splits an agenda item's text into its scheduled time, number and title,
 * e.g. "6:50 3. Strategic Plan Renewal" or "A. Employment Changes".
 *
 * @param text The item text.
 * @returns The parts; `title` may be empty.
 */
export function splitItemText(text: string): {
  time?: string;
  order?: string;
  title: string;
} {
  let rest = text;
  const time = /^(\d{1,2}:\d{2})\s+/u.exec(rest);
  if (time !== null) {
    rest = rest.slice(time[0].length);
  }
  const order = /^(\d{1,2}|[A-Z])\.\s+/u.exec(rest);
  if (order !== null) {
    rest = rest.slice(order[0].length);
  }
  return {
    ...(time === null ? {} : { time: time[1] ?? "" }),
    ...(order === null ? {} : { order: order[1] ?? "" }),
    title: rest,
  };
}

/**
 * Normalizes one agenda item and its attachments.
 *
 * @param config Settings.
 * @param entry The agenda entry.
 * @param keys Keys of items kept so far, to link parents.
 * @returns The item (or undefined when it has no text) and its artifacts.
 */
export function toAgendaItem(
  config: BoardBookConfig,
  entry: AgendaEntry,
  keys: ReadonlySet<string>,
): { item?: AgendaItem; artifacts: Artifact[] } {
  const { time, order, title } = splitItemText(entry.text);
  const item: AgendaItem | undefined =
    title === ""
      ? undefined
      : {
          key: entry.id,
          identifiers: [
            { scheme: scheme(config, "agenda-item"), value: entry.id },
          ],
          ...(order === undefined ? {} : { order }),
          title,
          ...(entry.description === null
            ? {}
            : { description: entry.description }),
          ...(time === undefined &&
          (entry.parentId === null || !keys.has(entry.parentId))
            ? {}
            : {
                extras: {
                  ...(time === undefined ? {} : { time }),
                  ...(entry.parentId !== null && keys.has(entry.parentId)
                    ? { parentKey: entry.parentId }
                    : {}),
                },
              }),
        };
  const artifacts = entry.files.map((file): Artifact => ({
    type: "attachment",
    title: file.name,
    url: fileUrl(config, file),
    mediaType: "application/pdf",
    ...(item === undefined ? {} : { agendaItemKey: item.key }),
    extras: { fileId: file.id },
  }));
  return { ...(item === undefined ? {} : { item }), artifacts };
}

/**
 * The agenda itself and its packet.
 *
 * @param config Settings.
 * @param id Meeting ID.
 * @param agendaText The agenda's text.
 * @param hasPacket Whether the page offers the packet.
 * @returns The agenda artifact, then the packet's if there is one.
 */
export function agendaDocuments(
  config: BoardBookConfig,
  id: string,
  agendaText: string,
  hasPacket: boolean,
): [Artifact, ...Artifact[]] {
  const agenda: Artifact = {
    type: "agenda",
    title: "Agenda",
    url: url(config, `/Public/Agenda/{org}?meeting=${id}`),
    // The page carries a per-request token, so hash its text instead.
    ...(agendaText === ""
      ? {}
      : { inline: { mediaType: "text/plain", text: agendaText } }),
  };
  if (!hasPacket) {
    return [agenda];
  }
  return [
    agenda,
    {
      type: "packet",
      title: "Agenda packet",
      url: url(config, `/Public/DownloadAgenda/{org}?meeting=${id}`),
      mediaType: "application/pdf",
    },
  ];
}
