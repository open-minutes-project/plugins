import { describe, expect, test } from "vitest";

import type { Agenda } from "./agenda.ts";
import { startOf } from "./meeting.ts";
import { parseDate, parseTime, scheduledTime, sectionTime } from "./text.ts";
import { parseDuration, type Clip } from "./view.ts";

describe("dates and times", () => {
  test.each([
    ["Dec  3, 2026", "2026-12-03"],
    ["May\u00A02, 2024", "2024-05-02"],
    ["July 18, 2019", "2019-07-18"],
    ["Room 18, 2019", undefined],
    ["Meeting of July 18, 2019", undefined],
  ])("parseDate %s → %s", (text, date) => {
    expect(parseDate(text)).toBe(date);
  });

  test.each([
    ["09:39 a.m.", "09:39"],
    ["12:05 PM", "12:05"],
    ["12 a.m.", "00:00"],
    ["1:30 p.m.", "13:30"],
    ["13:30 p.m.", undefined],
    ["Starts at 9:30 a.m.", undefined],
  ])("parseTime %s → %s", (text, time) => {
    expect(parseTime(text)).toBe(time);
  });

  test.each([
    ["REGULAR MEETING - Thursday, July 18, 2019 @ 9:30 a.m.", "09:30"],
    ["Briefing, July 18, 2019 at 1 p.m.", "13:00"],
    ["Briefing, July 18, 2019 - 10:00 AM", "10:00"],
    ["Continued from July 11, 2019 @ 9:30 a.m.", undefined],
    ["CONSENT AGENDA - 9:30 a.m.", undefined],
  ])("scheduledTime %s → %s", (text, time) => {
    expect(scheduledTime(text, "2019-07-18")).toBe(time);
  });

  test("parseDuration", () => {
    expect(parseDuration("01h\u00A055m")).toBe(115);
    expect(parseDuration("00h 00m")).toBe(0);
    expect(parseDuration("soon")).toBeUndefined();
  });
});

describe("times in section headings", () => {
  test.each([
    ["July 18, 2019 - Work Session #15 @ 10:00 a.m.", "10:00"],
    ["1:30 pm to 3:00 pm on Thurs. July 18, 2019 at the Board Room", "13:30"],
    ["NOTICE - Thurs., July 18, 2019 @ 5-6pm", "17:00"],
    ["July 18, 2019 @ 11-1 p.m.", "11:00"],
    ["July 18, 2019 - sign up by Wednesday at 4 p.m.", undefined],
    ["July 18, 2019 - continued to July 25 @ 9:30 a.m.", undefined],
    ["July 18, 2019 - postponed to 7-25-19 @ 9:30 a.m.", undefined],
  ])("scheduledTime in a section's heading %s → %s", (text, time) => {
    expect(scheduledTime(text, "2019-07-18", true)).toBe(time);
  });

  test("an item's words between the date and a time don't count", () => {
    const text = "Proclaiming July 18, 2019 as Parks Day - 10:05 a.m.";
    expect(scheduledTime(text, "2019-07-18")).toBeUndefined();
  });

  test.each([
    ["Time: 3:30 - 5:00 p.m.", "15:30"],
    ["Hearing - 2:34 p.m.", "14:34"],
    ["Hearing - 2:33 p.m.", undefined],
    ["Hearing - 3:35 p.m.", undefined],
    ["Continued from 7/11 - 3:30 p.m.", undefined],
    ["Sign up by 3:00 p.m.", undefined],
    ["ADJOURNMENT - 3:30 p.m.", undefined],
  ])("sectionTime %s → %s", (text, time) => {
    expect(sectionTime(text, "2019-07-18", "15:34")).toBe(time);
  });
});

describe("startOf", () => {
  const clip: Clip = {
    clipId: "1",
    date: "2019-07-18",
    title: "Joint Meeting",
    durationMinutes: 0,
    minutes: [],
  };
  const agenda: Agenda = {
    date: clip.date,
    time: "10:06",
    items: [],
    files: [],
    unread: [],
  };

  test.each([
    [
      { title: "Time: 10:00 - 11:30 a.m.", section: true },
      "17:00",
      "scheduled",
    ],
    [
      { title: "CONSENT AGENDA - 10:30 a.m.", section: true },
      "17:06",
      "agenda-heading",
    ],
    [{ title: "Audit - 10:00 a.m.", order: "B.1" }, "17:06", "agenda-heading"],
  ] as const)("%o starts the meeting at %s UTC", (item, time, source) => {
    const items = [{ key: "1", ...item }];
    expect(startOf(clip, { ...agenda, items }, "America/Los_Angeles")).toEqual({
      start: `2019-07-18T${time}:00.000Z`,
      source,
    });
  });

  test.each([
    ["01:00", "unknown"],
    ["05:59", "unknown"],
    ["06:00", "agenda-heading"],
  ])("a heading time of %s is %s", (time, source) => {
    expect(startOf(clip, { ...agenda, time }, "UTC").source).toBe(source);
  });
});
