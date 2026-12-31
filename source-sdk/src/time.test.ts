import { describe, expect, test } from "vitest";

import { isLocalMidnight, localDate, startAt, zonedToUtc } from "./time.ts";

const LA = "America/Los_Angeles";

describe("zonedToUtc", () => {
  test("standard and daylight time", () => {
    expect(zonedToUtc("2026-12-03T10:00", LA)).toBe("2026-12-03T18:00:00.000Z");
    expect(zonedToUtc("2026-07-07T19:00:30", LA)).toBe(
      "2026-07-08T02:00:30.000Z",
    );
  });

  test("a time in the spring-forward gap moves forward", () => {
    // 02:30 doesn't exist on 2026-03-08; compatible reads it as 03:30 PDT.
    expect(zonedToUtc("2026-03-08T02:30", LA)).toBe("2026-03-08T10:30:00.000Z");
  });

  test("a time in the fall-back overlap takes the earlier instant", () => {
    expect(zonedToUtc("2026-11-01T01:30", LA)).toBe("2026-11-01T08:30:00.000Z");
  });

  test("UTC and zones east of UTC", () => {
    expect(zonedToUtc("2026-01-01T00:00", "UTC")).toBe(
      "2026-01-01T00:00:00.000Z",
    );
    expect(zonedToUtc("2026-01-01T09:00", "Asia/Tokyo")).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });

  test("rejects malformed input", () => {
    expect(() => zonedToUtc("2026-12-03 10:00", LA)).toThrow(RangeError);
  });
});

describe("localDate", () => {
  test("uses the zone's calendar date", () => {
    expect(localDate("2026-12-02T03:00:00Z", LA)).toBe("2026-12-01");
    expect(localDate("2026-12-02T03:00:00Z", "UTC")).toBe("2026-12-02");
  });
});

describe("startAt", () => {
  test("a known time", () => {
    expect(startAt("2026-12-03", "10:00", LA)).toEqual({
      start: "2026-12-03T18:00:00.000Z",
    });
  });

  test("an unknown time is local midnight, and says so", () => {
    expect(startAt("2026-07-07", undefined, LA)).toEqual({
      start: "2026-07-07T07:00:00.000Z",
      startTimeUnknown: true,
    });
  });
});

test("isLocalMidnight", () => {
  expect(isLocalMidnight("2026-12-03T08:00:00Z", LA)).toBe(true);
  expect(isLocalMidnight("2026-12-03T00:00:00Z", LA)).toBe(false);
});
