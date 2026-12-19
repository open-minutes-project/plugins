import { describe, expect, test } from "vitest";

import { detectClient } from "./config.ts";
import { parseTime } from "./meeting.ts";

describe("parseTime", () => {
  test.each([
    ["2:00 PM", "14:00"],
    ["9:30 a.m.", "09:30"],
    ["12:00 PM", "12:00"],
    ["12:15 am", "00:15"],
    [" 7:05pm ", "19:05"],
  ])("%s → %s", (input, expected) => {
    expect(parseTime(input)).toBe(expected);
  });

  test.each([null, undefined, "", "TBD", "14:00"])(
    "%s → undefined",
    (input) => {
      expect(parseTime(input)).toBeUndefined();
    },
  );
});

describe("detectClient", () => {
  test.each([
    ["https://oregonmetro.legistar.com/Calendar.aspx", "oregonmetro"],
    ["https://OregonMetro.Legistar.com/", "oregonmetro"],
    ["https://webapi.legistar.com/v1/oregonmetro/events", "oregonmetro"],
    ["https://webapi.legistar.com/v1/OregonMetro", "oregonmetro"],
  ])("%s → %s", (url, client) => {
    expect(detectClient(url)).toEqual({ client });
  });

  test.each([
    "https://webapi.legistar.com/",
    "https://www.legistar.com/",
    "https://oregonmetro.legistar.com.example.org/",
    "https://meetings.boardbook.org/Public/Organization/915",
  ])("%s → undefined", (url) => {
    expect(detectClient(url)).toBeUndefined();
  });
});
