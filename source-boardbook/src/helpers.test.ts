import { describe, expect, test } from "vitest";

import { splitItemText } from "./agenda.ts";
import { bodiesFor, configSchema } from "./config.ts";
import { findClosedAuthority } from "./pages.ts";
import { formatRef, parseRef } from "./ref.ts";
import { parseHeading } from "./text.ts";
import { dateInTitle, matchVideo, type FeedVideo } from "./youtube.ts";

describe("parseHeading", () => {
  test("reads a 12-hour time", () => {
    expect(
      parseHeading(
        "November 19, 2026 at 6:00 PM - North Clackamas School Board",
      ),
    ).toEqual({
      date: "2026-11-19",
      time: "18:00",
      title: "North Clackamas School Board",
    });
    expect(parseHeading("February 24, 2018 at 12:30 AM - A - B")).toEqual({
      date: "2018-02-24",
      time: "00:30",
      title: "A - B",
    });
  });

  test("rejects anything else", () => {
    expect(() => parseHeading("Board Meeting")).toThrow(/unrecognized/u);
  });
});

describe("refs", () => {
  test("round-trip", () => {
    for (const row of [
      { id: "779383", unit: null, cancelled: false },
      { id: "544133", unit: "4986", cancelled: true },
      { id: "1", unit: null, cancelled: true },
    ]) {
      expect(parseRef(formatRef(row))).toEqual(row);
    }
    expect(formatRef({ id: "544133", unit: "4986", cancelled: true })).toBe(
      "544133?unit=4986&cancelled",
    );
  });

  test("reject junk", () => {
    expect(() => parseRef("abc")).toThrow(/invalid BoardBook ref/u);
    expect(() => parseRef("1?unit=x")).toThrow(/invalid BoardBook ref/u);
  });
});

describe("splitItemText", () => {
  test("splits time and number from the title", () => {
    expect(splitItemText("6:50 3. Strategic Plan Renewal")).toEqual({
      time: "6:50",
      order: "3",
      title: "Strategic Plan Renewal",
    });
    expect(splitItemText("B. Minutes - October 22, 2026")).toEqual({
      order: "B",
      title: "Minutes - October 22, 2026",
    });
    expect(splitItemText("OPEN SESSION")).toEqual({ title: "OPEN SESSION" });
  });
});

describe("findClosedAuthority", () => {
  test("normalizes one or more ORS 192.660 clauses", () => {
    expect(
      findClosedAuthority("Convened under Oregon Laws ORS 192.660 (2)(f)."),
    ).toBe("ORS 192.660(2)(f)");
    expect(
      findClosedAuthority("under ORS 192.660 (2)(f) and (2)(h). NOTICE"),
    ).toBe("ORS 192.660(2)(f) and (2)(h)");
    expect(findClosedAuthority("Call to Order")).toBeUndefined();
  });
});

describe("bodiesFor", () => {
  const config = configSchema.parse({
    organization: 1564,
    bodyRules: [{ titleIncludes: "budget committee", bodies: ["budget"] }],
  });

  test("defaults to the board or the committee", () => {
    expect(bodiesFor(config, "North Clackamas School Board", null)).toEqual([
      { scheme: "boardbook:body", value: "1564" },
    ]);
    expect(bodiesFor(config, "Ad Hoc", "4986")).toEqual([
      { scheme: "boardbook:body", value: "1564:unit:4986" },
    ]);
  });

  test("applies title rules, ignoring case", () => {
    expect(bodiesFor(config, "NCSD Budget Committee Meeting", null)).toEqual([
      { scheme: "boardbook:body", value: "budget" },
    ]);
  });
});

/**
 * A feed entry for tests.
 *
 * @param id Video ID.
 * @param title Title.
 * @param published Publication instant.
 * @returns The entry.
 */
function video(id: string, title: string, published: string): FeedVideo {
  return { id, title, published };
}

const meeting = { date: "2026-12-10", start: "2026-12-11T01:30:00.000Z" };

describe("YouTube titles", () => {
  test("reads dates from titles", () => {
    expect(dateInTitle("Board Meeting November 19, 2026")).toBe("2026-11-19");
    expect(dateInTitle("Board Meeting")).toBeUndefined();
  });
});

describe("YouTube matching", () => {
  test("prefers a title with the meeting's date", () => {
    const videos = [
      video("undated0000", "Board Meeting", "2026-12-11T18:00:00+00:00"),
      video(
        "dated000000",
        "Board Meeting December 10, 2026",
        "2026-12-14T00:00:00+00:00",
      ),
    ];
    expect(matchVideo(videos, meeting, "Board Meeting")?.id).toBe(
      "dated000000",
    );
  });

  test("takes an undated upload only within three days after the start", () => {
    const soon = video(
      "soon0000000",
      "Board Meeting",
      "2026-12-11T18:00:00+00:00",
    );
    const late = video(
      "late0000000",
      "Board Meeting",
      "2026-12-15T00:00:00+00:00",
    );
    const before = video(
      "before00000",
      "Board Meeting",
      "2026-12-10T00:00:00+00:00",
    );
    expect(matchVideo([late, soon], meeting, "Board Meeting")?.id).toBe(
      "soon0000000",
    );
    expect(
      matchVideo([late, before], meeting, "Board Meeting"),
    ).toBeUndefined();
  });
});

describe("YouTube non-matches", () => {
  test("ignores other uploads and other dates", () => {
    const videos = [
      video("other000000", "Zero The Hero", "2026-12-11T18:00:00+00:00"),
      video(
        "nov19000000",
        "Board Meeting November 19, 2026",
        "2026-12-11T18:00:00+00:00",
      ),
    ];
    expect(matchVideo(videos, meeting, "board meeting")).toBeUndefined();
  });
});
