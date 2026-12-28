import { describe, expect, test } from "vitest";

import { parseDate, parseTime, scheduledTime } from "./text.ts";
import { parseDuration } from "./view.ts";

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
