import { describe, expect, test } from "vitest";

import { detectClient } from "./config.ts";
import { startOf } from "./meeting.ts";

describe("startOf", () => {
  const event = {
    EventId: 1,
    EventBodyId: 2,
    EventBodyName: "Council",
    EventDate: "2026-12-04T00:00:00",
  };

  test("reads the time as written", () => {
    expect(startOf({ ...event, EventTime: "2:00 PM" }, "UTC")).toEqual({
      start: "2026-12-04T14:00:00.000Z",
    });
  });

  test.each([null, undefined, "", "TBD", "14:00"])(
    "%s is an unknown time",
    (time) => {
      expect(startOf({ ...event, EventTime: time }, "UTC")).toEqual({
        start: "2026-12-04T00:00:00.000Z",
        startTimeUnknown: true,
      });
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
