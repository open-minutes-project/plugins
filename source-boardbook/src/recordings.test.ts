import { createMemoryCache, createMemoryLogger } from "@pma/source-sdk/testing";
import { expect, test } from "vitest";

import { configSchema, type Ctx } from "./config.ts";
import plugin from "./index.ts";
import { recordingUrl } from "./recordings.ts";
import { parseRef } from "./ref.ts";

const watch = "https://www.youtube.com/watch?v=qC6vjMsc6o4";
const range = { from: "2026-12-15", to: "2026-12-15" };

/**
 * Minimal listing row with the cells used by BoardBook.
 * @param link Recording or stream anchor.
 * @param day December day and meeting ID.
 * @param notes Additional text in the meeting heading cell.
 * @param minutes Label in the documents cell.
 * @returns One meeting row.
 */
function row(link: string, day = 15, notes = "", minutes = ""): string {
  return `<tr><td><div>December ${day}, 2026 at 6:00 PM - Board Meeting</div>
<div>Meeting Type: Regular</div><div class="checkForUrls">${notes}</div></td>
<td>${link}</td><td><a href="?meeting=${day}">Agenda</a><a href="?meeting=${day}">${minutes}</a></td></tr>`;
}

/**
 * Replay a listing with or without meeting minutes.
 * @param rows Meeting rows.
 * @param minutes Whether a minutes file exists.
 * @returns The test host.
 */
function host(rows: string, minutes = false): Ctx {
  return {
    config: configSchema.parse({
      organization: 915,
      timeZone: "America/Los_Angeles",
    }),
    cache: createMemoryCache(),
    log: createMemoryLogger([]),
    now: () => new Date("2026-12-20T00:00Z"),
    fetch(input) {
      return Promise.resolve(response(input));
    },
  };
  function response(input: string | URL): Response {
    const path = new URL(input).pathname;
    if (path.includes("/Organization/"))
      return new Response(
        `<table id="PublicMeetingsTable"><tbody>${rows}</tbody></table>`,
      );
    if (path.includes("/Agenda/"))
      return new Response(
        '<h1 id="MeetingHeader">December 15, 2026 at 6:00 PM - Board Meeting</h1><table class="agenda-items-section"></table>',
      );
    if (path.includes("/Supplementals/"))
      return new Response('<input id="docType" value="Extras">');
    if (minutes && path.includes("/CustomMinutesForMeeting/"))
      return new Response(
        '<input id="NewDocumentViewerDocumentID" value="123">',
      );
    return new Response(null, { status: 302 });
  }
}

test.each([
  "https://youtu.be/qC6vjMsc6o4?t=6",
  "https://youtube.com/live/qC6vjMsc6o4",
  watch + "&t=6s",
])("normalizes %s", (link) => {
  expect(recordingUrl(link)).toBe(watch);
});

test.each([
  "None",
  "https://NA",
  "https://youtube.com/@ppsboardofeducation/live",
  "https://www.youtube.com/user/ppscomms/videos",
  "https://youtube.com/playlist?list=123",
  "https://www.youtube.com/BeavertonSchools",
  "https://drive.google.com/drive/folders/123",
  "https://zoom.us/j/123",
  "https://youtube.com.example/watch?v=qC6vjMsc6o4",
  "https://youtu.be/short",
  "javascript:bad.mp4",
])("ignores %s even in a recording slot", async (href) => {
  const { meetings } = await plugin.listMeetings(
    host(row(`<a href="${href}">Recorded Meeting URL</a>`)),
    range,
  );
  expect(meetings[0]?.ref).toBe("15");
});

test("Rio Vista MP4 survives the ref, including spaces", async () => {
  const ctx = host(
    row(
      '<a href="https://www.rvisd.net/School Board Meeting Recordings/Oct 20 Board Meeting.mp4">Recorded Meeting URL</a>',
    ),
  );
  const { meetings } = await plugin.listMeetings(ctx, range);
  const { meeting } = await plugin.getMeeting(ctx, meetings[0]!.ref);
  expect(meeting.artifacts).toContainEqual(
    expect.objectContaining({
      type: "video",
      url: "https://www.rvisd.net/School%20Board%20Meeting%20Recordings/Oct%2020%20Board%20Meeting.mp4",
    }),
  );
});

test("ambiguous links outside the range are suppressed, same-day sharing is allowed", async () => {
  const link = `<a href="${watch}">Video Recording</a>`;
  const other = '<a href="https://youtu.be/qC6vjMsc6o4">Video Recording</a>';
  const { meetings } = await plugin.listMeetings(
    host(row(link) + row(other, 14)),
    range,
  );
  expect(meetings[0]?.ref).toBe("15");
  const shared = await plugin.listMeetings(
    host(row(link) + row(other).replaceAll("meeting=15", "meeting=16")),
    range,
  );
  expect(shared.meetings.map((m) => parseRef(m.ref).recording?.url)).toEqual([
    watch,
    watch,
  ]);
});

test.each([
  ["Draft Minutes", "draft", "held"],
  ["Minutes (Unapproved)", "draft", "held"],
  ["Minutes", "approved", "held"],
  ["", undefined, "scheduled"],
] as const)(
  "Davis broadcast with minutes label '%s'",
  async (label, stage, status) => {
    const ctx = host(
      row(
        "",
        15,
        '<strong>Live-streamed via YouTube</strong><a href="https://youtube.com/live/3ZURaLTE7Is?feature=share">Video</a>',
        label,
      ),
      Boolean(label),
    );
    const { meetings } = await plugin.listMeetings(ctx, range);
    const { meeting } = await plugin.getMeeting(ctx, meetings[0]!.ref);
    expect(meeting.artifacts.some((a) => a.type === "video")).toBe(
      Boolean(label),
    );
    expect(meeting.artifacts.find((a) => a.type === "minutes")?.stage).toBe(
      stage,
    );
    expect(meeting.status).toBe(status);
  },
);

test("future and cancelled meetings cannot gain a recording", async () => {
  const ctx = host(row(`<a href="${watch}">Video Recording</a>`));
  const { meetings } = await plugin.listMeetings(ctx, range);
  const ref = meetings[0]!.ref;
  const cancelled = await plugin.getMeeting(ctx, ref + "&cancelled");
  expect(cancelled.meeting.status).toBe("cancelled");
  expect(cancelled.meeting.artifacts.some((a) => a.type === "video")).toBe(
    false,
  );
  const future = await plugin.getMeeting(
    { ...ctx, now: () => new Date("2026-12-01") },
    ref,
  );
  expect(future.meeting.status).toBe("scheduled");
  expect(future.meeting.artifacts.some((a) => a.type === "video")).toBe(false);
  expect(() => parseRef("15?video=javascript:bad.mp4")).toThrow(/invalid/u);
});
