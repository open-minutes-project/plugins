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
import { scheduledTime, sectionTime } from "./text.ts";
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
 * The time the agenda's heading gives. One before 6 a.m. isn't used: it can
 * be wrong by 12 hours, as in "01:00 a.m." for a 1 p.m. meeting.
 *
 * @param clip The meeting's row.
 * @param agenda Its agenda.
 * @returns `HH:mm`, or undefined.
 */
function headingTime(clip: Clip, agenda: Agenda): string | undefined {
  const { date, time } = agenda;
  return time !== undefined && time >= "06:00" && date === clip.date
    ? time
    : undefined;
}

/**
 * The time an agenda's items schedule the meeting for: beside its date, else
 * in a section's heading.
 *
 * @param clip The meeting's row.
 * @param agenda Its agenda.
 * @returns `HH:mm`, or undefined.
 */
function itemsTime(clip: Clip, agenda: Agenda): string | undefined {
  for (const { title, section } of agenda.items) {
    const time = scheduledTime(title, clip.date, section);
    if (time !== undefined) {
      return time;
    }
  }
  const started = headingTime(clip, agenda);
  if (started === undefined) {
    return undefined;
  }
  return agenda.items
    .filter((item) => item.section)
    .map((item) => sectionTime(item.title, clip.date, started))
    .find((time) => time !== undefined);
}

/**
 * When a meeting starts: the time the agenda's items schedule, else the time in
 * the agenda's heading, which can be when the recording started.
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
  const scheduled = agenda && itemsTime(clip, agenda);
  if (scheduled !== undefined) {
    return { start: at(scheduled), source: "scheduled" };
  }
  const heading = agenda && headingTime(clip, agenda);
  return heading === undefined
    ? { start: midnight(clip.date, timeZone), source: "unknown" }
    : { start: at(heading), source: "agenda-heading" };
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
  const proof = clip.minutes.length > 0 || clip.durationMinutes > 0;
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
  const { agendaUrl, minutes, mp3Url, mp4Url } = clip;
  const artifacts: Artifact[] = [];
  if (agendaUrl !== undefined) {
    artifacts.push({ type: "agenda", title: "Agenda", url: agendaUrl });
  }
  for (const { title, url } of minutes) {
    artifacts.push({ type: "minutes", title, url });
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
  if (agenda.unread.length > 0) {
    ctx.log.warn("some of the agenda's text wasn't read", {
      clipId: clip.clipId,
      count: agenda.unread.length,
      text: agenda.unread.join(" | ").slice(0, 300),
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
