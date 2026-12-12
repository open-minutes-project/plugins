/**
 * Matching a meeting to its recording on a YouTube channel, through the
 * channel's public Atom feed (the 15 newest uploads, no API key).
 */
// cspell:ignore videoid
import { z } from "@pma/source-sdk";
import type { Artifact, RawPayload } from "@pma/source-sdk";
import { fetchText } from "@pma/source-sdk";
import { parse } from "node-html-parser";

import type { Ctx } from "./config.ts";
import { parseHeading, tidy } from "./text.ts";

/**
 * The feed URL for a channel.
 *
 * @param channelId The channel ID, `UC…`.
 * @returns The Atom feed's URL.
 */
export function feedUrl(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
}

/** One upload in the feed. */
export interface FeedVideo {
  id: string;
  title: string;
  /** UTC instant the video was published. */
  published: string;
}

const feedVideo = z.object({
  id: z.string().regex(/^[\w-]{11}$/u),
  title: z.string().min(1),
  published: z.iso.datetime({ offset: true }),
});

/**
 * Parses a channel's Atom feed.
 *
 * @param xml The feed.
 * @returns Its videos, in feed order.
 */
export function parseFeed(xml: string): FeedVideo[] {
  const root = parse(xml);
  if (root.querySelector("feed") === null) {
    throw new Error("not a YouTube Atom feed");
  }
  return root.querySelectorAll("entry").map((entry) =>
    feedVideo.parse({
      id: tidy(entry.querySelector("yt\\:videoid")?.text ?? ""),
      title: tidy(entry.querySelector("title")?.text ?? ""),
      published: tidy(entry.querySelector("published")?.text ?? ""),
    }),
  );
}

/**
 * Reads a date such as "November 19, 2026" from a video title.
 *
 * @param title The title.
 * @returns The date as `YYYY-MM-DD`, or undefined when there is none.
 */
export function dateInTitle(title: string): string | undefined {
  const match =
    /(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/u.exec(
      title,
    );
  if (match === null) {
    return undefined;
  }
  return parseHeading(`${match[0]} at 12:00 PM - x`).date;
}

/** How long after a meeting starts an undated upload may still be it. */
const undatedWindowMs = 3 * 24 * 60 * 60 * 1000;

/**
 * Picks the recording of one meeting from a channel's uploads.
 *
 * A video matches when its title contains `titleIncludes` (any case) and
 * either names the meeting's local date, or names no date and was published
 * within three days after the meeting started. Dated titles win; among
 * undated ones the earliest wins.
 *
 * @param videos The channel's uploads.
 * @param meeting The meeting's local date and UTC start.
 * @param meeting.date Local date, `YYYY-MM-DD`.
 * @param meeting.start UTC start instant.
 * @param titleIncludes Text every recording's title contains.
 * @returns The video, or undefined.
 */
export function matchVideo(
  videos: readonly FeedVideo[],
  meeting: { date: string; start: string },
  titleIncludes: string,
): FeedVideo | undefined {
  const needle = titleIncludes.toLowerCase();
  const candidates = videos.filter((v) =>
    v.title.toLowerCase().includes(needle),
  );
  const dated = candidates.find((v) => dateInTitle(v.title) === meeting.date);
  if (dated !== undefined) {
    return dated;
  }
  const start = Date.parse(meeting.start);
  return candidates
    .filter((v) => {
      const published = Date.parse(v.published);
      return (
        dateInTitle(v.title) === undefined &&
        published >= start &&
        published - start <= undatedWindowMs
      );
    })
    .toSorted((a, b) => Date.parse(a.published) - Date.parse(b.published))[0];
}

/**
 * Finds a meeting's recording on the configured YouTube channel.
 *
 * @param ctx Context.
 * @param meeting The meeting's local date and UTC start.
 * @param meeting.date Local date.
 * @param meeting.start UTC start.
 * @returns The video artifact (if any) and raw payloads read.
 */
export async function findRecording(
  ctx: Ctx,
  meeting: { date: string; start: string },
): Promise<{ artifact?: Artifact; raw: RawPayload[] }> {
  const yt = ctx.config.youtube;
  if (yt === undefined) {
    return { raw: [] };
  }
  const now = ctx.now().getTime();
  const start = Date.parse(meeting.start);
  if (start > now || now - start > yt.lookbackDays * 24 * 60 * 60 * 1000) {
    return { raw: [] };
  }
  const { text, raw } = await fetchText(ctx, feedUrl(yt.channelId));
  const video = matchVideo(parseFeed(text), meeting, yt.titleIncludes);
  if (video === undefined) {
    return { raw: [raw] };
  }
  return {
    artifact: {
      type: "video",
      title: video.title,
      url: `https://www.youtube.com/watch?v=${video.id}`,
      extras: { youtubeId: video.id, published: video.published },
    },
    raw: [raw],
  };
}
