/**
 * Builds the full meeting record from a view page's row and the meeting's
 * generated agenda.
 */
import {
  fetchText,
  zonedToUtc,
  type AgendaItem,
  type Artifact,
  type Meeting,
  type MeetingStatus,
  type RawPayload,
} from "@pma/source-sdk";

import { parseAgenda, type Agenda, type AgendaEntry } from "./agenda.ts";
import {
  bodyOf,
  clipUrl,
  scheme,
  type Ctx,
  type GranicusConfig,
} from "./config.ts";
import { scheduledTime } from "./text.ts";
import type { Clip } from "./view.ts";

/** Where a start time came from, kept in the meeting's extras. */
export type StartSource = "scheduled" | "agenda-heading" | "unknown";

/**
 * Local midnight on a date: the start of a meeting whose time isn't known.
 *
 * @param date `YYYY-MM-DD`.
 * @param timeZone The site's zone.
 * @returns UTC instant.
 */
export function midnight(date: string, timeZone: string): string {
  return zonedToUtc(`${date}T00:00`, timeZone);
}

/**
 * When a meeting starts: the time an agenda item schedules for its date, else
 * the time in the agenda's heading, which can be when the recording started.
 *
 * @param clip The meeting's row. Its date always counts.
 * @param agenda Its agenda, if it has one.
 * @param timeZone The site's zone.
 * @returns The start and where it came from; local midnight when unknown.
 */
export function startOf(
  clip: Clip,
  agenda: Agenda | undefined,
  timeZone: string,
): { start: string; source: StartSource } {
  const at = (time: string): string =>
    zonedToUtc(`${clip.date}T${time}`, timeZone);
  for (const item of agenda?.items ?? []) {
    const time = scheduledTime(item.title, clip.date);
    if (time !== undefined) {
      return { start: at(time), source: "scheduled" };
    }
  }
  return agenda?.time !== undefined && agenda.date === clip.date
    ? { start: at(agenda.time), source: "agenda-heading" }
    : { start: midnight(clip.date, timeZone), source: "unknown" };
}

/**
 * What a title says about a meeting's status.
 *
 * @param title e.g. `Budget Worksession #3 - RESCHEDULED`.
 * @returns The status, or undefined when it says nothing.
 */
export function titleStatus(title: string): MeetingStatus | undefined {
  if (/\bcancel+ed\b/iu.test(title)) {
    return "cancelled";
  }
  return /\bre-?scheduled\b/iu.test(title) ? "rescheduled" : undefined;
}

/**
 * Meeting status per ADR 0003: `held` only when minutes or a recording prove
 * it. Every row links a player, even with nothing to play, so a recording
 * counts only when it lasts a minute or more.
 *
 * @param clip The meeting's row.
 * @returns The status.
 */
export function statusOf(clip: Clip): MeetingStatus {
  const proof = clip.minutesUrl !== undefined || clip.durationMinutes > 0;
  return titleStatus(clip.title) ?? (proof ? "held" : "scheduled");
}

/**
 * The meeting's own documents and recordings.
 *
 * @param config Settings.
 * @param clip The meeting's row.
 * @returns One artifact each. A player with nothing to play is left out.
 */
export function clipArtifacts(config: GranicusConfig, clip: Clip): Artifact[] {
  const { agendaUrl, minutesUrl, mp3Url, mp4Url } = clip;
  const artifacts: Artifact[] = [];
  if (agendaUrl !== undefined) {
    artifacts.push({ type: "agenda", title: "Agenda", url: agendaUrl });
  }
  if (minutesUrl !== undefined) {
    artifacts.push({ type: "minutes", title: "Minutes", url: minutesUrl });
  }
  if (clip.durationMinutes > 0 || mp4Url !== undefined) {
    artifacts.push({
      type: "video",
      title: "Video",
      url: clipUrl(config, "MediaPlayer", clip.clipId),
      // The same recording as a file, so not an artifact of its own.
      ...(mp4Url === undefined ? {} : { extras: { mp4Url } }),
    });
  }
  if (mp3Url !== undefined) {
    artifacts.push({
      type: "audio",
      title: "MP3",
      url: mp3Url,
      mediaType: "audio/mpeg",
    });
  }
  return artifacts;
}

/**
 * Turns an agenda entry into a record.
 *
 * @param config Settings.
 * @param entry The entry.
 * @returns The agenda item.
 */
function itemOf(config: GranicusConfig, entry: AgendaEntry): AgendaItem {
  const { key, metaId, order, title } = entry;
  return {
    key,
    title,
    ...(order === undefined ? {} : { order }),
    ...(metaId === undefined
      ? {}
      : { identifiers: [{ scheme: scheme(config, "item"), value: metaId }] }),
  };
}

/**
 * Reads the meeting's agenda, when its row links one.
 *
 * @param ctx Context.
 * @param clip The meeting's row.
 * @returns The agenda and its raw payload.
 */
async function readAgenda(
  ctx: Ctx,
  clip: Clip,
): Promise<{ agenda?: Agenda; raw: RawPayload[] }> {
  if (clip.agendaUrl === undefined) {
    return { raw: [] };
  }
  // Where the row's AgendaViewer.php link redirects.
  const url = clipUrl(ctx.config, "GeneratedAgendaViewer", clip.clipId);
  const { text, raw } = await fetchText(ctx, url);
  const agenda = parseAgenda(text, ctx.config.baseUrl);
  if (agenda.date !== clip.date) {
    ctx.log.warn("the agenda has another date; the listing's is used", {
      clipId: clip.clipId,
      listed: clip.date,
      agenda: agenda.date,
    });
  }
  return { agenda, raw: [raw] };
}

/**
 * The full record of one listed meeting.
 *
 * @param ctx Context.
 * @param clip The meeting's row.
 * @returns The meeting and the raw payloads read for it.
 */
export async function buildMeeting(
  ctx: Ctx,
  clip: Clip,
): Promise<{ meeting: Meeting; raw: RawPayload[] }> {
  const { config } = ctx;
  const { agenda, raw } = await readAgenda(ctx, clip);
  const { start, source } = startOf(clip, agenda, config.timeZone);
  const files = (agenda?.files ?? []).map(({ title, url, itemKey }) => {
    const file: Artifact = { type: "attachment", title, url };
    if (itemKey !== undefined) {
      file.agendaItemKey = itemKey;
    }
    return file;
  });
  return {
    meeting: {
      ref: clip.clipId,
      identifiers: [{ scheme: scheme(config, "meeting"), value: clip.clipId }],
      bodies: [bodyOf(config)],
      title: clip.title,
      status: statusOf(clip),
      start,
      timeZone: config.timeZone,
      closed: /executive session/iu.test(clip.title),
      sourceUrl: clipUrl(config, "MediaPlayer", clip.clipId),
      agendaItems: (agenda?.items ?? []).map((i) => itemOf(config, i)),
      artifacts: [...clipArtifacts(config, clip), ...files],
      extras: { startTime: source, durationMinutes: clip.durationMinutes },
    },
    raw,
  };
}
