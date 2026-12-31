import { describe, expect, test } from "vitest";

import {
  addDays,
  calendarDate,
  clockTime,
  readClockTime,
  writtenDate,
} from "./dates.ts";
import { tidyText } from "./text.ts";

describe("dates", () => {
  test.each([
    ["December", "3", "2026", "2026-12-03"],
    ["dec", "03", "2026", "2026-12-03"],
    ["SEPT", "9", "2024", "2024-09-09"],
    ["February", "29", "2024", "2024-02-29"],
    ["February", "29", "2026", undefined],
    ["Ma", "1", "2026", undefined],
    ["Room", "18", "2019", undefined],
    ["Mayor", "18", "2019", undefined],
  ])("writtenDate %s %s, %s → %s", (month, day, year, date) => {
    expect(writtenDate(month, day, year)).toBe(date);
  });

  test("calendarDate rejects days that don't exist", () => {
    expect(calendarDate(2026, 12, 31)).toBe("2026-12-31");
    expect(calendarDate(2026, 13, 1)).toBeUndefined();
    expect(calendarDate(2026, 4, 31)).toBeUndefined();
  });

  test("addDays crosses months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });
});

describe("times", () => {
  test.each([
    ["2:00 PM", "14:00"],
    ["09:39 a.m.", "09:39"],
    [" 7:05pm ", "19:05"],
    ["12:15 am", "00:15"],
    ["12 p.m.", "12:00"],
    ["6:00\u00A0PM", "18:00"],
    ["14:00", undefined],
    ["13:30 p.m.", undefined],
    ["Starts at 9:30 a.m.", undefined],
    ["TBD", undefined],
    ["", undefined],
  ])("readClockTime %s → %s", (text, time) => {
    expect(readClockTime(text)).toBe(time);
  });

  test("clockTime rejects times off the clock", () => {
    expect(clockTime("0", "15", "a")).toBeUndefined();
    expect(clockTime("9", "60", "a")).toBeUndefined();
    expect(clockTime("9", undefined, "P")).toBe("21:00");
  });
});

test("tidyText collapses whitespace and drops invisible characters", () => {
  expect(tidyText("\u200B City\u00A0 Council\n\tmeet\u200Bing\uFEFF ")).toBe(
    "City Council meeting",
  );
});
